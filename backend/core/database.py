"""
Database connection pool (asyncpg).

Routes follow the pattern:

    conn = await get_connection()
    try:
        ...
    finally:
        await conn.close()

`get_connection()` returns a thin wrapper around a pooled connection whose
`close()` *releases the connection back to the pool* (it does not close the
underlying socket), so that pattern is safe and does not leak connections.
"""
from typing import Optional

import asyncpg

from core.config import DATABASE_CONFIG

_pool: Optional[asyncpg.Pool] = None


async def init_pool() -> asyncpg.Pool:
    """Create the global pool (idempotent)."""
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            host=DATABASE_CONFIG["host"],
            port=DATABASE_CONFIG["port"],
            database=DATABASE_CONFIG["database"],
            user=DATABASE_CONFIG["user"],
            password=DATABASE_CONFIG["password"],
            min_size=2,
            max_size=20,
            command_timeout=60,
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool:
        await _pool.close()
        _pool = None


async def get_pool() -> asyncpg.Pool:
    if _pool is None:
        await init_pool()
    return _pool  # type: ignore[return-value]


class PooledConnection:
    """Proxy for a pooled connection: `close()` == release to the pool."""

    def __init__(self, pool: asyncpg.Pool, conn: asyncpg.Connection):
        self._pool = pool
        self._conn = conn
        self._released = False

    def __getattr__(self, name):
        return getattr(self._conn, name)

    async def close(self) -> None:
        if not self._released:
            self._released = True
            await self._pool.release(self._conn)

    async def __aenter__(self) -> "PooledConnection":
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        await self.close()


async def get_connection() -> PooledConnection:
    pool = await get_pool()
    conn = await pool.acquire()
    return PooledConnection(pool, conn)


async def release_connection(conn: PooledConnection) -> None:
    await conn.close()


async def execute_query(query: str, *args):
    async with await get_connection() as conn:
        return await conn.fetch(query, *args)


async def execute_one(query: str, *args):
    async with await get_connection() as conn:
        return await conn.fetchrow(query, *args)
