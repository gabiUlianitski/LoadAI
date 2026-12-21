-- LoadAI: Connectors hub - two more connector categories
--   rdb     : relational databases (PostgreSQL, SQL Server, Oracle, MySQL, ...)
--   storage : local file storage (folder + file name or mask)
-- Existing categories: db (vector DB), model, file (vector files). Safe to run multiple times.

ALTER TABLE connectors DROP CONSTRAINT IF EXISTS connectors_category_check;
ALTER TABLE connectors
    ADD CONSTRAINT connectors_category_check
    CHECK (category IN ('db', 'model', 'file', 'rdb', 'storage', 'integrations', 'llm', 'scrape'));
