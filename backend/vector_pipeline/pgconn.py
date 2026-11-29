"""
PostgreSQL / pgvector connection helpers (Supabase, Neon, AWS RDS, local, ...).

* `parse_pg_uri` splits a connection URI on the LAST '@', so passwords that contain
  unencoded '@', '#', '/', '?' or ':' still work.
* `connect` always passes explicit keyword arguments (host, port, user, password,
  database) to asyncpg - the URI is never handed to the driver as a DSN, so special
  characters in a password can never produce "invalid DSN" errors.
* Cloud hosts default to SSL, and prepared-statement caching is off so Supabase /
  Neon poolers (PgBouncer in transaction mode) work.
"""
import asyncio
import re
import socket
import ssl as ssl_module
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, unquote

from .io import ConnectorIOError, cfg, secret

URI_SCHEMES = ("postgresql", "postgres")
CLOUD_HOSTINGS = ("supabase", "neon", "aws_rds")
SSL_MODES = ("disable", "allow", "prefer", "require", "verify-ca", "verify-full")
DEFAULT_PORT = 5432
DEFAULT_DATABASE = "postgres"
MAX_DISCOVERED_ROWS = 20000

_HOST_OK = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$")
_SCHEME_PREFIX = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*://|^://")
_STRUCTURED = re.compile(r"://|@|/|\?|#")


class PgUriError(ValueError):
    """The connection URI / host text could not be understood."""


def _split_host_port(text: str) -> Tuple[str, Optional[int]]:
    text = text.strip()
    if text.startswith("["):  # IPv6 literal: [::1]:5432
        end = text.find("]")
        if end < 0:
            raise PgUriError("Invalid host: missing ']' in IPv6 address")
        host, tail = text[1:end], text[end + 1:]
        port_text = tail[1:] if tail.startswith(":") else ""
        if tail and not tail.startswith(":"):
            raise PgUriError("Invalid host: unexpected text after the IPv6 address")
    elif text.count(":") > 1:
        raise PgUriError("Invalid host: IPv6 addresses must be written in [brackets]")
    else:
        host, _, port_text = text.partition(":")
    host = host.strip()
    if not host:
        raise PgUriError("Host is missing")
    port: Optional[int] = None
    if port_text.strip():
        if not port_text.strip().isdigit() or not 0 < int(port_text) < 65536:
            raise PgUriError(f"Port must be a number between 1 and 65535 (got '{port_text.strip()}')")
        port = int(port_text)
    return host, port


def parse_pg_uri(uri: str) -> Dict[str, Any]:
    """
    Parse postgresql://user:password@host:5432/dbname?sslmode=require (scheme optional).

    Returns {host, port, database, user, password, sslmode}; missing parts are None.
    """
    text = (uri or "").strip()
    if not text:
        raise PgUriError("Connection URI is empty")
    if "://" in text:
        scheme, rest = text.split("://", 1)
        if scheme and scheme.lower() not in URI_SCHEMES:  # a bare "://" prefix is tolerated
            raise PgUriError(f"Unsupported scheme '{scheme}://' - use postgresql://")
    else:
        rest = text

    # Everything before the LAST '@' is user info, so '@' / '#' / '/' in a password are fine.
    at = rest.rfind("@")
    userinfo = rest[:at] if at >= 0 else ""
    location = rest[at + 1:].split("#", 1)[0]
    location, _, query = location.partition("?")
    hostport, _, path = location.partition("/")
    host, port = _split_host_port(hostport)

    user: Optional[str] = None
    password: Optional[str] = None
    if userinfo:
        user_text, has_password, password_text = userinfo.partition(":")
        user = unquote(user_text) or None
        password = unquote(password_text) if has_password else None

    sslmode = (parse_qs(query).get("sslmode") or [None])[0]
    return {
        "host": host,
        "port": port,
        "database": unquote(path.strip("/")) or None,
        "user": user,
        "password": password,
        "sslmode": sslmode,
    }


def clean_host(raw: str) -> str:
    """Host typed by a user: drop 'postgresql://' / '://' prefixes (and anything after a pasted URI's host)."""
    text = (raw or "").strip()
    if _STRUCTURED.search(text) or text.count(":") == 1:
        try:
            return parse_pg_uri(text)["host"]
        except PgUriError:
            pass
    return _SCHEME_PREFIX.sub("", text).strip().rstrip("/")


def _first(*values: Any) -> Any:
    for value in values:
        if value not in (None, ""):
            return value
    return None


def pg_params(connector: Dict[str, Any]) -> Dict[str, Any]:
    """Resolve host/port/user/password/database/ssl from explicit fields, a pasted host, or a stored URI."""
    host_field = cfg(connector, "host")
    host_layer: Dict[str, Any] = {}
    if host_field:
        text = str(host_field)
        try:
            host_layer = parse_pg_uri(text) if (_STRUCTURED.search(text) or text.count(":") == 1) else {"host": text.strip()}
        except PgUriError as exc:
            raise ConnectorIOError(f"Host '{text}' is not valid: {exc}") from exc

    uri_layer: Dict[str, Any] = {}
    uri = cfg(connector, "connection_uri")
    if uri:
        try:
            uri_layer = parse_pg_uri(str(uri))
        except PgUriError as exc:
            raise ConnectorIOError(f"Connection URI is not valid: {exc}") from exc

    port = _first(cfg(connector, "port"), host_layer.get("port"), uri_layer.get("port"), DEFAULT_PORT)
    try:
        port = int(port)
    except (TypeError, ValueError) as exc:
        raise ConnectorIOError(f"Port must be a number (got '{port}')") from exc

    host = _first(host_layer.get("host"), uri_layer.get("host"))
    if not host:
        raise ConnectorIOError("Host is required (fill in Host, or paste a connection URI)")
    host = clean_host(str(host))
    if not (_HOST_OK.match(host) or ":" in host):  # ":" => IPv6 literal
        raise ConnectorIOError(f"Host '{host}' is malformed - use a plain host name such as db.example.com")

    hosting = cfg(connector, "hosting", "custom")
    ssl_mode = _first(
        cfg(connector, "ssl_mode"),
        host_layer.get("sslmode"),
        uri_layer.get("sslmode"),
        "require" if hosting in CLOUD_HOSTINGS else "prefer",
    )
    if ssl_mode not in SSL_MODES:
        raise ConnectorIOError(f"ssl_mode must be one of {', '.join(SSL_MODES)}")

    return {
        "host": host,
        "port": port,
        "user": _first(cfg(connector, "username"), host_layer.get("user"), uri_layer.get("user")),
        "password": _first(secret(connector, "password"), host_layer.get("password"), uri_layer.get("password")),
        "database": _first(cfg(connector, "database"), host_layer.get("database"), uri_layer.get("database"), DEFAULT_DATABASE),
        "ssl": ssl_mode,
        "hosting": hosting,
    }


def describe_pg_error(exc: BaseException, params: Dict[str, Any]) -> str:
    """Actionable one-line message for a failed connection (never includes the password)."""
    import asyncpg

    host, port, user, database = params["host"], params["port"], params["user"], params["database"]
    supabase = params.get("hosting") == "supabase" or host.endswith((".supabase.com", ".supabase.co"))
    text = str(exc).strip() or exc.__class__.__name__
    lowered = text.lower()

    if isinstance(exc, socket.gaierror):
        hint = (
            " Supabase direct hosts (db.<ref>.supabase.co) are IPv6-only - use the Session Pooler URI (aws-0-<region>.pooler.supabase.com)."
            if supabase
            else " Check the spelling of the host."
        )
        return f"Could not resolve host '{host}'.{hint}"
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return f"Timed out connecting to {host}:{port}. Check the host / port and that your IP is allowed by the server's firewall."
    if isinstance(exc, asyncpg.InvalidPasswordError) or "password authentication failed" in lowered:
        hint = f" For Supabase poolers the user is 'postgres.<project-ref>'." if supabase else ""
        return f"Authentication failed for user '{user}'. Check the username and password.{hint}"
    if isinstance(exc, asyncpg.InvalidCatalogNameError):
        return f"Database '{database}' does not exist on {host}."
    if "tenant or user not found" in lowered:
        return f"Pooler rejected the login ('{text}'). Supabase pooler users are 'postgres.<project-ref>' and the region in the host must match your project."
    if isinstance(exc, ssl_module.SSLError):
        return f"SSL error talking to {host}:{port}: {text}"
    if isinstance(exc, OSError):
        return f"Could not reach {host}:{port}: {text}"
    return f"{exc.__class__.__name__}: {text}"


CLOSE_TIMEOUT = 5.0
COMMAND_TIMEOUT = 30.0
# Supabase Transaction Pooler (PgBouncer, transaction mode): no session-level prepared statements.
TRANSACTION_POOLER_PORT = 6543


async def connect(connector: Dict[str, Any], timeout: float = 10.0):
    """
    asyncpg connection built from keyword arguments only (no DSN string).

    Callers MUST release it with `close_connection` in a `finally` block.
    """
    import asyncpg

    params = pg_params(connector)
    # asyncpg's prepared-statement cache breaks behind a transaction-mode pooler (port 6543:
    # "prepared statement ... does not exist"). It is also useless for these one-shot health checks,
    # so it is disabled for every port; port 6543 is always covered.
    statement_cache_size = 0
    try:
        return await asyncpg.connect(
            host=params["host"],
            port=params["port"],
            user=params["user"],
            password=params["password"],
            database=params["database"],
            ssl=params["ssl"],
            timeout=timeout,
            command_timeout=COMMAND_TIMEOUT,  # a stalled query must not hold a pooler session forever
            statement_cache_size=statement_cache_size,
        )
    except Exception as exc:
        raise ConnectorIOError(describe_pg_error(exc, params)) from exc


async def close_connection(conn: Any) -> None:
    """
    Always release the server-side session (poolers cap concurrent sessions, so a leak shows up as
    "max clients reached"). Falls back to terminate() if a graceful close fails or hangs.
    """
    if conn is None:
        return
    try:
        await asyncio.wait_for(conn.close(), timeout=CLOSE_TIMEOUT)
    except BaseException as exc:
        conn.terminate()
        if isinstance(exc, (asyncio.CancelledError, KeyboardInterrupt)):
            raise


# Schemas that only contain platform internals (Supabase / Neon / Postgres).
_SYSTEM_SCHEMAS = (
    "pg_catalog", "information_schema", "auth", "storage", "realtime", "vault", "graphql", "graphql_public",
    "pgsodium", "pgsodium_masks", "supabase_functions", "supabase_migrations", "net", "pgbouncer",
    "extensions", "_realtime", "cron", "neon", "neon_auth",
)

_COLUMNS_SQL = """
    SELECT n.nspname AS schema_name, c.relname AS table_name, c.relkind::text AS kind,
           a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS column_type
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND n.nspname <> ALL($1::text[])
      AND n.nspname NOT LIKE 'pg\\_toast%' AND n.nspname NOT LIKE 'pg\\_temp%'
    ORDER BY n.nspname, c.relname, a.attnum
    LIMIT $2
"""

_PRIMARY_KEYS_SQL = """
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
    WHERE i.indisprimary AND n.nspname <> ALL($1::text[])
    ORDER BY n.nspname, c.relname, array_position(i.indkey::int2[], a.attnum)
"""

_VECTOR_TYPE = re.compile(r"^vector(?:\((\d+)\))?$")


async def discover_schema(connector: Dict[str, Any]) -> Dict[str, Any]:
    """Tables / columns the connector's user can see, with pgvector columns and their dimensions."""
    conn = await connect(connector, timeout=10.0)
    try:
        server_version = await conn.fetchval("SHOW server_version")
        installed = bool(await conn.fetchval("SELECT 1 FROM pg_extension WHERE extname = 'vector'"))
        available = installed or bool(await conn.fetchval("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'"))
        rows = await conn.fetch(_COLUMNS_SQL, list(_SYSTEM_SCHEMAS), MAX_DISCOVERED_ROWS)
        keys = await conn.fetch(_PRIMARY_KEYS_SQL, list(_SYSTEM_SCHEMAS))
    finally:
        await close_connection(conn)

    tables: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for row in rows:
        key = (row["schema_name"], row["table_name"])
        table = tables.setdefault(
            key,
            {
                "schema": row["schema_name"],
                "table": row["table_name"],
                # 'public' tables are referenced without a schema, matching the connector's `collection` field
                "name": row["table_name"] if row["schema_name"] == "public" else f"{row['schema_name']}.{row['table_name']}",
                "kind": "table" if row["kind"] in ("r", "p", "f") else "view",
                "columns": [],
                "vector_columns": [],
                "primary_key": [],
            },
        )
        match = _VECTOR_TYPE.match(row["column_type"])
        dimensions = int(match.group(1)) if match and match.group(1) else None
        table["columns"].append(
            {"name": row["column_name"], "type": row["column_type"], "is_vector": bool(match), "dimensions": dimensions}
        )
        if match:
            table["vector_columns"].append(row["column_name"])
    for row in keys:
        table = tables.get((row["schema_name"], row["table_name"]))
        if table is not None:
            table["primary_key"].append(row["column_name"])

    ordered: List[Dict[str, Any]] = sorted(tables.values(), key=lambda t: (not t["vector_columns"], t["name"]))
    return {
        "server_version": server_version,
        "pgvector_installed": installed,
        "pgvector_available": available,
        "tables": ordered,
        "truncated": len(rows) >= MAX_DISCOVERED_ROWS,
    }
