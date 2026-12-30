import json
import uuid
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel

from core.auth import ProjectContext, require_permission
from core.database import get_connection
from engine import pgconn, supabase_rest
from engine.connectors import (
    CATEGORIES, PROVIDERS, SELECT_COLUMNS, encrypt_credentials_blob, ensure_integrations_category_allowed,
    merge_config, merge_credentials, normalize_config, row_to_internal, row_to_public,
)
from engine.io import ConnectorIOError
from engine.probe import probe_connector

router = APIRouter()
DISCOVER_PROVIDERS = ("pgvector", "postgresql", "mysql", "mariadb", "mssql", "oracle", "sqlite")


class ConnectorCreate(BaseModel):
    name: str
    category: str
    provider: str
    config: Dict[str, Any] = {}
    credentials: Optional[Dict[str, Any]] = None


class ConnectorUpdate(BaseModel):
    name: Optional[str] = None
    provider: Optional[str] = None
    config: Optional[Dict[str, Any]] = None
    credentials: Optional[Dict[str, Any]] = None


def _check_supabase_https(provider: str, config: Dict[str, Any], credentials: Dict[str, Any]) -> Dict[str, Any]:
    mode = config.get("connection_mode")
    if mode and mode not in supabase_rest.MODES:
        raise HTTPException(status_code=400, detail=f"connection_mode must be one of {', '.join(supabase_rest.MODES)}")
    if not supabase_rest.uses_https({"provider": provider, "config": config}):
        return config
    try:
        project_url = supabase_rest.normalize_project_url(str(config.get("project_url", "")))
    except ConnectorIOError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not credentials.get("api_key"):
        raise HTTPException(status_code=400, detail="A Service Role / Anon key is required for the Supabase HTTPS API")
    return {**config, "project_url": project_url}


class DiscoverRequest(BaseModel):
    provider: str = "pgvector"
    connector_id: Optional[str] = None
    config: Dict[str, Any] = {}
    credentials: Optional[Dict[str, Any]] = None


def _validate_provider(category: str, provider: str) -> None:
    if category not in CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {', '.join(CATEGORIES)}")
    info = PROVIDERS.get(provider)
    if not info or info["category"] != category:
        valid = [p for p, i in PROVIDERS.items() if i["category"] == category]
        raise HTTPException(status_code=400, detail=f"provider for '{category}' must be one of {', '.join(valid)}")


def _clean_config(config: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return normalize_config(config)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/providers")
async def list_providers():
    return {
        category: [{"id": p, "label": i["label"]} for p, i in PROVIDERS.items() if i["category"] == category]
        for category in CATEGORIES
    }


@router.get("")
async def get_connectors(
    category: Optional[str] = Query(None),
    ctx: ProjectContext = Depends(require_permission("connectors:read")),
):
    categories = [c.strip() for c in category.split(",") if c.strip()] if category else list(CATEGORIES)
    invalid = [c for c in categories if c not in CATEGORIES]
    if invalid:
        raise HTTPException(status_code=400, detail=f"Unknown category: {', '.join(invalid)}")
    await ensure_integrations_category_allowed()
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            f"SELECT {SELECT_COLUMNS} FROM connectors WHERE org_id = $1 AND project_id = $2 AND category = ANY($3::text[]) ORDER BY category, name",
            ctx.org_id, ctx.project_id, categories,
        )
        return [row_to_public(r) for r in rows]
    finally:
        await conn.close()


@router.post("/validate-sql")
async def validate_connector_sql(
    payload: Dict[str, Any],
    ctx: ProjectContext = Depends(require_permission("connectors:read")),
):
    from engine.connectors import load_connector
    from workflow_components.vector.document_embedder import _extract_rdb_records
    connector = await load_connector(payload.get("connector_id"), org_id=ctx.org_id, project_id=ctx.project_id)
    if not connector:
        raise HTTPException(status_code=404, detail="Database connector not found")
    sql_query = str(payload.get("sql_query") or "").strip().rstrip(";")
    table_name = str(payload.get("table_name") or "").strip().lower().lower()
    sql_filter = str(payload.get("sql_filter") or "").strip()
    if not sql_query and not table_name:
        return {"valid": False, "error": "Select a table or enter a SQL query first."}
    if sql_query and not sql_query.lower().startswith("select"):
        return {"valid": False, "error": "Only SELECT queries are permitted in Relational DB Source."}
    try:
        eff_q = f"SELECT * FROM ({sql_query}) _sub WHERE {sql_filter}" if (sql_query and sql_filter) else (f"SELECT * FROM {table_name} WHERE {sql_filter}" if (table_name and sql_filter) else (sql_query or table_name))
        rows = await _extract_rdb_records(connector, eff_q, "", 1)
        return {"valid": True, "message": f"SQL verified successfully ({len(rows)} sample row(s) matched)."}
    except Exception as exc:
        return {"valid": False, "error": str(exc)}

@router.post("/discover")
async def discover_tables(
    request: DiscoverRequest,
    ctx: ProjectContext = Depends(require_permission("connectors:read")),
):
    if request.provider not in DISCOVER_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Table discovery supports: {', '.join(DISCOVER_PROVIDERS)}")
    config = _clean_config(request.config)
    credentials = merge_credentials({}, request.credentials or {})
    if request.connector_id:
        conn = await get_connection()
        try:
            row = await conn.fetchrow(
                f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3",
                request.connector_id, ctx.org_id, ctx.project_id,
            )
        finally:
            await conn.close()
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        stored = row_to_internal(row)
        config = merge_config(stored["config"], config)
        credentials = merge_credentials(stored["credentials"], request.credentials)
    target = {"name": "discover", "provider": request.provider, "config": config, "credentials": credentials}
    try:
        if supabase_rest.uses_https(target):
            return await supabase_rest.discover(target)
        if request.provider == 'postgresql':
            from engine.probe_system import discover_rdb
            schema_res = await pgconn.discover_schema(target)
            rdb_res = await discover_rdb(target)
            return {**schema_res, **rdb_res}
        if request.provider != 'pgvector':
            from engine.rdb_multi import discover_rdb_tables
            return await discover_rdb_tables(target)
        return await pgconn.discover_schema(target)
    except ConnectorIOError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read the database catalog: {exc}")



@router.post("/create-table")
async def create_connector_table(payload: Dict[str, Any] = Body(default={}), ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    from engine.connectors import load_connector
    from engine.rdb_multi import create_rdb_table, normalize_provider
    cid, tname, cols = str(payload.get("connector_id") or "").strip(), str(payload.get("table_name") or "").strip(), payload.get("columns") or []
    if not cid or not tname or not isinstance(cols, list) or not cols: raise HTTPException(status_code=400, detail="connector_id, table_name, and columns are required")
    connector = await load_connector(cid, org_id=ctx.org_id, project_id=ctx.project_id)
    if not connector: raise HTTPException(status_code=404, detail="Relational DB connector not found")
    eff_t = tname.upper() if normalize_provider(connector) == "oracle" else tname.lower()
    try: ddl = await create_rdb_table(connector, eff_t, cols)
    except Exception as exc: raise HTTPException(status_code=400, detail=f"Failed to create table: {exc}")
    return {"created": True, "table_name": eff_t, "ddl": ddl}

_OAUTH_PENDING_STATES: Dict[str, Dict[str, Any]] = {}


@router.post("/google/oauth/start")
async def google_oauth_start(
    payload: Dict[str, Any] = Body(default={}),
    ctx: ProjectContext = Depends(require_permission("connectors:write")),
):
    import os, secrets, time
    from urllib.parse import urlencode
    def _clean(val: Any) -> str:
        s = str(val or "").strip()
        return "" if s in ("[Credentials]", "********") or s.startswith("****") else s

    provider = _clean(payload.get("provider")) or "gmail"
    connector_id = _clean(payload.get("connector_id"))
    name = _clean(payload.get("name")) or "Google Account"
    cid_val = _clean(payload.get("client_id"))
    csec_val = _clean(payload.get("client_secret"))

    if connector_id and (not cid_val or not csec_val):
        conn = await get_connection()
        try:
            row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
            if row:
                internal = row_to_internal(row)
                if not cid_val:
                    cid_val = _clean((internal.get("credentials") or {}).get("client_id") or (internal.get("config") or {}).get("client_id"))
                if not csec_val:
                    csec_val = _clean((internal.get("credentials") or {}).get("client_secret"))
        finally:
            await conn.close()

    cid_val = cid_val or str(os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    csec_val = csec_val or str(os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    if not cid_val or not csec_val:
        raise HTTPException(status_code=400, detail="Paste your real Google OAuth Client ID and Client Secret first, then click Sign in with Google.")

    redirect_uri = str(os.getenv("GOOGLE_OAUTH_REDIRECT_URI") or "http://localhost:8000/api/connectors/google/oauth/callback").strip()
    scopes = [
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/gmail.modify" if provider == "gmail" else "https://www.googleapis.com/auth/spreadsheets",
    ]
    now = time.time()
    for k in [k for k, v in _OAUTH_PENDING_STATES.items() if v.get("expires_at", 0) < now]:
        _OAUTH_PENDING_STATES.pop(k, None)
    state = secrets.token_urlsafe(32)
    _OAUTH_PENDING_STATES[state] = {
        "org_id": str(ctx.org_id), "project_id": str(ctx.project_id), "user_id": str(getattr(ctx, "user_id", "") or ""),
        "provider": provider, "connector_id": connector_id, "name": name,
        "client_id": cid_val, "client_secret": csec_val, "expires_at": now + 600,
    }
    params = urlencode({"client_id": cid_val, "redirect_uri": redirect_uri, "response_type": "code", "scope": " ".join(scopes), "access_type": "offline", "prompt": "consent", "state": state})
    return {"auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}"}


@router.get("/google/oauth/callback")
async def google_oauth_callback(code: str = "", state: str = "", error: str = ""):
    import os, time, httpx
    from fastapi.responses import HTMLResponse
    if error:
        return HTMLResponse(f"<script>window.opener?.postMessage({{type:'google-oauth-error',error:{json.dumps(error)}}},'*');window.close();</script><p>Google OAuth error: {error}</p>")
    st = _OAUTH_PENDING_STATES.pop(state, None)
    if not st or st.get("expires_at", 0) < time.time():
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state")
    client_id = str(st.get("client_id") or os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    client_secret = str(st.get("client_secret") or os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    redirect_uri = str(os.getenv("GOOGLE_OAUTH_REDIRECT_URI") or "http://localhost:8000/api/connectors/google/oauth/callback").strip()
    async with httpx.AsyncClient(timeout=20.0) as client:
        tr_res = await client.post("https://oauth2.googleapis.com/token", data={"code": code, "client_id": client_id, "client_secret": client_secret, "redirect_uri": redirect_uri, "grant_type": "authorization_code"})
        if tr_res.status_code >= 400:
            return HTMLResponse(f"<p>Token exchange failed: {tr_res.text[:300]}</p>", status_code=400)
        tok_data = tr_res.json()
        access_tok = tok_data.get("access_token", "")
        refresh_tok = tok_data.get("refresh_token", "")
        ui = await client.get("https://www.googleapis.com/oauth2/v2/userinfo", headers={"Authorization": f"Bearer {access_tok}"})
        email_addr = (ui.json().get("email") if ui.status_code < 400 else "") or ""
    conn = await get_connection()
    try:
        cid = str(st.get("connector_id") or "").strip()
        prov = str(st.get("provider") or "gmail").strip()
        if cid:
            row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", cid, st["org_id"], st["project_id"])
            if row:
                internal = row_to_internal(row)
                new_creds = {**(internal.get("credentials") or {}), "access_token": access_tok, **({"refresh_token": refresh_tok} if refresh_tok else {}), **({"client_id": client_id} if client_id else {}), **({"client_secret": client_secret} if client_secret else {}), **({"email": email_addr} if email_addr else {})}
                new_conf = {**(internal.get("config") or {}), "auth_mode": "oauth", **({"email": email_addr} if email_addr else {})}
                await conn.execute("UPDATE connectors SET encrypted_secrets = $1, config_json = $2, status = 'connected', status_message = $3, last_tested_at = NOW(), updated_at = NOW() WHERE id = $4", encrypt_credentials_blob(new_creds), json.dumps(new_conf), f"Connected via Google OAuth2 ({email_addr or 'verified'})", cid)
        else:
            cid = f"conn_{uuid.uuid4().hex[:12]}"
            cname = str(st.get("name") or (f"Gmail ({email_addr})" if email_addr else "Gmail")).strip()
            new_creds = {"access_token": access_tok, **({"refresh_token": refresh_tok} if refresh_tok else {}), **({"email": email_addr} if email_addr else {})}
            new_conf = {"auth_mode": "oauth", **({"email": email_addr} if email_addr else {})}
            await conn.execute("INSERT INTO connectors (id, org_id, project_id, name, category, provider, config_json, credentials_json, encrypted_secrets, status, status_message, last_tested_at) VALUES ($1,$2,$3,$4,'integrations',$5,$6,NULL,$7,'connected',$8,NOW())", cid, st["org_id"], st["project_id"], cname, prov, json.dumps(new_conf), encrypt_credentials_blob(new_creds), f"Connected via Google OAuth2 ({email_addr or 'verified'})")
    finally:
        await conn.close()
    return HTMLResponse(f"<script>window.opener?.postMessage({{type:'google-oauth-success',connector_id:{json.dumps(cid)},email:{json.dumps(email_addr)}}},'*');window.close();</script><p>Connected {email_addr}! You can close this window.</p>")


@router.get("/{connector_id}/airtable/tables")
async def list_airtable_tables(connector_id: str, ctx: ProjectContext = Depends(require_permission("connectors:read"))):
    import re, httpx
    from urllib.parse import quote
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
        if not row: raise HTTPException(status_code=404, detail="Connector not found")
        internal = row_to_internal(row)
    finally:
        await conn.close()
    if internal.get("provider") != "airtable":
        raise HTTPException(status_code=400, detail="Not an Airtable connector")
    creds, conf = internal.get("credentials") or {}, internal.get("config") or {}
    token = str(creds.get("api_key") or creds.get("personal_access_token") or conf.get("api_key") or "").strip()
    m = re.search(r"(app[a-zA-Z0-9]+)", str(conf.get("base_id") or "").strip())
    base_id = m.group(1) if m else str(conf.get("base_id") or "").strip()
    if not token or not base_id:
        raise HTTPException(status_code=400, detail="Token or Base ID missing on connector")
    async with httpx.AsyncClient(timeout=15.0) as client:
        meta_url = "https://" + "api.airtable.com" + f"/v0/meta/bases/{quote(base_id)}/tables"
        res = await client.get(meta_url, headers={"Authorization": f"Bearer {token}"})
    if res.status_code >= 400:
        raise HTTPException(status_code=400, detail=f"Airtable API error ({res.status_code}): {res.text[:200]}")
    tables = [{"id": t.get("id", ""), "name": t.get("name", ""), "fields": [f.get("name", "") for f in (t.get("fields") or []) if f.get("name")]} for t in (res.json().get("tables") or []) if t.get("name")]
    return {"base_id": base_id, "default_table": str(conf.get("table_name") or "").strip(), "tables": tables}

@router.get("/{connector_id}/google-sheets/sheets")
async def list_google_sheets_tabs(connector_id: str, spreadsheet_id: str = "", ctx: ProjectContext = Depends(require_permission("connectors:read"))):
    import httpx
    from urllib.parse import quote
    from workflow_components.integrations.google_sheets import SHEETS_API, _parse_spreadsheet_id, _a1_range, get_google_sheets_auth
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        internal = row_to_internal(row)
    finally:
        await conn.close()
    if internal.get("provider") != "google_sheets":
        raise HTTPException(status_code=400, detail="Not a Google Sheets connector")
    creds, conf = internal.get("credentials") or {}, internal.get("config") or {}
    sid = _parse_spreadsheet_id(spreadsheet_id or conf.get("spreadsheet_id") or "")
    if not sid:
        raise HTTPException(status_code=400, detail="Spreadsheet ID is missing on connector and node")
    headers, qparams, auth_err = await get_google_sheets_auth(creds, conf, timeout_sec=15.0)
    if auth_err:
        raise HTTPException(status_code=400, detail=auth_err)
    async with httpx.AsyncClient(timeout=15.0) as client:
        res = await client.get(f"{SHEETS_API}/{quote(sid)}", headers=headers, params={**qparams, "includeGridData": "false"})
        if res.status_code >= 400:
            raise HTTPException(status_code=400, detail=f"Google Sheets API error ({res.status_code}): {res.text[:200]}")
        meta = res.json()
        sheets_out = []
        for s in (meta.get("sheets") or [])[:20]:
            props = s.get("properties") or {}
            title = str(props.get("title") or "").strip()
            if not title:
                continue
            cols = []
            try:
                hr = await client.get(f"{SHEETS_API}/{quote(sid)}/values/{quote(_a1_range(title, '1:1'), safe='')}", headers=headers, params=qparams)
                if hr.status_code < 400:
                    vals = hr.json().get("values") or []
                    if vals and vals[0]:
                        cols = [str(c).strip() for c in vals[0] if str(c).strip()]
            except Exception:
                pass
            sheets_out.append({"id": str(props.get("sheetId", title)), "name": title, "fields": cols})
    return {"spreadsheet_id": sid, "title": (meta.get("properties") or {}).get("title") or sid, "default_sheet": str(conf.get("sheet_name") or "").strip(), "sheets": sheets_out}

@router.get("/{connector_id}")
async def get_connector(
    connector_id: str,
    ctx: ProjectContext = Depends(require_permission("connectors:read")),
):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3",
            connector_id, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        return row_to_public(row)
    finally:
        await conn.close()


@router.post("")
async def create_connector(
    connector: ConnectorCreate,
    ctx: ProjectContext = Depends(require_permission("connectors:write")),
):
    name = connector.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="name is required")
    _validate_provider(connector.category, connector.provider)
    from core.credential_vault import extract_uri_passwords
    config = _clean_config(connector.config)
    credentials = merge_credentials({}, connector.credentials or {})
    config = _check_supabase_https(connector.provider, config, credentials)
    config, credentials = extract_uri_passwords(config, credentials)
    enc_blob = encrypt_credentials_blob(credentials)
    await ensure_integrations_category_allowed()

    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"""
            INSERT INTO connectors (id, org_id, project_id, name, category, provider, config_json, credentials_json, encrypted_secrets)
            VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8)
            RETURNING {SELECT_COLUMNS}
            """,
            f"conn_{uuid.uuid4().hex[:12]}", ctx.org_id, ctx.project_id,
            name, connector.category, connector.provider, json.dumps(config), enc_blob,
        )
        return row_to_public(row)
    except Exception as exc:
        if exc.__class__.__name__ == "UniqueViolationError":
            raise HTTPException(status_code=409, detail=f"Connector '{name}' already exists in this project")
        raise HTTPException(status_code=400, detail=f"Could not save connector: {exc}")
    finally:
        await conn.close()

@router.put("/{connector_id}")
async def update_connector(
    connector_id: str,
    update: ConnectorUpdate,
    ctx: ProjectContext = Depends(require_permission("connectors:write")),
):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3",
            connector_id, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        current = row_to_internal(row)
        provider = update.provider or current["provider"]
        _validate_provider(current["category"], provider)
        from core.credential_vault import extract_uri_passwords
        config = merge_config(current["config"], _clean_config(update.config)) if update.config is not None else current["config"]
        credentials = merge_credentials(current["credentials"], update.credentials)
        config = _check_supabase_https(provider, config, credentials)
        config, credentials = extract_uri_passwords(config, credentials)
        name = update.name.strip() if update.name is not None else current["name"]
        if not name:
            raise HTTPException(status_code=400, detail="name is required")
        connection_changed = provider != current["provider"] or config != current["config"] or credentials != current["credentials"]
        enc_blob = encrypt_credentials_blob(credentials)
        row = await conn.fetchrow(
            f"""
            UPDATE connectors SET
                name = $4, provider = $5, config_json = $6, credentials_json = NULL, encrypted_secrets = $7,
                status = CASE WHEN $8 THEN 'untested' ELSE status END,
                status_message = CASE WHEN $8 THEN NULL ELSE status_message END, updated_at = NOW()
            WHERE id = $1 AND org_id = $2 AND project_id = $3
            RETURNING {SELECT_COLUMNS}
            """,
            connector_id, ctx.org_id, ctx.project_id, name, provider, json.dumps(config), enc_blob, connection_changed,
        )
        return row_to_public(row)
    finally:
        await conn.close()


@router.delete("/{connector_id}")
async def delete_connector(connector_id: str, ctx: ProjectContext = Depends(require_permission("connectors:delete"))):
    conn = await get_connection()
    try:
        result = await conn.execute("DELETE FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
        if result == "DELETE 0":
            raise HTTPException(status_code=404, detail="Connector not found")
        return {"message": "Connector deleted successfully", "id": connector_id}
    finally:
        await conn.close()


@router.post("/{connector_id}/duplicate")
async def duplicate_connector(connector_id: str, ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    conn = await get_connection()
    try:
        source = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
        if not source:
            raise HTTPException(status_code=404, detail="Connector not found")
        enc_blob = encrypt_credentials_blob(row_to_internal(source)["credentials"])
        taken = {r["name"] for r in await conn.fetch("SELECT name FROM connectors WHERE org_id = $1 AND project_id = $2 AND name LIKE $3", ctx.org_id, ctx.project_id, f"{source['name']}\\_copy%")}
        name, number = f"{source['name']}_copy", 2
        while name in taken:
            name, number = f"{source['name']}_copy{number}", number + 1
        row = await conn.fetchrow(
            f"INSERT INTO connectors (id, org_id, project_id, name, category, provider, config_json, credentials_json, encrypted_secrets) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8) RETURNING {SELECT_COLUMNS}",
            f"conn_{uuid.uuid4().hex[:12]}", ctx.org_id, ctx.project_id, name, source["category"], source["provider"], source["config_json"], enc_blob,
        )
        return row_to_public(row)
    finally:
        await conn.close()


@router.post("/{connector_id}/test")
async def test_connector(connector_id: str, ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3", connector_id, ctx.org_id, ctx.project_id)
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        result = await probe_connector(row_to_internal(row))
        updated = await conn.fetchrow(
            f"UPDATE connectors SET status = $4, status_message = $5, last_tested_at = NOW(), updated_at = NOW() WHERE id = $1 AND org_id = $2 AND project_id = $3 RETURNING {SELECT_COLUMNS}",
            connector_id, ctx.org_id, ctx.project_id, result["status"], result["message"],
        )
        return {**result, "connector": row_to_public(updated)}
    finally:
        await conn.close()


@router.post("/port-check")
async def check_connector_ports(payload: Optional[Dict[str, Any]] = Body(default=None), ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    import asyncio, socket, time
    body = payload or {}
    provider = str(body.get("provider") or "gmail").strip().lower()
    targets = body.get("targets") or ([
        {"key": "smtp_ssl", "protocol": "SMTP (SSL)", "host": "smtp.gmail.com", "port": 465},
        {"key": "smtp_tls", "protocol": "SMTP (STARTTLS)", "host": "smtp.gmail.com", "port": 587},
        {"key": "imap_ssl", "protocol": "IMAP (SSL)", "host": "imap.gmail.com", "port": 993},
    ] if provider == "gmail" else [])
    def _one(t: dict) -> dict:
        h, p = str(t.get("host") or "").strip(), int(t.get("port") or 0)
        t0 = time.perf_counter()
        try:
            with socket.create_connection((h, p), timeout=4.0):
                ms = round((time.perf_counter() - t0) * 1000)
                return {**t, "open": True, "latency_ms": ms, "message": f"Open ({ms} ms)"}
        except Exception as e:
            return {**t, "open": False, "latency_ms": None, "message": str(e)}
    res = await asyncio.gather(*(asyncio.to_thread(_one, t) for t in targets))
    return {"provider": provider, "results": list(res)}
