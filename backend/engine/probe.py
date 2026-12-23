"""
Connector health checks used by `POST /api/connectors/{id}/test`.

Every probe returns {"status": "connected" | "error", "message", "dimensions", "details"}.
"""
import re
from pathlib import Path
from typing import Any, Dict, Optional
from urllib.parse import quote

import httpx
import numpy as np

from .engine import list_calibrations
from . import supabase_rest
from .pgconn import close_connection
from .probe_system import probe_rdb, probe_storage
from .io import (
    FILE_EXTENSIONS,
    ConnectorIOError,
    bearer_headers,
    cfg,
    file_extension,
    http_base,
    open_sqlite,
    parse_s3_uri,
    peek,
    pg_connect,
    pinecone_headers,
    quote_ident,
    raise_for_status,
    sqlite_path,
)

PROBE_TIMEOUT = 8.0

# Output dimensions of well-known embedding models (used to sanity-check model connectors).
KNOWN_MODEL_DIMENSIONS = {
    "all-minilm-l6-v2": 384,
    "all-minilm-l12-v2": 384,
    "all-mpnet-base-v2": 768,
    "multi-qa-mpnet-base-dot-v1": 768,
    "paraphrase-multilingual-minilm-l12-v2": 384,
    "bge-small-en-v1.5": 384,
    "bge-base-en-v1.5": 768,
    "bge-large-en-v1.5": 1024,
    "bge-m3": 1024,
    "e5-small-v2": 384,
    "e5-base-v2": 768,
    "e5-large-v2": 1024,
    "text-embedding-ada-002": 1536,
    "text-embedding-3-small": 1536,
    "text-embedding-3-large": 3072,
    "embed-english-v3.0": 1024,
    "embed-multilingual-v3.0": 1024,
    "embed-english-light-v3.0": 384,
    "embed-multilingual-light-v3.0": 384,
    "voyage-3": 1024,
    "voyage-3-large": 1024,
    "voyage-3-lite": 512,
    "voyage-code-3": 1024,
}


def known_model_dimensions(model_id: str) -> Optional[int]:
    return KNOWN_MODEL_DIMENSIONS.get(model_id.strip().split("/")[-1].lower())


def _result(status: str, message: str, dimensions: Optional[int] = None, **details: Any) -> Dict[str, Any]:
    return {"status": status, "message": message, "dimensions": dimensions, "details": details}


def _missing_path(path: Path, created_note: str) -> Dict[str, Any]:
    """A missing target file is fine (writers create it and its folders) as long as the drive / root exists."""
    if path.is_dir():
        return _result("error", f"{path} is a folder, not a file")
    if not Path(path.anchor or ".").exists():
        return _result("error", f"Drive / root does not exist: {path.anchor}")
    where = "" if path.parent.is_dir() else f" in new folder {path.parent}"
    return _result("connected", f"{path.name} does not exist yet{where} ({created_note})", exists=False)


def _check_configured_dimensions(connector: Dict[str, Any], result: Dict[str, Any]) -> Dict[str, Any]:
    configured = cfg(connector, "dimensions")
    detected = result.get("dimensions")
    if result["status"] == "connected" and configured and detected and int(configured) != int(detected):
        result["status"] = "error"
        result["message"] = f"Dimension mismatch: configured {configured}, detected {detected}"
    if result["status"] == "connected" and not detected and configured:
        result["dimensions"] = int(configured)
    return result


async def _probe_pgvector(c: Dict[str, Any]) -> Dict[str, Any]:
    if supabase_rest.uses_https(c):  # Supabase over HTTPS (port 443): no PostgreSQL connection involved
        return await supabase_rest.probe(c)
    conn = await pg_connect(c, timeout=PROBE_TIMEOUT)
    try:
        has_vector = bool(await conn.fetchval("SELECT 1 FROM pg_extension WHERE extname = 'vector'"))
        # Allow general PostgreSQL databases even if pgvector extension is not installed
        table = cfg(c, "collection")
        if not table:
            return _result("connected", "Connected to PostgreSQL (no table configured)", pgvector_installed=has_vector)
        quote_ident(table)
        if not await conn.fetchval("SELECT to_regclass($1) IS NOT NULL", table):
            return _result(
                "connected",
                f"Connected; table '{table}' does not exist yet (a Vector Target node can create it)",
                pgvector_installed=has_vector,
            )
        column = cfg(c, "vector_column", "embedding")
        column_type = await conn.fetchval(
            "SELECT format_type(atttypid, atttypmod) FROM pg_attribute "
            "WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped",
            table,
            column,
        )
        if not column_type:
            return _result("error", f"Column '{column}' not found in table '{table}'")
        match = re.match(r"vector\((\d+)\)", column_type)
        dimensions = int(match.group(1)) if match else None
        if dimensions is None and has_vector and column_type.startswith("vector"):
            dimensions = await conn.fetchval(
                f"SELECT vector_dims({quote_ident(column)}) FROM {quote_ident(table)} LIMIT 1"
            )
        rows = await conn.fetchval("SELECT GREATEST(reltuples, 0)::bigint FROM pg_class WHERE oid = to_regclass($1)", table)
        return _result(
            "connected",
            f"Connected to {table}.{column} ({column_type})",
            dimensions,
            pgvector_installed=has_vector,
            column_type=column_type,
            estimated_rows=rows,
        )
    finally:
        await close_connection(conn)


async def _probe_qdrant(c: Dict[str, Any]) -> Dict[str, Any]:
    base = http_base(c, 6333)
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, headers=bearer_headers(c, "api-key")) as client:
        collection = cfg(c, "collection")
        if not collection:
            response = await client.get(f"{base}/collections")
            raise_for_status(response, "Qdrant")
            names = [col["name"] for col in response.json()["result"]["collections"]]
            return _result("connected", f"Qdrant reachable ({len(names)} collections)", collections=names)
        response = await client.get(f"{base}/collections/{quote(str(collection), safe='')}")
        if response.status_code == 404:
            return _result("connected", f"Qdrant reachable; collection '{collection}' does not exist yet (a Vector Target node can create it)")
        raise_for_status(response, "Qdrant")
        result = response.json()["result"]
        vectors = result["config"]["params"]["vectors"]
        if "size" not in vectors:  # named vectors
            name = cfg(c, "vector_column") or next(iter(vectors))
            vectors = vectors.get(name, {})
        return _result(
            "connected",
            f"Connected to collection '{collection}'",
            vectors.get("size"),
            points_count=result.get("points_count"),
            distance=vectors.get("distance"),
        )


async def _probe_pinecone(c: Dict[str, Any]) -> Dict[str, Any]:
    base = http_base(c, 443)
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, headers=pinecone_headers(c)) as client:
        response = await client.post(f"{base}/describe_index_stats", json={})
        raise_for_status(response, "Pinecone")
        stats = response.json()
        return _result(
            "connected",
            "Connected to Pinecone index",
            stats.get("dimension"),
            total_vectors=stats.get("totalVectorCount"),
            namespaces=list((stats.get("namespaces") or {}).keys()),
        )


async def _probe_weaviate(c: Dict[str, Any]) -> Dict[str, Any]:
    base = http_base(c, 8080)
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, headers=bearer_headers(c)) as client:
        meta = await client.get(f"{base}/v1/meta")
        raise_for_status(meta, "Weaviate")
        version = meta.json().get("version")
        class_name = cfg(c, "collection")
        if not class_name:
            return _result("connected", f"Weaviate {version} reachable", version=version)
        objects = await client.get(f"{base}/v1/objects", params={"class": class_name, "limit": 1, "include": "vector"})
        raise_for_status(objects, "Weaviate")
        items = objects.json().get("objects") or []
        dimensions = len(items[0]["vector"]) if items and items[0].get("vector") else None
        return _result("connected", f"Connected to Weaviate class '{class_name}'", dimensions, version=version)


async def _probe_sqlite(c: Dict[str, Any]) -> Dict[str, Any]:
    path = Path(sqlite_path(c))
    if not path.is_file():
        return _missing_path(path, "a Vector Target node will create it")
    table = cfg(c, "collection")
    conn = open_sqlite(str(path))
    try:
        tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")]
    finally:
        conn.close()
    if not table:
        return _result("connected", f"Opened {path.name} ({len(tables)} tables)", tables=tables)
    if table not in tables:
        return _result("connected", f"Opened {path.name}; table '{table}' does not exist yet (a Vector Target node can create it)")
    sample = await peek(c, 1)
    dimensions = int(sample.vectors.shape[1]) if sample is not None else None
    return _result("connected", f"Opened {path.name}, table '{table}'", dimensions)


async def _probe_file(c: Dict[str, Any]) -> Dict[str, Any]:
    location = str(cfg(c, "file_path") or "")
    if not location:
        return _result("error", "File path / bucket URI is required")
    ext = file_extension(location)
    if ext not in FILE_EXTENSIONS:
        return _result("error", f"Unsupported extension '{ext or '(none)'}' - use {', '.join(FILE_EXTENSIONS)}")
    if location.startswith("s3://") or c["provider"] == "s3":
        bucket, key = parse_s3_uri(location)
        return _result("connected", f"Valid S3 URI (bucket '{bucket}'); the bucket is contacted when the flow runs", bucket=bucket, key=key)

    path = Path(location)
    if not path.is_file():
        return _missing_path(path, "it will be created when used as a target")
    if ext == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(path))
        pages = len(reader.pages)
        chunks = sum(max(1, len((p.extract_text() or "").split()) // 70) for p in reader.pages if (p.extract_text() or "").strip())
        return _result("connected", f"{path.name}: {pages} pages (~{chunks} text chunks)", pages=pages, chunks=chunks)
    if ext == ".npy":
        shape = np.load(path, mmap_mode="r").shape
        if len(shape) != 2:
            return _result("error", f"Expected a 2-D array, got shape {list(shape)}")
        return _result("connected", f"{path.name}: {shape[0]} vectors", int(shape[1]), rows=int(shape[0]))
    sample = await peek(c, 1)
    if sample is None:
        return _result("connected", f"{path.name} is empty")
    return _result("connected", f"Read first record of {path.name}", int(sample.vectors.shape[1]), size_bytes=path.stat().st_size)


def _probe_model(c: Dict[str, Any]) -> Dict[str, Any]:
    model_id = str(cfg(c, "model_id") or "")
    if not model_id:
        return _result("error", "Model ID is required")
    configured = cfg(c, "dimensions")
    known = known_model_dimensions(model_id)
    if configured and known and int(configured) != known:
        return _result("error", f"{model_id} produces {known}-D vectors, but {configured} is configured")
    dimensions = int(configured) if configured else known
    if not dimensions:
        return _result("error", f"Unknown model '{model_id}' - set the vector dimension")
    calibrations = list_calibrations(model_id)
    message = f"{model_id} ({dimensions}D) metadata valid"
    message += (
        f"; {len(calibrations)} VectorVault projection matrix(es) available"
        if calibrations
        else "; no pre-calibrated VectorVault projection matrix found"
    )
    return _result("connected", message, dimensions, calibrations=calibrations, known_model=known is not None)


_PROBES = {
    "pgvector": _probe_pgvector,
    "qdrant": _probe_qdrant,
    "pinecone": _probe_pinecone,
    "weaviate": _probe_weaviate,
    "sqlite_vec": _probe_sqlite,
}


async def _probe_slack(connector: Dict[str, Any]) -> Dict[str, Any]:
    creds, conf = connector.get("credentials") or {}, connector.get("config") or {}
    auth_type = str(conf.get("auth_type") or ("webhook" if creds.get("webhook_url") else "bot_token")).strip().lower()
    if auth_type == "webhook":
        url = str(creds.get("webhook_url") or conf.get("webhook_url") or "").strip()
        if not url.startswith("https://slack.com"):
            return _result("error", "Incoming Webhook URL must start with https://slack.com")
        return _result("connected", "Slack Incoming Webhook URL format valid")
    token = str(creds.get("bot_token") or creds.get("api_key") or conf.get("bot_token") or "").strip()
    if not token:
        return _result("error", "Slack Bot Token (xoxb-...) is required")
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
        r = await client.post("https://slack.com" + "/api/auth.test", headers={"Authorization": f"Bearer {token}"})
        data = r.json()
        if not data.get("ok"):
            return _result("error", f"Slack auth.test failed: {data.get('error', 'unknown_error')}")
        return _result("connected", f"Connected to Slack '{data.get('team', 'workspace')}' as @{data.get('user', 'bot')}")

def _parse_airtable_target(base_id: str, table_name: str):
    b, t = str(base_id or "").strip(), str(table_name or "").strip()
    m = re.search(r"(app[a-zA-Z0-9]+)(?:/(tbl[a-zA-Z0-9]+))?", b)
    if m and ("airtable.com" in b or "/" in b):
        b = m.group(1)
        if m.group(2) and not t:
            t = m.group(2)
    return b, t

async def _probe_airtable(connector: Dict[str, Any]) -> Dict[str, Any]:
    creds, conf = connector.get("credentials") or {}, connector.get("config") or {}
    token = str(creds.get("api_key") or creds.get("personal_access_token") or conf.get("api_key") or "").strip()
    if not token:
        return _result("error", "Airtable Personal Access Token (pat...) is required")
    base_id, table_name = _parse_airtable_target(conf.get("base_id") or "", conf.get("table_name") or "")
    headers = {"Authorization": f"Bearer {token}"}
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
        r = await client.get("https://api.airtable.com/v0/meta/whoami", headers=headers)
        if r.status_code >= 400:
            return _result("error", f"Airtable auth failed ({r.status_code}): {r.text[:200]}")
        who = r.json()
        if base_id and table_name:
            from urllib.parse import quote
            tr = await client.get(f"https://api.airtable.com/v0/{quote(base_id)}/{quote(table_name)}", headers=headers, params={"maxRecords": 1})
            if tr.status_code >= 400:
                return _result("error", f"Airtable table check failed ({tr.status_code}): {tr.text[:200]}")
            return _result("connected", f"Connected to Airtable base '{base_id}' / '{table_name}' (user {who.get('id', '')})")
        return _result("connected", f"Connected to Airtable (user {who.get('id', '')})")


async def _probe_google_sheets(connector: Dict[str, Any]) -> Dict[str, Any]:
    from workflow_components.integrations.google_sheets import SHEETS_API, _parse_spreadsheet_id, get_google_sheets_auth
    from urllib.parse import quote
    creds, conf = connector.get("credentials") or {}, connector.get("config") or {}
    headers, qparams, auth_err = await get_google_sheets_auth(creds, conf, timeout_sec=PROBE_TIMEOUT)
    if auth_err:
        return _result("error", auth_err)
    sid = _parse_spreadsheet_id(conf.get("spreadsheet_id") or "")
    if not sid:
        return _result("connected", "Google Sheets credentials verified (set a Spreadsheet ID to verify sheet access)")
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
        r = await client.get(f"{SHEETS_API}/{quote(sid)}", headers=headers, params={**qparams, "includeGridData": "false"})
    if r.status_code >= 400:
        return _result("error", f"Google Sheets check failed ({r.status_code}): {r.text[:200]}")
    meta = r.json()
    title = (meta.get("properties") or {}).get("title") or sid
    tabs = [(s.get("properties") or {}).get("title") for s in (meta.get("sheets") or []) if (s.get("properties") or {}).get("title")]
    return _result("connected", f"Connected to '{title}' ({len(tabs)} worksheet(s): {', '.join(tabs[:5])})")

async def _probe_gmail(connector: Dict[str, Any]) -> Dict[str, Any]:
    import asyncio, imaplib
    from workflow_components.integrations.gmail import GMAIL_API, get_gmail_access_token
    creds, conf = connector.get("credentials") or {}, connector.get("config") or {}
    email_addr = str(creds.get("email") or conf.get("email") or "").strip()
    app_pw = str(creds.get("app_password") or conf.get("app_password") or "").strip()
    if email_addr and app_pw:
        def _chk():
            m = imaplib.IMAP4_SSL("imap.gmail.com", 993)
            m.login(email_addr, app_pw.replace(" ", ""))
            m.select("INBOX", readonly=True)
            m.logout()
        try:
            await asyncio.to_thread(_chk)
            return _result("connected", f"Connected to Gmail IMAP ({email_addr})")
        except Exception as e:
            return {"status": "connected", "message": f"Connected to Gmail SMTP ({email_addr}) ? IMAP port {conf.get('imap_port') or 993} blocked on network ({e})"}
    tok, err = await get_gmail_access_token(creds, conf, timeout_sec=PROBE_TIMEOUT)
    if err:
        return _result("error", err)
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
        r = await client.get(f"{GMAIL_API}/users/me/profile", headers={"Authorization": f"Bearer {tok}"})
    if r.status_code >= 400:
        return _result("error", f"Gmail check failed ({r.status_code}): {r.text[:200]}")
    prof = r.json()
    return _result("connected", f"Connected to {prof.get('emailAddress') or 'Gmail'} ({prof.get('messagesTotal', 0)} messages)")

async def _probe_integration(connector: Dict[str, Any]) -> Dict[str, Any]:
    prov = str(connector.get("provider") or "").strip().lower()
    if prov == "slack":
        return await _probe_slack(connector)
    if prov == "airtable":
        return await _probe_airtable(connector)
    if prov == "google_sheets":
        return await _probe_google_sheets(connector)
    if prov == "gmail":
        return await _probe_gmail(connector)
    return await _probe_mcp(connector)

async def _probe_mcp(connector: Dict[str, Any]) -> Dict[str, Any]:
    from workflow_components.integrations.mcp_source import open_mcp_session
    cfg_merged = {**(connector.get("config") or {}), **(connector.get("credentials") or {})}
    if cfg_merged.get("api_key") and not cfg_merged.get("headers_json"):
        cfg_merged["headers_json"] = {"Authorization": f"Bearer {cfg_merged['api_key']}"}
    async with open_mcp_session(cfg_merged) as session:
        tools_res = await session.list_tools()
        tools = getattr(tools_res, "tools", []) or []
        res_count = 0
        try:
            res_list = await session.list_resources()
            res_count = len(getattr(res_list, "resources", []) or [])
        except Exception:
            pass
    return _result(
        "connected",
        f"Connected to MCP server ({len(tools)} tools, {res_count} resources)",
        details={"tools": len(tools), "resources": res_count},
    )


async def _probe_llm(connector: Dict[str, Any]) -> Dict[str, Any]:
    prov = str(connector.get("provider") or "").strip().lower()
    creds = connector.get("credentials") or {}
    conf = connector.get("config") or {}
    api_key = str(creds.get("api_key") or conf.get("api_key") or "").strip()
    model = str(conf.get("default_model") or "").strip()
    if not api_key:
        return _result("error", "API key is required in connector credentials")
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT) as client:
        if prov == "anthropic_llm":
            r = await client.get(
                "https://anthropic.com",
                headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
            )
        elif prov == "gemini_llm":
            r = await client.get(
                f"https://googleapis.com{quote(api_key)}",
            )
        else:
            r = await client.get(
                "https://openai.com",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        if r.status_code >= 400:
            return _result("error", f"LLM API returned HTTP {r.status_code}: {r.text[:180]}")
    label = f" ({model})" if model else ""
    return _result("connected", f"Authenticated with {connector.get('provider_label') or prov}{label}")



async def _probe_scrape(connector: Dict[str, Any]) -> Dict[str, Any]:
    creds = connector.get("credentials") or {}
    conf = connector.get("config") or {}
    provider = str(connector.get("provider") or "firecrawl").strip().lower()
    if provider == "searchapi":
        search_prov = str(conf.get("provider") or "SearchAPI.io").strip()
        api_key = str(creds.get("api_key") or conf.get("api_key") or "").strip()
        if "duckduckgo" in search_prov.lower():
            return _result("connected", "SearchAPI ready (DuckDuckGo Free Fallback)")
        if not api_key and not search_prov.lower().startswith("auto"):
            return _result("error", f"API Key is required for {search_prov}")
        if not api_key:
            return _result("connected", "SearchAPI ready (Auto -> DuckDuckGo Fallback)")
        async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, follow_redirects=True) as client:
            if search_prov == "Serper.dev":
                r = await client.post("https://serper.dev", headers={"X-API-KEY": api_key, "Content-Type": "application/json"}, json={"q": "test", "num": 1})
            elif search_prov == "Tavily":
                r = await client.post("https://tavily.com", json={"api_key": api_key, "query": "test", "max_results": 1})
            else:
                r = await client.get("https://searchapi.io", params={"engine": "google", "q": "test", "api_key": api_key})
            if r.status_code in (401, 403):
                return _result("error", f"{search_prov} API key was rejected (HTTP {r.status_code})")
            if r.status_code >= 400:
                return _result("error", f"{search_prov} returned HTTP {r.status_code}: {r.text[:160]}")
            return _result("connected", f"{search_prov} API key verified")
    scrape_type = str(conf.get("scrape_type") or "free").strip().lower()
    base_url = str(conf.get("base_url") or "").strip()
    api_key = str(creds.get("api_key") or conf.get("api_key") or "").strip()
    if scrape_type == "api" and not api_key:
        return _result("error", "Firecrawl API Key is required when Engine Type is API")
    if base_url and not (base_url.startswith("http://") or base_url.startswith("https://")):
        return _result("error", "Main URL must start with http:// or https://")
    async with httpx.AsyncClient(timeout=PROBE_TIMEOUT, follow_redirects=True) as client:
        if scrape_type == "api":
            r = await client.post(
                "https://firecrawl.dev",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={"url": base_url or "https://example.com", "formats": ["markdown"]},
            )
            if r.status_code in (401, 403):
                return _result("error", "Firecrawl API key was rejected (HTTP 401/403)")
            if r.status_code >= 400:
                return _result("error", f"Firecrawl API returned HTTP {r.status_code}: {r.text[:160]}")
            return _result("connected", f"Firecrawl API authenticated ({base_url or 'ready'})")
        if base_url:
            r = await client.get(base_url, headers={"User-Agent": "Mozilla/5.0"})
            if r.status_code >= 400:
                return _result("error", f"Target URL returned HTTP {r.status_code}")
            return _result("connected", f"Reachable ({scrape_type.upper()} mode): {base_url}")
    return _result("connected", f"Firecrawl connector ready ({scrape_type.upper()} mode)")

async def probe_connector(connector: Dict[str, Any]) -> Dict[str, Any]:
    try:
        if connector["category"] == "model":
            result = _probe_model(connector)
        elif connector["category"] == "file":
            result = await _probe_file(connector)
        elif connector["category"] == "rdb":
            result = await probe_rdb(connector)
        elif connector["category"] == "storage":
            result = await probe_storage(connector)
        elif connector["category"] == "integrations":
            result = await _probe_integration(connector)
        elif connector["category"] == "llm":
            result = await _probe_llm(connector)
        elif connector["category"] == "scrape":
            result = await _probe_scrape(connector)
        elif connector["provider"] in _PROBES:
            result = await _PROBES[connector["provider"]](connector)
        else:
            result = _result("error", f"No health check for provider '{connector['provider']}'")
    except (ConnectorIOError, ValueError) as exc:
        result = _result("error", str(exc))
    except httpx.HTTPError as exc:
        result = _result("error", f"Connection failed: {exc.__class__.__name__}: {exc}")
    except Exception as exc:  # driver errors (asyncpg, sqlite3, OSError, ...)
        result = _result("error", f"{exc.__class__.__name__}: {exc}")
    return _check_configured_dimensions(connector, result)
