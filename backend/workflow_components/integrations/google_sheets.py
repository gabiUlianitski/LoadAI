import asyncio
import base64
import json
import re
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component

SHEETS_API = "https://googleapis.com"
TOKEN_URI = "https://googleapis.com"
SHEETS_SCOPE = "https://googleapis.com"

def _parse_spreadsheet_id(raw: str) -> str:
    s = str(raw or "").strip()
    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9-_]+)", s)
    return m.group(1) if m else s

def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")

def _a1_range(sheet_name: str, cell_range: str) -> str:
    sh = str(sheet_name or "Sheet1").strip()
    rng = str(cell_range or "A:Z").strip()
    if "!" in rng:
        return rng
    safe_sh = sh.replace("'", "''")
    return f"'{safe_sh}'!{rng}" if rng else f"'{safe_sh}'"

async def get_google_sheets_auth(creds: Dict[str, Any], conf: Dict[str, Any], timeout_sec: float = 30.0) -> Tuple[Dict[str, str], Dict[str, str], Optional[str]]:
    import httpx
    sa_raw = str(creds.get("service_account_json") or conf.get("service_account_json") or "").strip()
    access_token = str(creds.get("access_token") or conf.get("access_token") or "").strip()
    api_key = str(creds.get("api_key") or conf.get("api_key") or "").strip()
    if sa_raw:
        try:
            sa = json.loads(sa_raw) if isinstance(sa_raw, str) else dict(sa_raw)
        except Exception as e:
            return {}, {}, f"Invalid Service Account JSON: {e}"
        client_email, private_key_pem = str(sa.get("client_email") or "").strip(), str(sa.get("private_key") or "").strip()
        token_uri = str(sa.get("token_uri") or TOKEN_URI).strip()
        if not client_email or not private_key_pem:
            return {}, {}, "Service Account JSON must contain 'client_email' and 'private_key'"
        try:
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding
            now = int(time.time())
            header = _b64url(json.dumps({"alg": "RS256", "typ": "JWT"}).encode("utf-8"))
            claim = _b64url(json.dumps({"iss": client_email, "scope": SHEETS_SCOPE, "aud": token_uri, "iat": now, "exp": now + 3600}).encode("utf-8"))
            priv_key = serialization.load_pem_private_key(private_key_pem.encode("utf-8"), password=None)
            sig = priv_key.sign(f"{header}.{claim}".encode("ascii"), padding.PKCS1v15(), hashes.SHA256())
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                tr = await client.post(token_uri, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": f"{header}.{claim}.{_b64url(sig)}"})
            if tr.status_code >= 400:
                return {}, {}, f"Google OAuth token exchange failed ({tr.status_code}): {tr.text[:220]}"
            tok = str(tr.json().get("access_token") or "").strip()
            return ({"Authorization": f"Bearer {tok}"}, {}, None) if tok else ({}, {}, "Google OAuth response missing access_token")
        except Exception as e:
            return {}, {}, f"Service Account authentication error: {e}"
    if access_token:
        return {"Authorization": f"Bearer {access_token}"}, {}, None
    if api_key:
        return {}, {"key": api_key}, None
    return {}, {}, "Google Sheets credentials missing (provide Service Account JSON, Access Token, or API Key)"

async def _resolve_sheets_conn(config: Dict[str, Any]):
    import os
    conn_id = str(config.get("connector_id") or "").strip()
    creds: Dict[str, Any] = {}
    conf: Dict[str, Any] = {}
    if conn_id:
        from vector_pipeline.connectors import load_connector
        conn = await load_connector(conn_id)
        if not conn:
            return {}, {}, f"Google Sheets connector '{conn_id}' not found"
        creds = dict(conn.get("credentials") or {})
        conf = dict(conn.get("config") or {})
    else:
        if os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip():
            creds["service_account_json"] = os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
        if os.getenv("GOOGLE_SHEETS_API_KEY", "").strip():
            creds["api_key"] = os.getenv("GOOGLE_SHEETS_API_KEY", "").strip()
    return creds, conf, None

async def _request_with_retry(client, method: str, url: str, headers: Dict[str, str], params: Dict[str, Any], json_body=None, max_retries: int = 5):
    last_res = None
    for attempt in range(max_retries + 1):
        res = await client.request(method, url, headers=headers, params=params, json=json_body)
        last_res = res
        if res.status_code not in (429, 500, 502, 503, 504):
            return res
        if attempt < max_retries:
            ra = res.headers.get("Retry-After")
            await asyncio.sleep(float(ra) if ra and ra.isdigit() else min(30.0, (1.5 ** attempt) * 1.2))
    return last_res

@register_component
class GoogleSheetsSourceComponent(BaseComponent):
    component_type = "google-sheets-source"
    category = "vector"
    name = "Google Sheets Source"
    description = "Read rows from a Google Sheets worksheet"
    icon = "\U0001f4ca"
    config_fields = [
        ConfigField(name="connector_id", label="Google Sheets Connector", type=FieldType.CONNECTOR, connectorCategories=["integrations"], connectorProviders=["google_sheets"], required=True),
        ConfigField(name="spreadsheet_id", label="Spreadsheet ID or URL (optional if set on connector)", type=FieldType.TEXT, placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"),
        ConfigField(name="sheet_name", label="Worksheet Tab", type=FieldType.TEXT, default="Sheet1", placeholder="Select a worksheet..."),
        ConfigField(name="range", label="Cell Range", type=FieldType.TEXT, default="A:Z", help_text="e.g., A1:H500 or A:Z for all columns"),
        ConfigField(name="has_header", label="First Row is Header", type=FieldType.BOOLEAN, default=True),
        ConfigField(name="max_records", label="Max Rows", type=FieldType.NUMBER, default=500),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx
        creds, conn_conf, err = await _resolve_sheets_conn(config)
        if err:
            return ExecutionResult(success=False, error=err)
        timeout_sec = float(config.get("timeout_sec") or conn_conf.get("timeout_sec") or 60.0)
        max_retries = int(config.get("max_retries") or conn_conf.get("max_retries") or 5)
        cap = max(100, int(config.get("max_records_cap") or conn_conf.get("max_records_cap") or 50000))
        max_records = max(1, min(int(config.get("max_records") or 500), cap))
        spreadsheet_id = _parse_spreadsheet_id(config.get("spreadsheet_id") or conn_conf.get("spreadsheet_id") or "")
        if not spreadsheet_id:
            return ExecutionResult(success=False, error="Spreadsheet ID is required (set it on the connector or node)")
        sheet_name = str(config.get("sheet_name") or conn_conf.get("sheet_name") or "Sheet1").strip()
        cell_range = str(config.get("range") or "A:Z").strip()
        has_header = str(config.get("has_header", True)).strip().lower() not in ("false", "0", "no")
        headers, qparams, auth_err = await get_google_sheets_auth(creds, conn_conf, timeout_sec=timeout_sec)
        if auth_err:
            return ExecutionResult(success=False, error=auth_err)
        a1 = _a1_range(sheet_name, cell_range)
        url = f"{SHEETS_API}/{quote(spreadsheet_id)}/values/{quote(a1, safe='')}"
        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                res = await _request_with_retry(client, "GET", url, headers, {**qparams, "majorDimension": "ROWS"}, max_retries=max_retries)
            if res.status_code >= 400:
                return ExecutionResult(success=False, error=f"Google Sheets API error ({res.status_code}): {res.text[:240]}")
            values: List[List[Any]] = res.json().get("values") or []
            if not values:
                return ExecutionResult(success=True, data={"records": [], "count": 0, "columns": [], "spreadsheet_id": spreadsheet_id, "sheet_name": sheet_name}, logs=[f"Read 0 rows from '{sheet_name}'"])
            if has_header:
                raw_headers = [str(h).strip() or f"col_{i+1}" for i, h in enumerate(values[0])]
                seen: Dict[str, int] = {}
                col_names: List[str] = []
                for h in raw_headers:
                    cnt = seen.get(h, 0) + 1
                    seen[h] = cnt
                    col_names.append(h if cnt == 1 else f"{h}_{cnt}")
                data_rows = values[1 : 1 + max_records]
            else:
                max_cols = max((len(r) for r in values), default=0)
                col_names = [f"col_{i+1}" for i in range(max_cols)]
                data_rows = values[:max_records]
            records: List[Dict[str, Any]] = []
            for idx, r in enumerate(data_rows):
                row_obj: Dict[str, Any] = {"_row_number": (idx + 2 if has_header else idx + 1)}
                for c_idx, col in enumerate(col_names):
                    row_obj[col] = r[c_idx] if c_idx < len(r) else ""
                text_val = row_obj.get("text") or row_obj.get("Text") or row_obj.get("Name") or row_obj.get("Title") or json.dumps({k: v for k, v in row_obj.items() if k != "_row_number"}, ensure_ascii=False)
                row_obj["text"] = str(text_val)
                records.append(row_obj)
            return ExecutionResult(success=True, data={"records": records, "count": len(records), "columns": col_names, "spreadsheet_id": spreadsheet_id, "sheet_name": sheet_name}, logs=[f"Read {len(records)} rows ({len(col_names)} columns) from '{sheet_name}'"])
        except Exception as e:
            return ExecutionResult(success=False, error=f"Google Sheets read failed: {e}")

@register_component
class GoogleSheetsTargetComponent(BaseComponent):
    component_type = "google-sheets-target"
    category = "vector"
    name = "Google Sheets Target"
    description = "Append, overwrite, or update rows in a Google Sheets worksheet"
    icon = "\U0001f4dd"
    config_fields = [
        ConfigField(name="connector_id", label="Google Sheets Connector", type=FieldType.CONNECTOR, connectorCategories=["integrations"], connectorProviders=["google_sheets"], required=True),
        ConfigField(name="spreadsheet_id", label="Spreadsheet ID or URL (optional if set on connector)", type=FieldType.TEXT, placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"),
        ConfigField(name="sheet_name", label="Worksheet Tab", type=FieldType.TEXT, default="Sheet1", placeholder="Select a worksheet..."),
        ConfigField(name="operation", label="Write Mode", type=FieldType.SELECT, options=["Append Rows", "Overwrite Sheet", "Update Range"], default="Append Rows"),
        ConfigField(name="range", label="Target Range", type=FieldType.TEXT, default="A1", help_text="Start cell/range (e.g., A1 for Append/Overwrite, or A2:E50 for Update Range)"),
        ConfigField(name="include_header", label="Write Header Row (when sheet is empty or overwritten)", type=FieldType.BOOLEAN, default=True),
        ConfigField(name="fields_json", label="Static Row / Fields JSON (optional when upstream records are connected)", type=FieldType.JSON, placeholder='{"Name": "Ada Lovelace", "Email": "ada@example.com"}'),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx
        creds, conn_conf, err = await _resolve_sheets_conn(config)
        if err:
            return ExecutionResult(success=False, error=err)
        timeout_sec = float(config.get("timeout_sec") or conn_conf.get("timeout_sec") or 60.0)
        max_retries = int(config.get("max_retries") or conn_conf.get("max_retries") or 5)
        batch_size = max(1, min(int(config.get("batch_size") or conn_conf.get("batch_size") or 500), 5000))
        value_input_option = str(config.get("value_input_option") or conn_conf.get("value_input_option") or "USER_ENTERED").strip()
        if value_input_option not in ("USER_ENTERED", "RAW"):
            value_input_option = "USER_ENTERED"
        spreadsheet_id = _parse_spreadsheet_id(config.get("spreadsheet_id") or conn_conf.get("spreadsheet_id") or "")
        if not spreadsheet_id:
            return ExecutionResult(success=False, error="Spreadsheet ID is required (set it on the connector or node)")
        sheet_name = str(config.get("sheet_name") or conn_conf.get("sheet_name") or "Sheet1").strip()
        operation = str(config.get("operation") or "Append Rows").strip()
        target_range = str(config.get("range") or "A1").strip()
        include_header = str(config.get("include_header", True)).strip().lower() not in ("false", "0", "no")
        headers, qparams, auth_err = await get_google_sheets_auth(creds, conn_conf, timeout_sec=timeout_sec)
        if auth_err:
            return ExecutionResult(success=False, error=auth_err)
        if "Authorization" not in headers:
            return ExecutionResult(success=False, error="Writing to Google Sheets requires Service Account JSON or an OAuth2 Access Token (API Key is read-only)")
        incoming: List[Dict[str, Any]] = []
        raw_in = inputs.get("records") if isinstance(inputs, dict) else None
        if raw_in is None and isinstance(inputs, dict):
            raw_in = inputs.get("items")
        if isinstance(raw_in, list):
            for item in raw_in:
                if isinstance(item, dict):
                    incoming.append({k: v for k, v in item.items() if not str(k).startswith("_")})
                elif isinstance(item, list):
                    incoming.append({f"col_{i+1}": v for i, v in enumerate(item)})
                else:
                    incoming.append({"value": item})
        static_raw = config.get("fields_json")
        if not incoming and static_raw:
            try:
                parsed = json.loads(static_raw) if isinstance(static_raw, str) else static_raw
                if isinstance(parsed, list):
                    for item in parsed:
                        incoming.append(item if isinstance(item, dict) else ({f"col_{i+1}": v for i, v in enumerate(item)} if isinstance(item, list) else {"value": item}))
                elif isinstance(parsed, dict):
                    incoming.append(parsed)
            except Exception as e:
                return ExecutionResult(success=False, error=f"Invalid fields_json: {e}")
        if not incoming:
            return ExecutionResult(success=False, error="No input records or fields_json provided to write to Google Sheets")
        explicit_cols = [str(c) for c in (config.get("output_fields") or config.get("selected_fields") or []) if c and not str(c).startswith("_") and str(c) != "text"]
        if explicit_cols:
            columns = explicit_cols
        else:
            seen_cols: List[str] = []
            for rec in incoming:
                for k in rec.keys():
                    if k not in seen_cols and not str(k).startswith("_"):
                        seen_cols.append(k)
            if "text" in seen_cols and len(seen_cols) > 1:
                seen_cols = [c for c in seen_cols if c != "text"]
            columns = seen_cols
        def _cell_val(v: Any) -> Any:
            return "" if v is None else (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v)
        matrix: List[List[Any]] = [[_cell_val(rec.get(col, "")) for col in columns] for rec in incoming]
        a1 = _a1_range(sheet_name, target_range)
        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                if operation in ("Overwrite Sheet", "Update Range"):
                    if operation == "Overwrite Sheet":
                        clear_a1 = _a1_range(sheet_name, "A:ZZ")
                        cr = await _request_with_retry(client, "POST", f"{SHEETS_API}/{quote(spreadsheet_id)}/values/{quote(clear_a1, safe='')}:clear", headers, qparams, json_body={}, max_retries=max_retries)
                        if cr.status_code >= 400:
                            return ExecutionResult(success=False, error=f"Google Sheets clear failed ({cr.status_code}): {cr.text[:240]}")
                    rows_to_write = ([columns] + matrix) if include_header else matrix
                    pr = await _request_with_retry(
                        client, "PUT", f"{SHEETS_API}/{quote(spreadsheet_id)}/values/{quote(a1, safe='')}",
                        headers, {**qparams, "valueInputOption": value_input_option},
                        json_body={"range": a1, "majorDimension": "ROWS", "values": rows_to_write}, max_retries=max_retries,
                    )
                    if pr.status_code >= 400:
                        return ExecutionResult(success=False, error=f"Google Sheets write failed ({pr.status_code}): {pr.text[:240]}")
                    return ExecutionResult(success=True, data={"written": len(matrix), "columns": columns, "spreadsheet_id": spreadsheet_id, "sheet_name": sheet_name, "operation": operation}, logs=[f"{operation}: wrote {len(matrix)} rows to '{sheet_name}'"])
                prepend_header = False
                if include_header:
                    chk = await _request_with_retry(client, "GET", f"{SHEETS_API}/{quote(spreadsheet_id)}/values/{quote(_a1_range(sheet_name, 'A1:Z1'), safe='')}", headers, qparams, max_retries=max_retries)
                    if chk.status_code < 400 and not (chk.json().get("values") or []):
                        prepend_header = True
                all_rows = ([columns] + matrix) if prepend_header else matrix
                total_written = 0
                batches = 0
                append_url = f"{SHEETS_API}/{quote(spreadsheet_id)}/values/{quote(a1, safe='')}:append"
                for start in range(0, len(all_rows), batch_size):
                    chunk = all_rows[start : start + batch_size]
                    ar = await _request_with_retry(
                        client, "POST", append_url, headers,
                        {**qparams, "valueInputOption": value_input_option, "insertDataOption": "INSERT_ROWS"},
                        json_body={"range": a1, "majorDimension": "ROWS", "values": chunk}, max_retries=max_retries,
                    )
                    if ar.status_code >= 400:
                        return ExecutionResult(success=False, error=f"Google Sheets append failed ({ar.status_code}): {ar.text[:240]}")
                    batches += 1
                    total_written += len(chunk)
                data_rows_written = total_written - (1 if prepend_header else 0)
                return ExecutionResult(success=True, data={"written": data_rows_written, "batches": batches, "columns": columns, "spreadsheet_id": spreadsheet_id, "sheet_name": sheet_name, "operation": operation}, logs=[f"Appended {data_rows_written} rows to '{sheet_name}' across {batches} batch(es)"])
        except Exception as e:
            return ExecutionResult(success=False, error=f"Google Sheets write failed: {e}")


GoogleSheetsComponent = GoogleSheetsSourceComponent
