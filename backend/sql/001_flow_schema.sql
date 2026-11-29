-- LoadAI: flow builder schema
-- Safe to run multiple times (IF NOT EXISTS).

-- ---------------------------------------------------------------
-- Flows (React-Flow style graphs: states = nodes, edges = links)
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS flw_state_machine (
    id          SERIAL PRIMARY KEY,
    flow_name   VARCHAR NOT NULL,
    description TEXT,
    is_main     BOOLEAN DEFAULT FALSE,
    states      JSONB DEFAULT '[]'::jsonb,
    edges       JSONB DEFAULT '[]'::jsonb,
    variables   JSONB DEFAULT '[]'::jsonb,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------
-- State templates (reusable node blueprints: system / api_based /
-- value_based / function_based)
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS flw_state_templates (
    id                 SERIAL PRIMARY KEY,
    state_type         VARCHAR NOT NULL,
    name               VARCHAR NOT NULL,
    name_he            VARCHAR,
    description        TEXT,
    description_he     TEXT,
    icon               VARCHAR,
    color              VARCHAR,
    category           VARCHAR,
    default_config     JSONB DEFAULT '{}'::jsonb,
    config_schema      JSONB DEFAULT '{}'::jsonb,
    expects_input      BOOLEAN DEFAULT TRUE,
    input_type         VARCHAR DEFAULT 'text',
    is_system          BOOLEAN DEFAULT FALSE,
    is_active          BOOLEAN DEFAULT TRUE,
    sort_order         INTEGER DEFAULT 0,
    created_at         TIMESTAMP DEFAULT NOW(),
    updated_at         TIMESTAMP DEFAULT NOW(),
    uses_api           BOOLEAN DEFAULT FALSE,
    api_key            VARCHAR,
    api_params_mapping JSONB DEFAULT '{}'::jsonb,
    template_type      VARCHAR DEFAULT 'system',
    config             JSONB DEFAULT '{}'::jsonb,
    output_variable    VARCHAR,
    output_mappings    JSONB DEFAULT '[]'::jsonb
);

-- ---------------------------------------------------------------
-- API registry (APIs that flow nodes can call)
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS flw_api_registry (
    id               SERIAL PRIMARY KEY,
    api_key          VARCHAR NOT NULL UNIQUE,
    file_path        VARCHAR NOT NULL,
    function_name    VARCHAR,
    endpoint         VARCHAR NOT NULL,
    method           VARCHAR DEFAULT 'GET',
    name             VARCHAR,
    description      TEXT,
    name_en          VARCHAR,
    description_en   TEXT,
    category         VARCHAR DEFAULT 'general',
    tags             TEXT[],
    params           JSONB DEFAULT '[]'::jsonb,
    response_type    VARCHAR DEFAULT 'json',
    response_example JSONB,
    is_active        BOOLEAN DEFAULT TRUE,
    requires_auth    BOOLEAN DEFAULT TRUE,
    file_hash        VARCHAR,
    last_synced_at   TIMESTAMP DEFAULT NOW(),
    created_at       TIMESTAMP DEFAULT NOW(),
    updated_at       TIMESTAMP DEFAULT NOW(),
    api_group        VARCHAR DEFAULT 'general'
);

CREATE INDEX IF NOT EXISTS idx_api_registry_endpoint  ON flw_api_registry (endpoint);
CREATE INDEX IF NOT EXISTS idx_api_registry_category  ON flw_api_registry (category);
CREATE INDEX IF NOT EXISTS idx_api_registry_file_path ON flw_api_registry (file_path);
CREATE INDEX IF NOT EXISTS idx_api_registry_is_active ON flw_api_registry (is_active);
