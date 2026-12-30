"""Can a new installation build its database from the files in the repository?"""
import os
import subprocess
import sys
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio

from support.database import SQL_DIR, create_database, drop_database
from support.markers import known_bug

BACKEND = Path(__file__).resolve().parents[1]


async def _connect(cfg):
    return await asyncpg.connect(
        host=cfg["host"], port=cfg["port"], user=cfg["user"], password=cfg["password"], database=cfg["database"]
    )


@pytest_asyncio.fixture
async def empty_db(database):
    cfg = {**database, "database": "loadai_scratch_test"}
    await create_database(cfg)
    try:
        yield cfg
    finally:
        await drop_database(cfg)


@known_bug("002_seed_state_templates.sql casts 'English' to jsonb")
async def test_sql_files_apply_in_order_to_an_empty_database(empty_db):
    failures = []
    conn = await _connect(empty_db)
    try:
        for path in sorted(SQL_DIR.glob("*.sql")):
            try:
                await conn.execute(path.read_text(encoding="utf-8-sig"))
            except asyncpg.PostgresError as exc:
                failures.append(f"{path.name}: {exc}")
    finally:
        await conn.close()
    assert not failures, failures


@known_bug("scripts/init_db.py alters the connectors table without creating it")
async def test_readme_init_script_works_on_an_empty_database(empty_db):
    env = {**os.environ, "DB_NAME": empty_db["database"]}
    result = subprocess.run(
        [sys.executable, str(BACKEND / "scripts" / "init_db.py")],
        env=env, cwd=BACKEND, capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr[-500:]


@pytest.mark.parametrize("table, column, data_type", [
    pytest.param(*row, marks=known_bug("column used by the code is not created by backend/sql"), id=f"{row[0]}.{row[1]}")
    for row in [
        ("organization_members", "id", "uuid"),
        ("users", "hashed_password", "text"),
        ("connectors", "encrypted_secrets", "bytea"),
        ("embedding_models", "api_key", "text"),
        ("flw_scheduled_tasks", "schedule_config", "jsonb"),
        ("flw_event_triggers", "org_id", "uuid"),
    ]
])
async def test_sql_files_create_every_column_the_code_uses(empty_db, table, column, data_type):
    conn = await _connect(empty_db)
    try:
        for path in sorted(SQL_DIR.glob("*.sql")):
            if not path.name.startswith("002"):
                await conn.execute(path.read_text(encoding="utf-8-sig"))
        actual = await conn.fetchval(
            "SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2", table, column
        )
    finally:
        await conn.close()
    assert actual == data_type
