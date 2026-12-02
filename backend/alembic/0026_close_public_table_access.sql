-- ADR-064. The API is the only way to the data.
--
-- Supabase serves every table in "public" at /rest/v1 to anyone holding the
-- publishable key, and that key ships inside the web and mobile apps. Twenty
-- tables had row security off and full grants for anon and authenticated, so
-- that key could read and write them, "admins" included. No client uses
-- /rest/v1 for tables; the backend connects as the owner (BYPASSRLS) and the
-- harnesses use the service role, so neither is affected.
--
-- Safe to run twice.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE t record;
BEGIN
    FOR t IN
        SELECT c.oid::regclass AS name
        FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
          -- a table that belongs to an extension is not ours to change
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.name);
    END LOOP;
END $$;

-- Row security alone would still let a future permissive policy open a table.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Tables made later by this role start closed too.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;

COMMIT;
