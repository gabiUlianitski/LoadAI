"""Create and drop the disposable PostgreSQL database used by the test suite.

Safety rules:
* the database name must end with ``_test``;
* an existing database is only dropped if this module created it (checked via a
  COMMENT marker), so a real database can never be removed by accident.
"""
from __future__ import annotations

from pathlib import Path

import asyncpg

SQL_DIR = Path(__file__).resolve().parents[2] / "sql"
MARKER = "loadai-automated-tests: disposable"

# Objects the application code relies on that no file in backend/sql creates.
# Each entry should disappear once a real migration covers it.
MISSING_FROM_REPO_SQL = (
    "ALTER TABLE flw_scheduled_tasks ADD COLUMN IF NOT EXISTS schedule_config JSONB DEFAULT '{}'::jsonb",
    """ALTER TABLE embedding_models
        ADD COLUMN IF NOT EXISTS api_key TEXT,
        ADD COLUMN IF NOT EXISTS base_url TEXT,
        ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS validation_error TEXT""",
    # workers/event_watcher.py creates this table on first poll, without the tenant columns.
    """CREATE TABLE IF NOT EXISTS flw_event_triggers (
        id SERIAL PRIMARY KEY,
        flow_id INTEGER UNIQUE NOT NULL,
        org_id UUID,
        project_id UUID,
        flow_name VARCHAR(255),
        platform VARCHAR(100),
        connector_id VARCHAR(100),
        watch_target TEXT,
        cursor_field VARCHAR(100) DEFAULT 'id',
        last_cursor_value TEXT,
        event_filter TEXT,
        polling_interval VARCHAR(50) DEFAULT '5 minutes',
        is_enabled BOOLEAN DEFAULT TRUE,
        last_polled_at TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
)


def _check_name(name: str) -> str:
    if not name.endswith("_test") or not name.replace("_", "").isalnum():
        raise RuntimeError(f"Refusing to use '{name}': the test database name must end with '_test'")
    return name


async def _admin_connection(cfg: dict) -> asyncpg.Connection:
    return await asyncpg.connect(
        host=cfg["host"], port=cfg["port"], user=cfg["user"], password=cfg["password"],
        database="postgres", timeout=10,
    )


async def drop_database(cfg: dict) -> None:
    name = _check_name(cfg["database"])
    admin = await _admin_connection(cfg)
    try:
        row = await admin.fetchrow(
            "SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = $1", name
        )
        if row is None:
            return
        if row["marker"] != MARKER:
            raise RuntimeError(f"Database '{name}' exists but was not created by the test suite; not touching it")
        await admin.execute(f'DROP DATABASE "{name}" WITH (FORCE)')
    finally:
        await admin.close()


async def create_database(cfg: dict) -> None:
    name = _check_name(cfg["database"])
    await drop_database(cfg)
    admin = await _admin_connection(cfg)
    try:
        await admin.execute(f'CREATE DATABASE "{name}"')
        await admin.execute(f"COMMENT ON DATABASE \"{name}\" IS '{MARKER}'")
    finally:
        await admin.close()


async def apply_sql(conn, *names: str) -> None:
    for name in names:
        await conn.execute((SQL_DIR / name).read_text(encoding="utf-8-sig"))


async def build_schema() -> None:
    """Build the full schema with the application's own SQL files and helpers.

    The order matters: no single script in the repository builds a complete
    database, and several objects are defined differently in two places.
    """
    from core.database import get_connection
    from routes.flows import _ensure_flow_folders_schema
    from scripts.init_db import init_db
    from services.daemon_service import ensure_daemon_tables
    from services.server_manager import ensure_server_instances_table

    conn = await get_connection()
    try:
        await apply_sql(
            conn,
            # 002 is skipped: it contains invalid JSON (see test_schema_bootstrap.py).
            "001_flow_schema.sql", "003_seed_api_registry.sql",
            "004_connectors_schema.sql", "005_connectors_more_categories.sql",
        )
    finally:
        await conn.close()

    # Adds organization_members.id, users.hashed_password and a BYTEA encrypted_secrets.
    await init_db()

    conn = await get_connection()
    try:
        await apply_sql(
            conn,
            "006_embedding_models_schema.sql", "007_multitenant_schema.sql", "008_custom_roles_schema.sql",
            "009_scheduled_tasks_schema.sql", "010_workflow_properties.sql", "011_tenant_unique_keys.sql",
            "012_account_owner.sql",
        )
        for statement in MISSING_FROM_REPO_SQL:
            await conn.execute(statement)
        await _ensure_flow_folders_schema(conn)
        await ensure_server_instances_table(conn)
        await ensure_daemon_tables(conn)
    finally:
        await conn.close()
