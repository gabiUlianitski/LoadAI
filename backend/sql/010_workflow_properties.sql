-- 008_workflow_properties.sql
ALTER TABLE flw_state_machine
    ADD COLUMN IF NOT EXISTS properties JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS flw_execution_logs (
    id BIGSERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL REFERENCES flw_state_machine(id) ON DELETE CASCADE,
    flow_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'completed',
    log_level TEXT NOT NULL DEFAULT 'normal',
    storage_target TEXT NOT NULL DEFAULT 'database',
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_flw_execution_logs_flow ON flw_execution_logs(flow_id, created_at DESC);
