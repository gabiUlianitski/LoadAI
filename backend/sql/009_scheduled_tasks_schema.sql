
CREATE TABLE IF NOT EXISTS flw_scheduled_tasks (
    id SERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL UNIQUE REFERENCES flw_state_machine(id) ON DELETE CASCADE,
    org_id UUID NOT NULL,
    project_id UUID NOT NULL,
    flow_name TEXT NOT NULL DEFAULT '',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    frequency TEXT NOT NULL DEFAULT 'daily',
    day_of_week TEXT,
    hour INTEGER,
    minute INTEGER NOT NULL DEFAULT 0,
    cron_expr TEXT NOT NULL DEFAULT '0 9 * * *',
    timezone TEXT NOT NULL DEFAULT 'Asia/Jerusalem',
    next_run_at TIMESTAMPTZ NOT NULL,
    last_run_at TIMESTAMPTZ,
    last_status TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_flw_scheduled_tasks_due
    ON flw_scheduled_tasks (enabled, next_run_at);