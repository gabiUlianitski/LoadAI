-- LoadAI: Embedding model registry (model schemas used by VectorVault™ projections)
-- Safe to run multiple times (IF NOT EXISTS / seeds only an empty registry).
--
-- model_id      : canonical model name, e.g. sentence-transformers/all-MiniLM-L6-v2.
--                 Projection matrices are matched on it: <source>__to__<target>.npz
-- matrix_status : 'calibrated' when at least one projection matrix uses the model, else 'none'
--                 (refreshed by the API from vectorvault_projections/)

CREATE TABLE IF NOT EXISTS embedding_models (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    model_id      TEXT NOT NULL UNIQUE,
    provider      TEXT NOT NULL DEFAULT 'custom' CHECK (provider IN ('huggingface', 'openai', 'cohere', 'custom')),
    dimensions    INTEGER NOT NULL CHECK (dimensions > 0),
    matrix_status TEXT NOT NULL DEFAULT 'none' CHECK (matrix_status IN ('none', 'calibrated')),
    notes         TEXT,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_embedding_models_dimensions ON embedding_models (dimensions);

-- Standard models. Only seeded into an empty registry, so models the user deleted do not come back.
INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes)
SELECT seed.id, seed.name, seed.model_id, seed.provider, seed.dimensions, seed.notes
FROM (VALUES
    ('em_all_minilm_l6_v2',        'all-MiniLM-L6-v2',       'sentence-transformers/all-MiniLM-L6-v2', 'huggingface', 384,  'Fast general-purpose sentence embeddings'),
    ('em_all_mpnet_base_v2',       'all-mpnet-base-v2',      'sentence-transformers/all-mpnet-base-v2', 'huggingface', 768,  'Higher-quality general-purpose sentence embeddings'),
    ('em_bge_small_en_v1_5',       'BGE Small EN v1.5',      'BAAI/bge-small-en-v1.5',                 'huggingface', 384,  'Compact English retrieval model'),
    ('em_bge_large_en_v1_5',       'BGE Large EN v1.5',      'BAAI/bge-large-en-v1.5',                 'huggingface', 1024, 'Large English retrieval model'),
    ('em_text_embedding_3_small',  'text-embedding-3-small', 'text-embedding-3-small',                 'openai',      1536, 'OpenAI API embedding model'),
    ('em_text_embedding_3_large',  'text-embedding-3-large', 'text-embedding-3-large',                 'openai',      3072, 'OpenAI API embedding model (highest quality)')
) AS seed (id, name, model_id, provider, dimensions, notes)
WHERE NOT EXISTS (SELECT 1 FROM embedding_models);
