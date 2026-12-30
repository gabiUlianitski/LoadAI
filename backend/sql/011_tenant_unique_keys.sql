-- 011_tenant_unique_keys.sql
-- Names are unique per project instead of across all customers (idempotent, changes no rows).

-- 007 creates this table without an id, which the API returns.
ALTER TABLE flw_global_variables ADD COLUMN IF NOT EXISTS id SERIAL;

ALTER TABLE flw_global_variables DROP CONSTRAINT IF EXISTS flw_global_variables_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS flw_global_variables_tenant_name_key
    ON flw_global_variables (org_id, project_id, name);

ALTER TABLE embedding_models DROP CONSTRAINT IF EXISTS embedding_models_model_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS embedding_models_tenant_model_id_key
    ON embedding_models (org_id, project_id, model_id);

ALTER TABLE flw_api_registry DROP CONSTRAINT IF EXISTS flw_api_registry_api_key_key;
CREATE UNIQUE INDEX IF NOT EXISTS flw_api_registry_tenant_api_key_key
    ON flw_api_registry (org_id, project_id, api_key);

-- A webhook address does not contain a project, so it must stay unique across all customers.
DO $$
BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS flw_api_registry_webhook_endpoint_key
        ON flw_api_registry (endpoint) WHERE endpoint LIKE '/custom-apis/hooks/%';
EXCEPTION WHEN unique_violation THEN
    RAISE WARNING 'Two webhooks share one address; remove one so the address can be made unique';
END $$;
