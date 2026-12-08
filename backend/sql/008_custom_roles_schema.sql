-- 008_custom_roles_schema.sql
-- Custom Organization Roles & Granular Component Permissions (idempotent)

ALTER TABLE organization_members
    DROP CONSTRAINT IF EXISTS organization_members_role_check;

ALTER TABLE organization_members
    ALTER COLUMN role TYPE VARCHAR(100);

CREATE TABLE IF NOT EXISTS organization_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_organization_roles_org ON organization_roles(org_id);

-- Seed built-in & starter role templates (Admin, Developer, QA, Analyst, Viewer) for all orgs
INSERT INTO organization_roles (org_id, name, slug, description, permissions, is_system)
SELECT o.id, r.name, r.slug, r.description, r.permissions::jsonb, r.is_system
FROM organizations o
CROSS JOIN (VALUES
    ('Admin', 'admin', 'Full access to organization settings, users, roles, projects, and all components',
     '["org:read","org:write","org:billing","org:users:manage","projects:read","projects:write","projects:delete","connectors:read","connectors:secrets:unmask","connectors:write","connectors:delete","flows:read","flows:write","flows:run","flows:delete","models:read","models:write","custom_apis:read","custom_apis:write","debugger:query","logs:read","files:read","files:write","files:delete"]', TRUE),
    ('Developer', 'developer', 'Build and run workflows, manage connectors, models, custom APIs, and files',
     '["org:read","projects:read","projects:write","connectors:read","connectors:secrets:unmask","connectors:write","connectors:delete","flows:read","flows:write","flows:run","flows:delete","models:read","models:write","custom_apis:read","custom_apis:write","debugger:query","logs:read","files:read","files:write","files:delete"]', TRUE),
    ('QA', 'qa', 'Test and execute workflows, inspect logs, test connectors, and query playground without modifying production configs',
     '["org:read","projects:read","connectors:read","flows:read","flows:run","models:read","custom_apis:read","debugger:query","logs:read","files:read"]', FALSE),
    ('Analyst', 'analyst', 'Query AI Playground, inspect flows, models, and datasets in read-only mode',
     '["org:read","projects:read","flows:read","models:read","custom_apis:read","debugger:query","logs:read","files:read"]', FALSE),
    ('Viewer', 'viewer', 'Read-only access across workflows, connectors, models, and APIs',
     '["org:read","projects:read","connectors:read","flows:read","models:read","custom_apis:read","debugger:query","logs:read","files:read"]', TRUE)
) AS r(name, slug, description, permissions, is_system)
ON CONFLICT (org_id, slug) DO NOTHING;
