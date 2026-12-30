"""Multi-dialect Relational DB engine for LoadAI (PostgreSQL, MSSQL, Oracle, MySQL, MariaDB, SQLite)."""
from __future__ import annotations

import asyncio, json, re, sqlite3
import datetime as _dt
import time as _time
from decimal import Decimal as _Dec
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from .io import ConnectorIOError, cfg, require, secret

DEFAULT_PORTS = {"postgresql": 5432, "mssql": 1433, "oracle": 1521, "mysql": 3306, "mariadb": 3306}
DRIVER_PACKAGES = {"mssql": "pymssql", "oracle": "oracledb", "mysql": "pymysql", "mariadb": "pymysql"}
_IDENT_PART = re.compile(r"^[A-Za-z_][A-Za-z0-9_$#]*$")

def normalize_provider(connector: Dict[str, Any]) -> str:
    p = str(connector.get("provider") or "postgresql").strip().lower()
    if p in ("postgres", "pg"): return "postgresql"
    if p in ("sqlserver", "sql_server", "azure_sql"): return "mssql"
    if p in ("oracledb", "oci"): return "oracle"
    return p

def quote_rdb_ident(name: str, provider: str) -> str:
    prov = normalize_provider({"provider": provider})
    parts = [p.strip() for p in str(name).split(".") if p.strip()]
    if not parts or not all(_IDENT_PART.match(p) for p in parts):
        raise ConnectorIOError(f"Invalid SQL identifier: {name!r}")
    if prov == "mssql": return ".".join(f"[{p}]" for p in parts)
    if prov in ("mysql", "mariadb"): return ".".join(f"`{p}`" for p in parts)
    return ".".join(f'"{p}"' for p in parts)

def _driver(provider: str, module: str):
    try: return __import__(module)
    except ImportError as exc:
        pkg = DRIVER_PACKAGES.get(provider, module)
        raise ConnectorIOError(f"Package '{pkg}' is not installed (pip install {pkg})") from exc

def _endpoint(c: Dict[str, Any]) -> Dict[str, Any]:
    prov = normalize_provider(c)
    return {"host": str(require(c, "host", "Host")), "port": int(cfg(c, "port", DEFAULT_PORTS.get(prov, 0))),
            "database": cfg(c, "database"), "user": cfg(c, "username"), "password": secret(c, "password")}

def _open_blocking_conn(c: Dict[str, Any], timeout: float = 15.0, query_timeout: Optional[float] = None):
    prov = normalize_provider(c)
    if prov == "mssql":
        e = _endpoint(c)
        return _driver("mssql", "pymssql").connect(server=e["host"], port=str(e["port"]), user=e["user"], password=e["password"], database=e["database"] or "", login_timeout=int(timeout), timeout=int(query_timeout or timeout))
    if prov == "oracle":
        e = _endpoint(c)
        if not e["database"]: raise ConnectorIOError("Service name is required for Oracle")
        return _driver("oracle", "oracledb").connect(user=e["user"], password=e["password"], host=e["host"], port=e["port"], service_name=e["database"], tcp_connect_timeout=timeout)
    if prov in ("mysql", "mariadb"):
        e = _endpoint(c)
        return _driver(prov, "pymysql").connect(host=e["host"], port=e["port"], user=e["user"], password=e["password"] or "", database=e["database"], connect_timeout=int(timeout), read_timeout=int(query_timeout or timeout * 4), charset="utf8mb4", autocommit=False)
    if prov == "sqlite":
        raw = str(cfg(c, "file_path") or cfg(c, "connection_uri") or require(c, "file_path", "SQLite database file path")).strip()
        db_path = re.sub(r"^sqlite:/{2,3}", "", raw)
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        return sqlite3.connect(db_path, timeout=timeout, check_same_thread=False)
    raise ConnectorIOError(f"Unsupported relational provider '{prov}'")

def _serialize_cell(val: Any) -> Any:
    if val is None: return None
    if hasattr(val, "read") and callable(val.read):
        try: val = val.read()
        except Exception: return None
    if isinstance(val, (bytes, bytearray, memoryview)): return None
    if isinstance(val, _Dec): return float(val)
    if isinstance(val, (_dt.datetime, _dt.date, _dt.time)): return val.isoformat()
    return val

def _build_select_sql(connector: Dict[str, Any], base_q: str, sql_filter: str = "", max_rec: Optional[int] = None) -> str:
    prov = normalize_provider(connector)
    q = base_q.strip().rstrip(";")
    if not q: raise ConnectorIOError("Specify a Table Name or SELECT query")
    is_sel = q.lower().startswith("select")
    flt = sql_filter.strip()
    tbl_ident = (q if q.startswith('"') else quote_rdb_ident(q.upper() if prov == "oracle" else q, prov)) if not is_sel else ""
    if flt:
        eff = (f"SELECT * FROM ({q}) WHERE {flt}" if prov == "oracle" else f"SELECT * FROM ({q}) _sub WHERE {flt}") if is_sel else f"SELECT * FROM {tbl_ident} WHERE {flt}"
    else:
        eff = q if is_sel else f"SELECT * FROM {tbl_ident}"
    if not max_rec or max_rec <= 0: return eff
    lim, low = int(max_rec), eff.lower()
    if prov == "mssql": return eff if (re.search(r"\btop\s+\d+", low) or "offset " in low) else f"SELECT TOP {lim} * FROM ({eff}) _lim"
    if prov == "oracle": return eff if ("fetch first" in low or "rownum" in low) else f"SELECT * FROM ({eff}) FETCH FIRST {lim} ROWS ONLY"
    return eff if "limit " in low else f"{eff} LIMIT {lim}"

def _read_blocking(connector: Dict[str, Any], base_q: str, sql_filter: str = "", max_rec: Optional[int] = None, keep_cols: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    eff_q = _build_select_sql(connector, base_q, sql_filter, max_rec)
    conn = _open_blocking_conn(connector)
    try:
        cur = conn.cursor()
        try:
            cur.execute(eff_q)
            cols = [str(d[0]) for d in (cur.description or [])]
            rows = cur.fetchmany(max_rec) if max_rec else cur.fetchall()
        finally: cur.close()
        keep = {c.lower() for c in keep_cols} if keep_cols else None
        return [{cn: _serialize_cell(v) for cn, v in zip(cols, r) if (not keep or cn.lower() in keep) and not isinstance(v, (bytes, bytearray, memoryview))} for r in rows]
    finally: conn.close()

async def read_rdb_records(connector: Dict[str, Any], base_q: str, sql_filter: str = "", max_rec: Optional[int] = None, keep_cols: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    if normalize_provider(connector) == "postgresql":
        from .pgconn import close_connection, connect as pg_connect
        conn = await pg_connect(connector)
        try: rows = await conn.fetch(_build_select_sql(connector, base_q, sql_filter, max_rec))
        finally: await close_connection(conn)
        keep = {c.lower() for c in keep_cols} if keep_cols else None
        return [{k: _serialize_cell(v) for k, v in dict(r).items() if (not keep or k.lower() in keep) and not isinstance(v, (bytes, bytearray, memoryview))} for r in rows]
    return await asyncio.to_thread(_read_blocking, connector, base_q, sql_filter, max_rec, keep_cols)

def _discover_blocking(connector: Dict[str, Any]) -> Dict[str, Any]:
    prov = normalize_provider(connector)
    conn = _open_blocking_conn(connector, timeout=10.0)
    try:
        cur = conn.cursor()
        tables_map: Dict[str, Dict[str, Any]] = {}
        dbs, schemas = [], []
        if prov in ("mysql", "mariadb"):
            db_name = cfg(connector, "database")
            cur.execute("SHOW DATABASES")
            dbs = [r[0] for r in cur.fetchall() if r[0] not in ("information_schema", "performance_schema", "mysql", "sys")]
            if db_name:
                cur.execute("SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = %s ORDER BY TABLE_NAME, ORDINAL_POSITION", (db_name,))
                for tname, cname, dtype, ctype, is_null, col_def, ckey in cur.fetchall():
                    t = tables_map.setdefault(str(tname), {"schema": db_name, "table": str(tname), "name": str(tname), "kind": "table", "columns": [], "primary_key": []})
                    is_pk = str(ckey or "").upper() == "PRI"
                    t["columns"].append({"name": str(cname), "type": str(ctype or dtype or "text"), "nullable": str(is_null or "YES").upper() != "NO", "default": col_def, "primary_key": is_pk})
                    if is_pk: t["primary_key"].append(str(cname))
        elif prov == "mssql":
            cur.execute("SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name")
            dbs = [r[0] for r in cur.fetchall()]
            cur.execute("SELECT name FROM sys.schemas WHERE schema_id < 16384 AND name NOT IN ('guest', 'INFORMATION_SCHEMA', 'sys') ORDER BY name")
            schemas = [r[0] for r in cur.fetchall()]
            cur.execute("SELECT s.name, t.name, c.name, ty.name, c.max_length, c.precision, c.scale, c.is_nullable, OBJECT_DEFINITION(c.default_object_id), CASE WHEN ic.column_id IS NOT NULL THEN 1 ELSE 0 END FROM sys.tables t JOIN sys.schemas s ON t.schema_id = s.schema_id JOIN sys.columns c ON t.object_id = c.object_id JOIN sys.types ty ON c.user_type_id = ty.user_type_id LEFT JOIN sys.indexes ix ON t.object_id = ix.object_id AND ix.is_primary_key = 1 LEFT JOIN sys.index_columns ic ON ix.object_id = ic.object_id AND ix.index_id = ic.index_id AND c.column_id = ic.column_id WHERE t.is_ms_shipped = 0 ORDER BY s.name, t.name, c.column_id")
            for sname, tname, cname, tyname, max_len, prec, scale, is_null, col_def, is_pk in cur.fetchall():
                fn = str(tname) if str(sname).lower() == "dbo" else f"{sname}.{tname}"
                t = tables_map.setdefault(fn, {"schema": str(sname), "table": str(tname), "name": fn, "kind": "table", "columns": [], "primary_key": []})
                dt = f"{tyname}({'MAX' if max_len == -1 else max_len // 2})" if str(tyname).lower() in ("nvarchar", "nchar") and max_len else f"{tyname}({prec},{scale})" if str(tyname).lower() in ("decimal", "numeric") else str(tyname)
                t["columns"].append({"name": str(cname), "type": dt, "nullable": bool(is_null), "default": col_def, "primary_key": bool(is_pk)})
                if is_pk: t["primary_key"].append(str(cname))
        elif prov == "oracle":
            e = _endpoint(connector)
            dbs = [e["database"]] if e["database"] else []
            cur.execute("SELECT username FROM all_users WHERE oracle_maintained = 'N' ORDER BY username")
            schemas = [r[0] for r in cur.fetchall()]
            pk_cols = set()
            try:
                cur.execute("SELECT cols.table_name, cols.column_name FROM user_constraints cons JOIN user_cons_columns cols ON cons.constraint_name = cols.constraint_name WHERE cons.constraint_type = 'P'")
                pk_cols = {(str(pt), str(pc)) for pt, pc in cur.fetchall()}
            except Exception: pass
            cur.execute("SELECT table_name, column_name, data_type, data_length, data_precision, data_scale, nullable, data_default FROM user_tab_columns ORDER BY table_name, column_id")
            for tname, cname, dtype, dlen, dprec, dscale, nullable, ddef in cur.fetchall():
                ts, cs = str(tname), str(cname)
                t = tables_map.setdefault(ts, {"schema": str(e["user"] or "").upper(), "table": ts, "name": ts, "kind": "table", "columns": [], "primary_key": []})
                disp = f"{dtype}({dlen})" if str(dtype).startswith("VARCHAR") and dlen else f"NUMBER({dprec},{dscale or 0})" if str(dtype) == "NUMBER" and dprec is not None else str(dtype)
                is_pk = (ts, cs) in pk_cols
                t["columns"].append({"name": cs, "type": disp, "nullable": str(nullable or "Y").upper() != "N", "default": _serialize_cell(ddef), "primary_key": is_pk})
                if is_pk: t["primary_key"].append(cs)
        elif prov == "sqlite":
            cur.execute("SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name")
            for tname, ttype in cur.fetchall():
                ts = str(tname)
                t = tables_map.setdefault(ts, {"schema": "main", "table": ts, "name": ts, "kind": str(ttype), "columns": [], "primary_key": []})
                ic = conn.cursor()
                ic.execute(f"PRAGMA table_info({quote_rdb_ident(ts, 'sqlite')})")
                for _, cname, ctype, notnull, dflt, pk in ic.fetchall():
                    t["columns"].append({"name": str(cname), "type": str(ctype or "TEXT"), "nullable": not bool(notnull), "default": dflt, "primary_key": bool(pk)})
                    if pk: t["primary_key"].append(str(cname))
                ic.close()
        cur.close()
        return {"databases": dbs, "schemas": schemas, "tables": sorted(tables_map.values(), key=lambda x: x["name"].lower())}
    finally: conn.close()

async def discover_rdb_tables(connector: Dict[str, Any]) -> Dict[str, Any]:
    if normalize_provider(connector) == "postgresql":
        from . import pgconn
        from .probe_system import discover_rdb
        return {**(await pgconn.discover_schema(connector)), **(await discover_rdb(connector))}
    return await asyncio.to_thread(_discover_blocking, connector)

def build_dialect_ddl(provider: str, table_name: str, columns: List[Dict[str, Any]], in_schema_map: Optional[Dict[str, Any]] = None) -> str:
    from .dialect_adapters import get_dialect_adapter
    from .schema_types import FieldSchema
    prov = normalize_provider({"provider": provider})
    adapter, in_map, col_defs = get_dialect_adapter(prov), (in_schema_map or {}), []
    for sc in columns:
        cn = str(sc.get("name") or "").strip()
        if not cn: continue
        exp_t = str(sc.get("type") or "").strip().upper()
        is_pk, is_null = bool(sc.get("primary_key")), (sc.get("nullable") is not False and not bool(sc.get("primary_key")))
        from .schema_types import LoadAIType
        canonical_names = {m.value for m in LoadAIType if m != LoadAIType.UNKNOWN}
        if exp_t in canonical_names:
            base_d = in_map[cn.lower()].to_dict() if cn.lower() in in_map else {}
            fs = FieldSchema.from_dict({**base_d, "name": cn, "type": exp_t, "primary_key": is_pk, "nullable": is_null})
            native_t = adapter.map_canonical_to_native(fs)
        elif exp_t and exp_t != "AUTO":
            native_t = exp_t
        else:
            native_t = adapter.map_canonical_to_native(FieldSchema.from_dict({**in_map[cn.lower()].to_dict(), "name": cn, "primary_key": is_pk, "nullable": is_null}) if cn.lower() in in_map else FieldSchema(name=cn, type="STRING", nullable=is_null, primary_key=is_pk))
        col_defs.append(f"{quote_rdb_ident(cn.upper() if prov == 'oracle' else cn, prov)} {native_t}" + (" PRIMARY KEY" if is_pk else ("" if is_null else " NOT NULL")))
    if not col_defs: raise ConnectorIOError("No valid column definitions provided")
    tbl_q = quote_rdb_ident(table_name.upper() if prov == "oracle" else table_name, prov)
    if prov == "mssql": return f"IF OBJECT_ID(N'{table_name.replace(chr(39), chr(39)*2)}', N'U') IS NULL CREATE TABLE {tbl_q} ({', '.join(col_defs)})"
    if prov == "oracle": return f"CREATE TABLE {tbl_q} ({', '.join(col_defs)})"
    return f"CREATE TABLE IF NOT EXISTS {tbl_q} ({', '.join(col_defs)})"

def _exec_ddl_blocking(connector: Dict[str, Any], ddl: str) -> None:
    prov, conn = normalize_provider(connector), _open_blocking_conn(connector)
    try:
        cur = conn.cursor()
        try: cur.execute(ddl); conn.commit()
        except Exception as exc:
            if prov == "oracle" and "ORA-00955" in str(exc): conn.rollback(); return
            raise
        finally: cur.close()
    finally: conn.close()

async def create_rdb_table(connector: Dict[str, Any], table_name: str, columns: List[Dict[str, Any]], in_schema_map: Optional[Dict[str, Any]] = None) -> str:
    prov = normalize_provider(connector)
    ddl = build_dialect_ddl(prov, table_name, columns, in_schema_map)
    if prov == "postgresql":
        from .pgconn import close_connection, connect as pg_connect
        conn = await pg_connect(connector)
        try: await conn.execute(ddl)
        finally: await close_connection(conn)
    else: await asyncio.to_thread(_exec_ddl_blocking, connector, ddl)
    return ddl

def _adapt_val(v: Any) -> Any:
    if v is None: return None
    if isinstance(v, (dict, list)): return json.dumps(v, default=str)
    if isinstance(v, (_dt.datetime, _dt.date, _dt.time)): return v.isoformat()
    if isinstance(v, _Dec): return float(v)
    return v

def _build_write_sql(prov: str, tbl: str, cols: List[str], mode: str, ukey: str) -> str:
    eff_tbl = tbl.upper() if prov == "oracle" else tbl
    eff_cols = [c.upper() if prov == "oracle" else c for c in cols]
    eff_key = ukey.upper() if prov == "oracle" else ukey
    tbl_q, cols_q, key_q = quote_rdb_ident(eff_tbl, prov), ", ".join(quote_rdb_ident(c, prov) for c in eff_cols), quote_rdb_ident(eff_key, prov)
    upd, is_up = [c for c in eff_cols if c != eff_key], (mode == "upsert" and eff_key in eff_cols)
    if prov in ("mysql", "mariadb"):
        ph = ", ".join(["%s"] * len(eff_cols))
        if is_up and upd: return f"INSERT INTO {tbl_q} ({cols_q}) VALUES ({ph}) ON DUPLICATE KEY UPDATE {', '.join(f'{quote_rdb_ident(c, prov)} = VALUES({quote_rdb_ident(c, prov)})' for c in upd)}"
        return f"INSERT {'IGNORE ' if is_up else ''}INTO {tbl_q} ({cols_q}) VALUES ({ph})"
    if prov == "sqlite":
        ph = ", ".join(["?"] * len(eff_cols))
        if is_up and upd: return f"INSERT INTO {tbl_q} ({cols_q}) VALUES ({ph}) ON CONFLICT ({key_q}) DO UPDATE SET {', '.join(f'{quote_rdb_ident(c, prov)} = excluded.{quote_rdb_ident(c, prov)}' for c in upd)}"
        return f"INSERT INTO {tbl_q} ({cols_q}) VALUES ({ph})" + (f" ON CONFLICT ({key_q}) DO NOTHING" if is_up else "")
    if prov == "mssql":
        if not is_up: return f"INSERT INTO {tbl_q} ({cols_q}) VALUES ({', '.join(['%s'] * len(eff_cols))})"
        src = ", ".join(f"%s AS {quote_rdb_ident(c, prov)}" for c in eff_cols)
        ins = ", ".join(f"src.{quote_rdb_ident(c, prov)}" for c in eff_cols)
        mu = f"WHEN MATCHED THEN UPDATE SET {', '.join(f'tgt.{quote_rdb_ident(c, prov)} = src.{quote_rdb_ident(c, prov)}' for c in upd)} " if upd else ""
        return f"MERGE INTO {tbl_q} AS tgt USING (SELECT {src}) AS src ON tgt.{key_q} = src.{key_q} {mu}WHEN NOT MATCHED THEN INSERT ({cols_q}) VALUES ({ins});"
    if prov == "oracle":
        if not is_up: return f"INSERT INTO {tbl_q} ({cols_q}) VALUES ({', '.join([f':{i+1}' for i in range(len(eff_cols))])})"
        src = ", ".join(f":{i+1} AS {quote_rdb_ident(c, prov)}" for i, c in enumerate(eff_cols))
        ins = ", ".join(f"src.{quote_rdb_ident(c, prov)}" for c in eff_cols)
        mu = f"WHEN MATCHED THEN UPDATE SET {', '.join(f'tgt.{quote_rdb_ident(c, prov)} = src.{quote_rdb_ident(c, prov)}' for c in upd)} " if upd else ""
        return f"MERGE INTO {tbl_q} tgt USING (SELECT {src} FROM dual) src ON (tgt.{key_q} = src.{key_q}) {mu}WHEN NOT MATCHED THEN INSERT ({cols_q}) VALUES ({ins})"
    raise ConnectorIOError(f"Unsupported blocking write provider: {prov}")

WRITE_QUERY_TIMEOUT = 1800.0

def _clear_table_blocking(conn: Any, prov: str, tbl: str) -> None:
    """Empty the table inside the open transaction. TRUNCATE commits immediately on Oracle and MySQL, so it is used only on SQL Server."""
    tbl_q = quote_rdb_ident(tbl.upper() if prov == "oracle" else tbl, prov)
    cur = conn.cursor()
    try: cur.execute(f"TRUNCATE TABLE {tbl_q}" if prov == "mssql" else f"DELETE FROM {tbl_q}")
    finally: cur.close()

def _write_chunk_blocking(conn: Any, sql: str, chunk: List[Dict[str, Any]], rkeys: List[str]) -> None:
    params = [tuple(_adapt_val(r.get(rk)) for rk in rkeys) for r in chunk]
    cur = conn.cursor()
    try: cur.executemany(sql, params)
    finally: cur.close()

async def _is_run_killed(exec_log_id: Any) -> bool:
    if not exec_log_id: return False
    from core.database import get_connection
    c = await get_connection()
    try: return str(await c.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", int(exec_log_id)) or "").lower() == "killed"
    finally: await c.close()

async def write_non_pg_records(connector: Dict[str, Any], table_name: str, rows: List[Dict[str, Any]], cols: List[str], raw_keys: List[str], write_mode: str, upsert_key: str, batches: List[List[Dict[str, Any]]], auto_create: bool, schema_cols: List[Dict[str, Any]], in_schema_map: Dict[str, Any], progress_cb: Any = None, exec_log_id: Any = None) -> None:
    prov = normalize_provider(connector)
    if auto_create: await create_rdb_table(connector, table_name, schema_cols, in_schema_map)
    # One transaction for the whole load: after any failure the table is exactly as it was before the run.
    sql = _build_write_sql(prov, table_name, cols, write_mode, upsert_key)
    conn = await asyncio.to_thread(_open_blocking_conn, connector, 15.0, WRITE_QUERY_TIMEOUT)
    try:
        try:
            if write_mode == "replace": await asyncio.to_thread(_clear_table_blocking, conn, prov, table_name)
            written = 0
            for b_idx, chunk in enumerate(batches, 1):
                if await _is_run_killed(exec_log_id): raise RuntimeError("Execution stopped (Killed) by user")
                bt0 = _time.perf_counter()
                await asyncio.to_thread(_write_chunk_blocking, conn, sql, chunk, raw_keys)
                written += len(chunk)
                msg = f"Writing to '{table_name}' ({prov}): {written:,} / {len(rows):,} rows (batch {b_idx}/{len(batches)}, {(_time.perf_counter() - bt0) * 1000:.0f} ms)"
                print(f"[rdb-target] {msg}", flush=True)
                if callable(progress_cb): await progress_cb(msg, recs_out=written, extra_meta={"batches_done": b_idx, "total_batches": len(batches)})
            await asyncio.to_thread(conn.commit)
        except Exception:
            await asyncio.to_thread(conn.rollback)
            raise
    finally: await asyncio.to_thread(conn.close)
