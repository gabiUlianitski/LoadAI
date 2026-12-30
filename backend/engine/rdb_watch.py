"""Reads the rows added to a table since the last check, through the project's own database connector."""
from __future__ import annotations

import asyncio
import datetime as dt
from typing import Any, Dict, List, Optional, Tuple

from .io import ConnectorIOError
from .rdb_multi import _open_blocking_conn, normalize_provider, quote_rdb_ident

WATCHABLE = ("postgresql", "pgvector", "mssql", "oracle", "mysql", "mariadb", "sqlite")


def _cursor_value(raw: str, provider: str) -> Any:
    """The saved position is text; compare it as a number or date when it is one."""
    for kind in (int, float):
        try:
            value = kind(raw)
        except ValueError:
            continue
        if str(value) == raw:
            return value
    if provider != "sqlite":  # SQLite stores dates as text
        try:
            return dt.datetime.fromisoformat(raw)
        except ValueError:
            pass
    return raw


def build_query(provider: str, table: str, cursor_col: str, last: Optional[str], where: str, limit: int) -> Tuple[str, tuple]:
    tbl, col = quote_rdb_ident(table, provider), quote_rdb_ident(cursor_col, provider)
    clauses, params = [], ()
    if last:
        mark = {"sqlite": "?", "oracle": ":1"}.get(provider, "%s")
        clauses.append(f"{col} > {mark}")
        params = (_cursor_value(last, provider),)
    if where:
        # With parameters, these drivers read a plain % (as in LIKE 'a%') as a placeholder.
        clauses.append("(" + (where.replace("%", "%%") if params and provider in ("mssql", "mysql", "mariadb") else where) + ")")
    top = f"TOP {limit} " if provider == "mssql" else ""
    sql = f"SELECT {top}* FROM {tbl}" + (" WHERE " + " AND ".join(clauses) if clauses else "") + f" ORDER BY {col} ASC"
    if provider == "oracle":
        sql += f" FETCH FIRST {limit} ROWS ONLY"
    elif provider != "mssql":
        sql += f" LIMIT {limit}"
    return sql, params


def _read_blocking(connector: Dict[str, Any], provider: str, sql: str, params: tuple) -> List[Dict[str, Any]]:
    conn = _open_blocking_conn(connector)
    try:
        cur = conn.cursor()
        try:
            cur.execute(sql, params) if params else cur.execute(sql)
            cols = [str(d[0]) for d in cur.description or []]
            return [dict(zip(cols, row)) for row in cur.fetchall()]
        finally:
            cur.close()
    finally:
        conn.close()


async def _read_postgres(connector: Dict[str, Any], table: str, cursor_col: str, last: Optional[str], where: str, limit: int) -> List[Dict[str, Any]]:
    import asyncpg
    from .pgconn import close_connection, connect

    tbl, col = quote_rdb_ident(table, "postgresql"), quote_rdb_ident(cursor_col, "postgresql")
    conn = await connect(connector)
    try:
        col_type = await conn.fetchval(
            "SELECT format_type(atttypid, atttypmod) FROM pg_attribute WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped",
            tbl, cursor_col,
        )
        if col_type is None:
            raise ConnectorIOError(f"Table '{table}' or its column '{cursor_col}' was not found")

        async def read(position: Optional[str]) -> List[Any]:
            clauses = ([f"{col} > CAST($1::text AS {col_type})"] if position else []) + ([f"({where})"] if where else [])
            sql = f"SELECT * FROM {tbl}" + (" WHERE " + " AND ".join(clauses) if clauses else "") + f" ORDER BY {col} ASC LIMIT {limit}"
            async with conn.transaction(readonly=True):
                return await conn.fetch(sql, *([position] if position else []))

        try:
            rows = await read(last)
        except asyncpg.DataError:
            if not last:
                raise
            rows = await read(None)  # the position was saved for another source, e.g. a folder
        return [dict(r) for r in rows]
    finally:
        await close_connection(conn)


async def read_new_rows(connector: Dict[str, Any], table: str, cursor_col: str, last: Optional[str], where: str = "", limit: int = 50) -> List[Dict[str, Any]]:
    """Rows after position `last`, oldest first. `where` is the owner's SQL, run with the connector's own rights."""
    from .supabase_rest import uses_https

    provider = normalize_provider(connector)
    if provider not in WATCHABLE or uses_https(connector):
        raise ConnectorIOError("Database Table triggers need a SQL database connector with a direct connection")
    if provider in ("postgresql", "pgvector"):
        return await _read_postgres(connector, table, cursor_col, last, where, limit)
    sql, params = build_query(provider, table, cursor_col, last, where, limit)
    return await asyncio.to_thread(_read_blocking, connector, provider, sql, params)
