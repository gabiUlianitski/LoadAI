import re
from typing import Any, Dict, List
from urllib.parse import quote
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component

def _parse_airtable_target(base_id: str, table_name: str):
    b, t = str(base_id or "").strip(), str(table_name or "").strip()
    m = re.search(r"(app[a-zA-Z0-9]+)(?:/(tbl[a-zA-Z0-9]+))?", b)
    if m and ("airtable.com" in b or "/" in b):
        b = m.group(1)
        if m.group(2) and not t:
            t = m.group(2)
    return b, t

API_ROOT = "https://api.airtable.com/v0"

async def _resolve_airtable_creds(config: Dict[str, Any]):
    import os
    token = os.getenv("AIRTABLE_API_KEY", "").strip()
    default_base, default_table = "", ""
    conn_conf: Dict[str, Any] = {}
    conn_id = str(config.get("connector_id") or "").strip()
    if conn_id:
        from vector_pipeline.connectors import load_connector
        conn = await load_connector(conn_id)
        if not conn:
            return None, None, None, {}, f"Airtable connector '{conn_id}' not found"
        creds, conf = conn.get("credentials") or {}, conn.get("config") or {}
        conn_conf = dict(conf)
        token = str(creds.get("api_key") or creds.get("personal_access_token") or conf.get("api_key") or token).strip()
        default_base = str(conf.get("base_id") or "").strip()
        default_table = str(conf.get("table_name") or "").strip()
    return token, default_base, default_table, conn_conf, None

@register_component
class AirtableSourceComponent(BaseComponent):
    component_type = "airtable-source"
    category = "vector"
    name = "Airtable Source"
    description = "Read records from an Airtable table"
    icon = "\U0001f4cb"
    config_fields = [
        ConfigField(name="connector_id", label="Airtable Connector", type=FieldType.CONNECTOR, connectorCategories=["integrations"], connectorProviders=["airtable"], required=True),
        ConfigField(name="table_name", label="Table", type=FieldType.TEXT, placeholder="Select a table...", required=False),
        ConfigField(name="view", label="View Name (optional)", type=FieldType.TEXT, placeholder="Grid view"),
        ConfigField(name="filter_formula", label="Filter Formula (optional)", type=FieldType.TEXT, placeholder="{Status} = 'Active'"),
        ConfigField(name="max_records", label="Max Records", type=FieldType.NUMBER, default=100),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx, json
        token, def_base, def_table, conn_conf, err = await _resolve_airtable_creds(config)
        if err: return ExecutionResult(success=False, error=err)
        if not token: return ExecutionResult(success=False, error="Airtable Personal Access Token is required")
        base_id, table_name = _parse_airtable_target(config.get("base_id") or def_base or "", config.get("table_name") or def_table or "")
        if not base_id or not table_name:
            return ExecutionResult(success=False, error="Base ID and Table Name are required")

        cap = max(100, int(config.get("max_records_cap") or conn_conf.get("max_records_cap") or 50000))
        timeout_sec = float(config.get("timeout_sec") or conn_conf.get("timeout_sec") or 60.0)
        max_records = max(1, min(int(config.get("max_records") or 100), cap))
        url = f"{API_ROOT}/{quote(base_id)}/{quote(table_name)}"
        headers = {"Authorization": f"Bearer {token}"}
        records: List[Dict[str, Any]] = []
        offset = None

        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                while len(records) < max_records:
                    params: Dict[str, Any] = {"pageSize": min(100, max_records - len(records))}
                    if config.get("view"): params["view"] = str(config["view"]).strip()
                    if config.get("filter_formula"): params["filterByFormula"] = str(config["filter_formula"]).strip()
                    if offset: params["offset"] = offset
                    r = await client.get(url, headers=headers, params=params)
                    if r.status_code >= 400:
                        return ExecutionResult(success=False, error=f"Airtable API error ({r.status_code}): {r.text[:200]}")
                    data = r.json()
                    for item in data.get("records") or []:
                        flds = item.get("fields") or {}
                        text_val = flds.get("text") or flds.get("Text") or flds.get("Name") or flds.get("Title") or json.dumps(flds, ensure_ascii=False)
                        row = {"id": item.get("id", ""), "createdTime": item.get("createdTime", ""), "text": str(text_val), **flds}
                        records.append(row)
                    offset = data.get("offset")
                    if not offset: break
            return ExecutionResult(success=True, data={"records": records[:max_records], "count": len(records[:max_records]), "base_id": base_id, "table_name": table_name}, logs=[f"Read {len(records[:max_records])} records from Airtable '{table_name}'"])
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))


class _BaseAirtableTarget(BaseComponent):
    category = "vector"
    description = "Write or update records in an Airtable table"
    icon = "\U0001f4e4"
    config_fields = [
        ConfigField(name="connector_id", label="Airtable Connector", type=FieldType.CONNECTOR, connectorCategories=["integrations"], connectorProviders=["airtable"], required=True),
        ConfigField(name="table_name", label="Table", type=FieldType.TEXT, placeholder="Select a table...", required=False),
        ConfigField(name="mode", label="Write Mode", type=FieldType.SELECT, options=["Create Records", "Update Record"], default="Create Records"),
        ConfigField(name="record_id", label="Record ID (for Update)", type=FieldType.TEXT, placeholder="recXXXXXXXXXXXXXX"),
        ConfigField(name="fields", label="Fields JSON (optional if upstream records provided)", type=FieldType.JSON, placeholder='{"Name": "{{input.name}}"}'),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx, json
        token, def_base, def_table, conn_conf, err = await _resolve_airtable_creds(config)
        if err: return ExecutionResult(success=False, error=err)
        batch_size = max(1, min(int(config.get("batch_size") or conn_conf.get("batch_size") or 10), 10))
        concurrency = max(1, min(int(config.get("concurrency") or conn_conf.get("concurrency") or 5), 20))
        max_retries = max(0, min(int(config.get("max_retries") or conn_conf.get("max_retries") or 5), 15))
        timeout_sec = float(config.get("timeout_sec") or conn_conf.get("timeout_sec") or 60.0)
        raw_tc = config.get("typecast") if config.get("typecast") is not None else conn_conf.get("typecast", True)
        use_typecast = str(raw_tc).strip().lower() not in ("false", "0", "no")
        if not token: return ExecutionResult(success=False, error="Airtable Personal Access Token is required")
        base_id, table_name = _parse_airtable_target(config.get("base_id") or def_base or "", config.get("table_name") or def_table or "")
        if not base_id or not table_name:
            return ExecutionResult(success=False, error="Base ID and Table Name are required")

        url = f"{API_ROOT}/{quote(base_id)}/{quote(table_name)}"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        mode = str(config.get("mode") or config.get("action") or "Create Records")
        raw_fields = config.get("fields")
        parsed_fields: Dict[str, Any] = {}
        if isinstance(raw_fields, dict):
            parsed_fields = raw_fields
        elif isinstance(raw_fields, str) and raw_fields.strip():
            try: parsed_fields = json.loads(raw_fields)
            except Exception as e: return ExecutionResult(success=False, error=f"Invalid Fields JSON: {e}")

        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                if mode == "Update Record":
                    rec_id = str(config.get("record_id") or (inputs.get("id") if isinstance(inputs, dict) else "") or "").strip()
                    if not rec_id: return ExecutionResult(success=False, error="Record ID is required for Update Record")
                    r = await client.patch(f"{url}/{quote(rec_id)}", headers=headers, json={"fields": parsed_fields})
                    if r.status_code >= 400: return ExecutionResult(success=False, error=f"Airtable API error ({r.status_code}): {r.text[:200]}")
                    return ExecutionResult(success=True, data=r.json(), logs=[f"Updated Airtable record {rec_id}"])

                rows_to_write: List[Dict[str, Any]] = []
                if parsed_fields:
                    rows_to_write = [{"fields": parsed_fields}]
                elif isinstance(inputs, dict) and isinstance(inputs.get("records"), list):
                    for rec in inputs["records"]:
                        if isinstance(rec, dict):
                            clean = {k: v for k, v in rec.items() if k not in ("id", "createdTime")}
                            if clean: rows_to_write.append({"fields": clean})
                if not rows_to_write:
                    return ExecutionResult(success=False, error="No Fields JSON or upstream records provided")

                import asyncio
                batches = [rows_to_write[i:i+batch_size] for i in range(0, len(rows_to_write), batch_size)]
                sem = asyncio.Semaphore(concurrency)

                async def _post_batch(batch: List[Dict[str, Any]]):
                    async with sem:
                        for attempt in range(max_retries + 1):
                            r = await client.post(url, headers=headers, json={"records": batch, "typecast": use_typecast})
                            if r.status_code == 429 and attempt < max_retries:
                                retry_after = float(r.headers.get("Retry-After") or (1.5 * (attempt + 1)))
                                await asyncio.sleep(min(retry_after, 15.0))
                                continue
                            if r.status_code >= 400:
                                raise RuntimeError(f"Airtable API error ({r.status_code}): {r.text[:200]}")
                            return r.json().get("records") or []
                        raise RuntimeError("Airtable API rate limit (429) persisted after retries")

                batch_results = await asyncio.gather(*[_post_batch(b) for b in batches])
                created: List[Dict[str, Any]] = [rec for sub in batch_results for rec in sub]
                return ExecutionResult(success=True, data={"records": created, "count": len(created)}, logs=[f"Created {len(created)} Airtable record(s) in '{table_name}' ({len(batches)} batches, concurrency={concurrency})"])
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))

@register_component
class AirtableTargetComponent(_BaseAirtableTarget):
    component_type = "airtable-target"
    name = "Airtable Target"

@register_component
class AirtableComponent(_BaseAirtableTarget):
    component_type = "airtable"
    name = "Airtable Target"
