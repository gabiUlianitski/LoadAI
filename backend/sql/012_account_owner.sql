-- 012_account_owner.sql
-- Remembers which organization created an account; only that one may reset its password.
-- The existing accounts are filled in once, when the column is added. Doing it on every start would
-- hand an account to whichever organization happens to be its only one at that moment.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'managed_by_org_id'
    ) THEN
        ALTER TABLE users ADD COLUMN managed_by_org_id UUID REFERENCES organizations(id) ON DELETE SET NULL;
        UPDATE users u SET managed_by_org_id = m.org_id
        FROM organization_members m
        WHERE m.user_id = u.id
          AND (SELECT COUNT(*) FROM organization_members x WHERE x.user_id = u.id) = 1;
    END IF;
END $$;
