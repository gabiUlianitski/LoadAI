import asyncio
import sys
import uuid
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from core.database import get_connection

DEFAULT_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
ASSET_TABLES = ("connectors", "flows", "embedding_models", "custom_apis")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(320) NOT NULL UNIQUE,
    hashed_password TEXT NULL,
    full_name VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organization_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(32) NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'developer', 'viewer')),
    project_permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    description TEXT NULL,
    storage_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, id),
    UNIQUE (org_id, slug)
);
"""


async def init_db() -> None:
    conn = await get_connection()
    try:
        async with conn.transaction():
            await conn.execute(SCHEMA_SQL)

            await conn.execute(
                """
                INSERT INTO users (id, email, full_name)
                VALUES ($1, 'admin@local.loadai', 'Local Admin')
                ON CONFLICT (id) DO NOTHING
                """,
                DEFAULT_ID,
            )
            await conn.execute(
                """
                INSERT INTO organizations (id, name, slug)
                VALUES ($1, 'Default Organization', 'default')
                ON CONFLICT (id) DO NOTHING
                """,
                DEFAULT_ID,
            )
            await conn.execute(
                """
                INSERT INTO organization_members (org_id, user_id, role)
                VALUES ($1, $1, 'admin')
                ON CONFLICT (org_id, user_id) DO NOTHING
                """,
                DEFAULT_ID,
            )
            await conn.execute(
                """
                INSERT INTO projects (id, org_id, name, slug, description)
                VALUES ($1, $1, 'Default Project', 'default', 'Default local workspace')
                ON CONFLICT (id) DO NOTHING
                """,
                DEFAULT_ID,
            )

            for table in ASSET_TABLES:
                exists = await conn.fetchval(
                    "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = $1)",
                    table,
                )
                if not exists:
                    continue

                await conn.execute(
                    f"""
                    ALTER TABLE {table}
                        ADD COLUMN IF NOT EXISTS org_id UUID NOT NULL DEFAULT '{DEFAULT_ID}',
                        ADD COLUMN IF NOT EXISTS project_id UUID NOT NULL DEFAULT '{DEFAULT_ID}'
                    """
                )
                await conn.execute(
                    f"""
                    ALTER TABLE {table}
                        ALTER COLUMN org_id DROP DEFAULT,
                        ALTER COLUMN project_id DROP DEFAULT
                    """
                )
                await conn.execute(
                    f"CREATE INDEX IF NOT EXISTS ix_{table}_org_project ON {table} (org_id, project_id)"
                )

            await conn.execute(
                "ALTER TABLE connectors ADD COLUMN IF NOT EXISTS encrypted_secrets BYTEA NULL"
            )
    finally:
        await conn.close()

    print("Step 1 complete: Multi-tenant tables created and existing rows migrated.")


if __name__ == "__main__":
    asyncio.run(init_db())
