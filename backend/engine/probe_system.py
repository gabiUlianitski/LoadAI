"""
Health checks for relational-database and local-file-storage connectors.

Blocking drivers (pymssql, oracledb, pymysql, sqlite3) run in a worker thread.
Drivers other than asyncpg are optional imports so a missing one gives a clear message.
"""
import asyncio
import glob
import os
import sqlite3
from pathlib import Path
from typing import Any, Callable, Dict

from .io import ConnectorIOError, cfg, require, secret

TIMEOUT = 8
MAX_LISTED_FILES = 10
DEFAULT_PORTS = {"postgresql": 5432, "mssql": 1433, "oracle": 1521, "mysql": 3306, "mariadb": 3306}
DRIVER_PACKAGES = {"mssql": "pymssql", "oracle": "oracledb", "mysql": "pymysql", "mariadb": "pymysql"}


def _result(status: str, message: str, **details: Any) -> Dict[str, Any]:
    return {"status": status, "message": message, "dimensions": None, "details": details}


def _driver(provider: str, module: str):
    try:
        return __import__(module)
    except ImportError as exc:
        raise ConnectorIOError(f"The '{DRIVER_PACKAGES[provider]}' package is not installed (pip install {DRIVER_PACKAGES[provider]})") from exc


def _endpoint(c: Dict[str, Any]) -> Dict[str, Any]:
    provider = c["provider"]
    return {
        "host": str(require(c, "host", "Host")),
        "port": int(cfg(c, "port", DEFAULT_PORTS[provider])),
        "database": cfg(c, "database"),
        "user": cfg(c, "username"),
        "password": secret(c, "password"),
    }


async def _probe_postgresql(c: Dict[str, Any]) -> Dict[str, Any]:
    from . import pgconn

    conn = await pgconn.connect(c, timeout=TIMEOUT)
    try:
        version = await conn.fetchval("SELECT version()")
        schema = cfg(c, "schema")
        if schema:
            exists = await conn.fetchval("SELECT 1 FROM information_schema.schemata WHERE schema_name = $1", schema)
            if not exists:
                return _result("error", f"Connected, but schema '{schema}' does not exist")
        return _result("connected", str(version).split(",")[0], server_version=version)
    finally:
        await pgconn.close_connection(conn)


def _probe_mssql_blocking(c: Dict[str, Any]) -> Dict[str, Any]:
    pymssql = _driver("mssql", "pymssql")
    e = _endpoint(c)
    conn = pymssql.connect(
        server=e["host"], port=str(e["port"]), user=e["user"], password=e["password"],
        database=e["database"] or "", login_timeout=TIMEOUT, timeout=TIMEOUT,
    )
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT @@VERSION")
        version = str(cursor.fetchone()[0]).splitlines()[0]
        return _result("connected", version, server_version=version)
    finally:
        conn.close()


def _probe_oracle_blocking(c: Dict[str, Any]) -> Dict[str, Any]:
    oracledb = _driver("oracle", "oracledb")
    e = _endpoint(c)
    service = e["database"]
    if not service:
        raise ConnectorIOError("Service name is required for Oracle")
    conn = oracledb.connect(
        user=e["user"], password=e["password"], host=e["host"], port=e["port"],
        service_name=service, tcp_connect_timeout=TIMEOUT,
    )
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT 1 FROM dual")
        cursor.fetchone()
        return _result("connected", f"Oracle Database {conn.version}", server_version=conn.version)
    finally:
        conn.close()


def _probe_mysql_blocking(c: Dict[str, Any]) -> Dict[str, Any]:
    pymysql = _driver(c["provider"], "pymysql")
    e = _endpoint(c)
    conn = pymysql.connect(
        host=e["host"], port=e["port"], user=e["user"], password=e["password"] or "",
        database=e["database"], connect_timeout=TIMEOUT, read_timeout=TIMEOUT,
    )
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT VERSION()")
            version = cursor.fetchone()[0]
        return _result("connected", f"{c['provider'].capitalize()} {version}", server_version=version)
    finally:
        conn.close()


def _probe_sqlite_blocking(c: Dict[str, Any]) -> Dict[str, Any]:
    path = Path(str(require(c, "file_path", "Database file path")))
    if not path.is_file():
        return _result("error", f"SQLite database not found: {path}")
    conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True, timeout=TIMEOUT)
    try:
        tables = conn.execute("SELECT count(*) FROM sqlite_master WHERE type = 'table'").fetchone()[0]
        return _result("connected", f"SQLite {sqlite3.sqlite_version}, {tables} tables", tables=tables)
    finally:
        conn.close()


_BLOCKING: Dict[str, Callable[[Dict[str, Any]], Dict[str, Any]]] = {
    "mssql": _probe_mssql_blocking,
    "oracle": _probe_oracle_blocking,
    "mysql": _probe_mysql_blocking,
    "mariadb": _probe_mysql_blocking,
    "sqlite": _probe_sqlite_blocking,
}


async def probe_rdb(c: Dict[str, Any]) -> Dict[str, Any]:
    provider = c["provider"]
    if provider == "postgresql":
        return await _probe_postgresql(c)
    probe = _BLOCKING.get(provider)
    if probe is None:
        raise ConnectorIOError(f"No health check for provider '{provider}'")
    return await asyncio.wait_for(asyncio.to_thread(probe, c), timeout=TIMEOUT * 3)


def _format_size(size: int) -> str:
    value = float(size)
    for unit in ("B", "KB", "MB", "GB"):
        if value < 1024 or unit == "GB":
            return f"{value:.0f} {unit}" if unit == "B" else f"{value:.1f} {unit}"
        value /= 1024
    return f"{size} B"


def match_files(directory: str, pattern: str) -> list:
    """Files in `directory` matching a file name or mask (supports *, ?, [..] and ** for sub-folders)."""
    return sorted(
        Path(p) for p in glob.glob(os.path.join(glob.escape(directory), pattern), recursive=True) if os.path.isfile(p)
    )


async def probe_storage(c: Dict[str, Any]) -> Dict[str, Any]:
    directory = str(require(c, "directory", "Folder path"))
    pattern = str(cfg(c, "file_pattern", "*"))
    folder = Path(directory)
    if not folder.exists():
        return _result("error", f"Folder does not exist: {folder}")
    if not folder.is_dir():
        return _result("error", f"Not a folder: {folder}")
    if not os.access(folder, os.R_OK):
        return _result("error", f"No read permission on {folder}")
    files = await asyncio.to_thread(match_files, directory, pattern)
    if not files:
        return _result("connected", f"Folder reachable; no files match '{pattern}' yet", matches=0)
    total = sum(f.stat().st_size for f in files)
    names = [str(f.relative_to(folder)) for f in files[:MAX_LISTED_FILES]]
    more = f" (+{len(files) - MAX_LISTED_FILES} more)" if len(files) > MAX_LISTED_FILES else ""
    return _result(
        "connected",
        f"{len(files)} file(s) match '{pattern}', {_format_size(total)}: {', '.join(names)}{more}",
        matches=len(files),
        total_bytes=total,
        files=names,
    )


async def _discover_postgresql(c: Dict[str, Any]) -> Dict[str, Any]:
    from . import pgconn
    conn = await pgconn.connect(c, timeout=TIMEOUT)
    try:
        dbs = [r[0] for r in await conn.fetch("SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY datname")]
        schemas = [
            r[0] for r in await conn.fetch(
                "SELECT schema_name FROM information_schema.schemata "
                "WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema' ORDER BY schema_name"
            )
        ]
        return {"databases": dbs, "schemas": schemas}
    finally:
        await pgconn.close_connection(conn)


def _discover_rdb_blocking(c: Dict[str, Any]) -> Dict[str, Any]:
    prov = c["provider"]
    e = _endpoint(c)
    if prov in ("mysql", "mariadb"):
        pymysql = _driver(prov, "pymysql")
        conn = pymysql.connect(host=e["host"], port=e["port"], user=e["user"], password=e["password"] or "", connect_timeout=TIMEOUT)
        try:
            with conn.cursor() as cur:
                cur.execute("SHOW DATABASES")
                dbs = [r[0] for r in cur.fetchall() if r[0] not in ("information_schema", "performance_schema", "mysql", "sys")]
            return {"databases": dbs, "schemas": []}
        finally:
            conn.close()
    if prov == "mssql":
        pymssql = _driver("mssql", "pymssql")
        conn = pymssql.connect(server=e["host"], port=str(e["port"]), user=e["user"], password=e["password"], database=e["database"] or "master", login_timeout=TIMEOUT, timeout=TIMEOUT)
        try:
            cur = conn.cursor()
            cur.execute("SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name")
            dbs = [r[0] for r in cur.fetchall()]
            schemas = []
            if e["database"]:
                cur.execute("SELECT name FROM sys.schemas WHERE schema_id < 16384 AND name NOT IN ('guest', 'INFORMATION_SCHEMA', 'sys') ORDER BY name")
                schemas = [r[0] for r in cur.fetchall()]
            return {"databases": dbs, "schemas": schemas}
        finally:
            conn.close()
    if prov == "oracle":
        oracledb = _driver("oracle", "oracledb")
        conn = oracledb.connect(user=e["user"], password=e["password"], host=e["host"], port=e["port"], service_name=e["database"], tcp_connect_timeout=TIMEOUT)
        try:
            cur = conn.cursor()
            cur.execute("SELECT username FROM all_users WHERE oracle_maintained = 'N' ORDER BY username")
            schemas = [r[0] for r in cur.fetchall()]
            return {"databases": [e["database"]] if e["database"] else [], "schemas": schemas}
        finally:
            conn.close()
    raise ConnectorIOError(f"Discovery not supported for '{prov}'")


async def discover_rdb(c: Dict[str, Any]) -> Dict[str, Any]:
    if c["provider"] == "postgresql":
        return await _discover_postgresql(c)
    return await asyncio.wait_for(asyncio.to_thread(_discover_rdb_blocking, c), timeout=TIMEOUT * 3)
