"""
Supabase over HTTPS (PostgREST, port 443) for pgvector connectors.

Plain PostgreSQL TCP (5432 / 6543) is blocked by many Wi-Fi / cellular / corporate firewalls; HTTPS on
443 is not. A connector with `hosting = "supabase"` and `connection_mode = "https"` therefore talks to
`<project_url>/rest/v1/...` instead of opening a PostgreSQL connection:

  probe     GET  /rest/v1/<table>?select=<vector_column>&limit=1   -> dimensions from the returned vector
  discover  GET  /rest/v1/                                           -> OpenAPI schema (needs the service_role key)
  read      GET  /rest/v1/<table>?select=<id>,<vector>&order=<id>.asc&limit=&offset=
  write     POST /rest/v1/<table>?on_conflict=<id>   (Prefer: resolution=merge-duplicates)

Credentials: `api_key` = service_role or anon key. Config: `project_url`, `collection`, `vector_column`, `id_column`.
"""
import logging
import os
import re
import ssl
from contextvars import ContextVar
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple
from urllib.parse import quote, urlparse

import httpx

try:  # Trust the OS certificate store (corporate SSL proxies, antivirus root certs) like Chrome / Edge.
    import truststore

    truststore.inject_into_ssl()
except Exception:  # not installed / unsupported Python: httpx keeps using its bundled CA list
    truststore = None

from .io import (
    _IDENT,
    ConnectorIOError,
    VectorBatch,
    VectorWriter,
    cfg,
    parse_vector,
    require,
    secret,
    to_matrix,
    vector_literal,
)

REST_TIMEOUT = 20.0
DATA_TIMEOUT = 60.0
MAX_PAGE = 1000  # PostgREST's default max-rows
WRITE_CHUNK = 500
MODES = ("https", "tcp")
_HOST_OK = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$")
_VECTOR_FORMAT = re.compile(r"(?:^|\.)vector(?:\((\d+)\))?$")
_DASHBOARD_PROJECT = re.compile(r"/project/([a-z0-9]{10,})", re.I)


def uses_https(connector: Dict[str, Any]) -> bool:
    """True for a Supabase pgvector connector configured for the HTTPS API."""
    if connector.get("provider") != "pgvector" or cfg(connector, "hosting") != "supabase":
        return False
    mode = cfg(connector, "connection_mode")
    if mode:
        return mode == "https"
    # connectors saved before the mode existed: HTTPS only when they carry a project URL and no TCP host
    return bool(cfg(connector, "project_url")) and not cfg(connector, "host") and not cfg(connector, "connection_uri")


def normalize_project_url(raw: str) -> str:
    """https://<ref>.supabase.co from whatever the user pasted (also accepts a dashboard URL or a trailing /rest/v1)."""
    text = (raw or "").strip()
    if not text:
        raise ConnectorIOError("Project URL is required (https://<project-ref>.supabase.co)")
    if "://" not in text:
        text = f"https://{text}"
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    if not host or not _HOST_OK.match(host):
        raise ConnectorIOError(f"Project URL '{raw}' is malformed - expected https://<project-ref>.supabase.co")
    if host in ("supabase.com", "app.supabase.com", "www.supabase.com"):
        match = _DASHBOARD_PROJECT.search(parsed.path)
        if not match:
            raise ConnectorIOError("That is the Supabase website, not your project. Use https://<project-ref>.supabase.co (Project Settings > API).")
        return f"https://{match.group(1).lower()}.supabase.co"
    local = host in ("localhost", "127.0.0.1")
    if parsed.scheme != "https" and not (local and parsed.scheme == "http"):
        raise ConnectorIOError("Project URL must start with https://")
    return f"{parsed.scheme}://{parsed.netloc}"


def project_base(connector: Dict[str, Any]) -> str:
    return normalize_project_url(str(require(connector, "project_url", "Project URL")))


def split_table(name: str) -> Tuple[Optional[str], str]:
    parts = str(name).split(".")
    if len(parts) > 2 or not all(_IDENT.match(p) for p in parts):
        raise ConnectorIOError(f"Invalid table name: {name!r}")
    return (parts[0], parts[1]) if len(parts) == 2 else (None, parts[0])


def check_column(name: str, label: str) -> str:
    if not _IDENT.match(str(name)):
        raise ConnectorIOError(f"Invalid {label}: {name!r}")
    return str(name)


def rest_headers(connector: Dict[str, Any], schema: Optional[str] = None, write: bool = False) -> Dict[str, str]:
    key = secret(connector, "api_key", "service_role_key")
    if not key:
        raise ConnectorIOError("A Service Role / Anon key is required for the Supabase HTTPS API")
    headers = {"apikey": key, "Accept": "application/json"}
    # Legacy JWT keys go in both headers. The newer `sb_secret_...` / `sb_publishable_...` keys are not
    # JWTs and must only be sent as `apikey`.
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"
    if schema:
        headers["Content-Profile" if write else "Accept-Profile"] = schema
    return headers


logger = logging.getLogger(__name__)

# Set when a request had to be retried without certificate verification (read by `probe`).
_tls_unverified: ContextVar[bool] = ContextVar("supabase_rest_tls_unverified", default=False)


def _client(timeout: float = REST_TIMEOUT, verify: bool = True) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout, follow_redirects=False, verify=verify)


def _is_cert_error(exc: BaseException) -> bool:
    """True when `exc` (or anything it wraps) is a TLS certificate verification failure."""
    seen = set()
    while exc is not None and id(exc) not in seen:
        seen.add(id(exc))
        if isinstance(exc, ssl.SSLCertVerificationError) or (
            isinstance(exc, ssl.SSLError) and "CERTIFICATE_VERIFY_FAILED" in str(exc)
        ):
            return True
        exc = exc.__cause__ or exc.__context__
    return False


def _strict_tls() -> bool:
    """Opt out of the unverified retry (e.g. production behind a known CA): LOADAI_STRICT_TLS=1."""
    return os.getenv("LOADAI_STRICT_TLS", "").strip().lower() in ("1", "true", "yes", "on")


async def _request(client: httpx.AsyncClient, method: str, url: str, **kwargs: Any) -> httpx.Response:
    try:
        try:
            return await client.request(method, url, **kwargs)
        except httpx.TransportError as exc:
            # Unknown root certificate (corporate proxy / antivirus that the OS store does not know):
            # retry once without verification so the user never has to deal with SSL settings.
            if not _is_cert_error(exc) or _strict_tls():
                raise
            host = urlparse(url).netloc
            logger.warning("TLS certificate for %s could not be verified; retrying without verification", host)
            _tls_unverified.set(True)
            async with _client(client.timeout.read or REST_TIMEOUT, verify=False) as insecure:
                return await insecure.request(method, url, **kwargs)
    except httpx.TimeoutException as exc:
        raise ConnectorIOError(f"Timed out contacting {urlparse(url).netloc} over HTTPS (port 443): {exc.__class__.__name__}") from exc
    except httpx.TransportError as exc:
        if _is_cert_error(exc):  # only reachable in strict mode
            raise ConnectorIOError(
                f"The TLS certificate of {urlparse(url).netloc} is not trusted by this server "
                "(a proxy or antivirus is re-signing HTTPS traffic). Install its root certificate in the OS store."
            ) from exc
        raise ConnectorIOError(f"Could not reach {urlparse(url).netloc} over HTTPS (port 443): {exc}") from exc


def raise_for_rest(response: httpx.Response, what: str, table: str = "") -> None:
    if response.status_code < 400:
        return
    code = message = hint = ""
    try:
        body = response.json()
        code, message, hint = (str(body.get(k) or "") for k in ("code", "message", "hint"))
        message = message or str(body.get("error_description") or body.get("error") or "")
    except Exception:
        message = response.text[:200]
    status = response.status_code
    detail = " ".join(part for part in (message, f"({hint})" if hint else "") if part)
    if status in (401, 403):
        raise ConnectorIOError(
            f"Supabase rejected the key (HTTP {status}): {detail or 'unauthorized'}. "
            "Use the project's service_role key, or an anon key with a SELECT policy on the table."
        )
    if code in ("PGRST205", "42P01") or (status == 404 and table):
        raise ConnectorIOError(f"Table '{table}' was not found in the exposed schema: {detail}")
    if code in ("42703", "PGRST204"):
        raise ConnectorIOError(f"Column not found: {detail}")
    if code == "PGRST106":
        raise ConnectorIOError(f"Schema is not exposed by the API (Settings > API > Exposed schemas): {detail}")
    raise ConnectorIOError(f"{what} failed: HTTP {status} {detail}".strip())


def _table_url(connector: Dict[str, Any]) -> Tuple[str, Optional[str], str]:
    schema, table = split_table(str(require(connector, "collection", "Table name")))
    return f"{project_base(connector)}/rest/v1/{quote(table, safe='')}", schema, table


async def _openapi(client: httpx.AsyncClient, connector: Dict[str, Any]) -> Dict[str, Any]:
    response = await _request(
        client,
        "GET",
        f"{project_base(connector)}/rest/v1/",
        headers={**rest_headers(connector), "Accept": "application/openapi+json"},
    )
    if response.status_code in (401, 403):
        raise ConnectorIOError(
            "Supabase does not allow listing tables with this key (the schema listing needs the service_role key). "
            "You can still type the table and column names."
        )
    raise_for_rest(response, "Reading the table list")
    return response.json()


def _definitions(spec: Dict[str, Any]) -> Dict[str, Any]:
    return spec.get("definitions") or (spec.get("components") or {}).get("schemas") or {}


async def _declared_dimensions(client: httpx.AsyncClient, connector: Dict[str, Any], table: str, column: str) -> Optional[int]:
    """vector(N) from the OpenAPI schema, for tables that have no rows yet. Best effort only."""
    try:
        properties = (_definitions(await _openapi(client, connector)).get(table) or {}).get("properties") or {}
        match = _VECTOR_FORMAT.search(str((properties.get(column) or {}).get("format") or ""))
        return int(match.group(1)) if match and match.group(1) else None
    except Exception:
        return None


async def probe(connector: Dict[str, Any]) -> Dict[str, Any]:
    """GET <project_url>/rest/v1/<table>?select=<vector_col>&limit=1 and measure the returned vector."""
    if not str((connector.get("config") or {}).get("collection") or "").strip():
        _tls_unverified.set(False)
        async with _client() as client:
            spec = await _openapi(client, connector)
        tables = sorted(_definitions(spec).keys())
        host = urlparse(project_base(connector)).netloc
        return {
            "status": "connected",
            "message": f"Connected over HTTPS to {host} ({len(tables)} exposed table(s))",
            "dimensions": None,
            "details": {
                "transport": "https",
                "host": host,
                "table": None,
                "tables": tables,
                "tls_verified": not _tls_unverified.get(),
            },
        }
    url, schema, table = _table_url(connector)
    column = check_column(cfg(connector, "vector_column", "embedding"), "vector column")
    host = urlparse(url).netloc
    _tls_unverified.set(False)
    async with _client() as client:
        response = await _request(
            client, "GET", url, params={"select": column, "limit": "1"}, headers=rest_headers(connector, schema)
        )
        raise_for_rest(response, "Supabase REST request", table)
        rows = response.json()
        dimensions: Optional[int] = None
        if isinstance(rows, list) and rows and rows[0].get(column) is not None:
            dimensions = len(parse_vector(rows[0][column]))
        empty = dimensions is None
        if empty:
            dimensions = await _declared_dimensions(client, connector, table, column)

    if dimensions:
        message = f"Connected over HTTPS to {host} - {table}.{column} ({dimensions} dimensions)"
    else:
        message = (
            f"Connected over HTTPS to {host}, but {table}.{column} returned no vector to measure "
            "(empty table, or Row Level Security hides the rows from this key)"
        )
    return {
        "status": "connected",
        "message": message,
        "dimensions": dimensions,
        "details": {
            "transport": "https",
            "host": host,
            "table": table,
            "empty_sample": empty,
            "tls_verified": not _tls_unverified.get(),  # False behind a proxy whose root cert the OS does not trust
        },
    }


async def discover(connector: Dict[str, Any]) -> Dict[str, Any]:
    """Table / column listing in the same shape as pgconn.discover_schema, read from PostgREST's OpenAPI schema."""
    async with _client() as client:
        spec = await _openapi(client, connector)
    tables: List[Dict[str, Any]] = []
    for name, definition in _definitions(spec).items():
        columns, vector_columns, primary_key = [], [], []
        for column, prop in (definition.get("properties") or {}).items():
            fmt = str(prop.get("format") or prop.get("type") or "")
            match = _VECTOR_FORMAT.search(fmt)
            dims = int(match.group(1)) if match and match.group(1) else None
            columns.append(
                {"name": column, "type": re.sub(r"^[A-Za-z_]+\.(?=vector)", "", fmt), "is_vector": bool(match), "dimensions": dims}
            )
            if match:
                vector_columns.append(column)
            if "Primary Key" in str(prop.get("description") or ""):
                primary_key.append(column)
        tables.append(
            {
                "schema": "public",
                "table": name,
                "name": name,
                "kind": "table",
                "columns": columns,
                "vector_columns": vector_columns,
                "primary_key": primary_key,
            }
        )
    tables.sort(key=lambda t: (not t["vector_columns"], t["name"]))
    return {
        "source": "rest",
        "server_version": str((spec.get("info") or {}).get("version") or "PostgREST"),
        "pgvector_installed": any(t["vector_columns"] for t in tables),
        "pgvector_available": True,
        "tables": tables,
        "truncated": False,
    }


async def read(connector: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    url, schema, _ = _table_url(connector)
    column = check_column(cfg(connector, "vector_column", "embedding"), "vector column")
    id_column = check_column(cfg(connector, "id_column", "id"), "id column")
    page = max(1, min(int(batch_size), MAX_PAGE))
    headers = rest_headers(connector, schema)
    offset = 0
    async with _client(DATA_TIMEOUT) as client:
        while True:
            response = await _request(
                client,
                "GET",
                url,
                params={"select": f"{id_column},{column}", "order": f"{id_column}.asc", "limit": str(page), "offset": str(offset)},
                headers=headers,
            )
            raise_for_rest(response, "Supabase REST read", str(cfg(connector, "collection")))
            rows = response.json()
            if not rows:
                break
            ids = [str(r[id_column]) for r in rows if r.get(column) is not None]
            vectors = [parse_vector(r[column]) for r in rows if r.get(column) is not None]
            if ids:
                yield VectorBatch(ids, to_matrix(vectors))
            if len(rows) < page:
                break
            offset += len(rows)


class SupabaseRestWriter(VectorWriter):
    """Upserts rows through PostgREST. Tables cannot be created over this API."""

    async def open(self, dimensions: int) -> None:
        import hashlib
        self._hashlib = hashlib
        self.url, self.schema, self.table = _table_url(self.c)
        self.column = check_column(cfg(self.c, "vector_column", "embedding"), "vector column")
        self.id_column = check_column(cfg(self.c, "id_column", "id"), "id column")
        self.client = _client(DATA_TIMEOUT)
        self._int_id = False
        self._has_text = False
        self._has_content = False
        self._has_metadata = False
        try:
            response = await _request(
                self.client,
                "GET",
                self.url,
                params={"select": f"{self.id_column},{self.column}", "limit": "0"},
                headers=rest_headers(self.c, self.schema),
            )
            try:
                raise_for_rest(response, "Supabase REST request", self.table)
            except ConnectorIOError as exc:
                raise ConnectorIOError(
                    f"{exc} Tables cannot be created over the HTTPS API - create it once in the Supabase SQL editor: "
                    f"CREATE TABLE {self.table} ({self.id_column} text PRIMARY KEY, {self.column} vector({int(dimensions)}), text text, metadata jsonb);"
                ) from exc
            try:
                spec = await _openapi(self.client, self.c)
                props = (_definitions(spec).get(self.table) or {}).get("properties") or {}
                id_fmt = str((props.get(self.id_column) or {}).get("format") or (props.get(self.id_column) or {}).get("type") or "").lower()
                self._int_id = any(k in id_fmt for k in ("int", "serial", "numeric", "bigint", "smallint"))
                self._props = set(props.keys())
                self._text_col = str(cfg(self.c, "text_column", "") or "").strip()
                self._metadata_col = str(cfg(self.c, "metadata_column", "") or "").strip()
                self._has_text = (self._text_col in self._props) if self._text_col else ("text" in self._props)
                self._has_content = (not self._text_col) and ("content" in self._props)
                self._has_metadata = (self._metadata_col in self._props) if self._metadata_col else ("metadata" in self._props)
                if str(cfg(self.c, "write_mode", "append") or "append").strip().lower() == "overwrite":
                    del_resp = await _request(
                        self.client,
                        "DELETE",
                        self.url,
                        params={self.id_column: "not.is.null"},
                        headers=rest_headers(self.c, self.schema, write=True),
                    )
                    raise_for_rest(del_resp, "Supabase REST overwrite clear", self.table)
            except Exception:
                pass
        except BaseException:
            await self.close()
            raise

    def _coerce_id(self, raw_id: Any) -> Any:
        if not self._int_id:
            return str(raw_id)
        try:
            return int(raw_id)
        except (TypeError, ValueError):
            digest = self._hashlib.sha256(str(raw_id).encode("utf-8")).digest()
            return int.from_bytes(digest[:4], "big") & 0x7FFFFFFF

    async def write(self, batch: VectorBatch) -> None:
        headers = {
            **rest_headers(self.c, self.schema, write=True),
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }
        payloads = batch.payloads or [{} for _ in batch.ids]
        for start in range(0, len(batch.ids), WRITE_CHUNK):
            rows = []
            for i, v, pl in zip(
                batch.ids[start:start + WRITE_CHUNK],
                batch.vectors[start:start + WRITE_CHUNK],
                payloads[start:start + WRITE_CHUNK],
            ):
                p_dict = pl if isinstance(pl, dict) else {}
                row: Dict[str, Any] = {self.id_column: self._coerce_id(i), self.column: vector_literal(v)}
                allowed = getattr(self, "_props", None) or set()
                if p_dict.get("_mapped_explicit"):
                    for mk, mv in p_dict.items():
                        if not mk.startswith("_") and mk not in (self.id_column, self.column):
                            if not allowed or mk in allowed:
                                row[mk] = mv
                    rows.append(row)
                    continue
                text_body = str(p_dict.get("text") or p_dict.get("content") or "")
                target_text = getattr(self, "_text_col", "") or "text"
                target_meta = getattr(self, "_metadata_col", "") or "metadata"
                if self._has_text:
                    row[target_text] = text_body
                if self._has_content:
                    row["content"] = text_body
                if self._has_metadata:
                    row[target_meta] = {**p_dict, "chunk_id": str(i)}
                rows.append(row)
            deduped = list({r[self.id_column]: r for r in rows}.values())
            response = await _request(self.client, "POST", self.url, params={"on_conflict": self.id_column}, json=deduped, headers=headers)
            raise_for_rest(response, "Supabase REST write", self.table)

    async def close(self) -> None:
        client = getattr(self, "client", None)
        if client is not None:
            self.client = None
            await client.aclose()
