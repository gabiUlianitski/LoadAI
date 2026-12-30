from typing import Any

_DAEMON_TABLES_READY = False

async def ensure_daemon_tables(conn: Any) -> None:
    global _DAEMON_TABLES_READY
    if _DAEMON_TABLES_READY:
        return
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS flw_project_daemons (
            id SERIAL PRIMARY KEY,
            org_id UUID NOT NULL,
            project_id UUID NOT NULL,
            worker_id VARCHAR(120) NOT NULL DEFAULT 'FirstInstance',
            daemon_name VARCHAR(50) NOT NULL,
            enabled BOOLEAN DEFAULT TRUE,
            poll_seconds INTEGER DEFAULT 5,
            last_tick_at TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    await conn.execute("ALTER TABLE flw_project_daemons ADD COLUMN IF NOT EXISTS worker_id VARCHAR(120) NOT NULL DEFAULT 'FirstInstance'")
    await conn.execute("ALTER TABLE flw_project_daemons DROP CONSTRAINT IF EXISTS flw_project_daemons_project_id_daemon_name_key")
    await conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_flw_proj_daemons_worker_uniq ON flw_project_daemons (worker_id, project_id, daemon_name)")
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS flw_daemon_logs (
            id SERIAL PRIMARY KEY,
            org_id UUID,
            project_id UUID,
            worker_id VARCHAR(120),
            daemon_name VARCHAR(50) NOT NULL,
            status VARCHAR(30) DEFAULT 'completed',
            items_checked INTEGER DEFAULT 0,
            items_triggered INTEGER DEFAULT 0,
            duration_ms INTEGER DEFAULT 0,
            details TEXT DEFAULT '',
            executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    await conn.execute("ALTER TABLE flw_daemon_logs ADD COLUMN IF NOT EXISTS worker_id VARCHAR(120)")
    await conn.execute("CREATE INDEX IF NOT EXISTS idx_flw_daemon_logs_worker ON flw_daemon_logs (worker_id, project_id, daemon_name, executed_at DESC)")
    _DAEMON_TABLES_READY = True
