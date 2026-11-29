"""
Create the LoadAI database (if missing) and apply every sql/*.sql file in order.

Usage (from the backend folder, venv active):
    python scripts/init_db.py
"""
import asyncio
import sys
from pathlib import Path

import asyncpg

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from config import DATABASE_CONFIG  # noqa: E402


async def ensure_database() -> None:
    cfg = DATABASE_CONFIG
    admin = await asyncpg.connect(
        host=cfg["host"], port=cfg["port"], user=cfg["user"],
        password=cfg["password"], database="postgres",
    )
    try:
        exists = await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", cfg["database"])
        if exists:
            print(f"Database '{cfg['database']}' already exists")
        else:
            # identifier cannot be a bind parameter; quote it safely
            ident = '"' + cfg["database"].replace('"', '""') + '"'
            await admin.execute(f"CREATE DATABASE {ident}")
            print(f"Database '{cfg['database']}' created")
    finally:
        await admin.close()


async def apply_sql_files() -> None:
    cfg = DATABASE_CONFIG
    conn = await asyncpg.connect(
        host=cfg["host"], port=cfg["port"], user=cfg["user"],
        password=cfg["password"], database=cfg["database"],
    )
    try:
        for path in sorted((BACKEND_DIR / "sql").glob("*.sql")):
            await conn.execute(path.read_text(encoding="utf-8-sig"))
            print(f"Applied {path.name}")
    finally:
        await conn.close()


async def main() -> None:
    await ensure_database()
    await apply_sql_files()
    print("Done.")


if __name__ == "__main__":
    asyncio.run(main())
