-- LoadAI: Connectors hub (vector databases, embedding models, files / storage)
-- Safe to run multiple times (IF NOT EXISTS).
--
-- config_json      : non-secret settings (connection URI / host / port, table or
--                    collection name, vector column, model_id, dimensions, file_path)
-- credentials_json : secrets (passwords / API keys). Never returned unmasked by the API.

CREATE TABLE IF NOT EXISTS connectors (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    category            TEXT NOT NULL CHECK (category IN ('db', 'model', 'file')),
    provider            TEXT NOT NULL,
    config_json         TEXT NOT NULL DEFAULT '{}',
    credentials_json    TEXT,
    detected_dimensions INTEGER,
    status              TEXT DEFAULT 'untested' CHECK (status IN ('untested', 'connected', 'error')),
    status_message      TEXT,
    last_tested_at      TIMESTAMP,
    created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_connectors_category ON connectors (category);
CREATE INDEX IF NOT EXISTS idx_connectors_provider ON connectors (provider);
