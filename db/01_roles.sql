-- =====================================================================
-- SkillLedger  |  01  Extensions and database roles   (PostgreSQL 16+)
-- Role-based access control: every API request runs as ONE of these roles.
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- fuzzy / partial name search (GIN trigram index)
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- lets us use "=" together with range overlap in an EXCLUDE constraint

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['sl_public','sl_student','sl_endorser','sl_recruiter','sl_admin'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', r);
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sl_app') THEN
    CREATE ROLE sl_app LOGIN PASSWORD '{{APP_PASSWORD}}';
  ELSE
    ALTER ROLE sl_app PASSWORD '{{APP_PASSWORD}}';
  END IF;
END $$;

-- The API logs in as sl_app, which owns nothing and inherits nothing.
-- For each request it does SET LOCAL ROLE <one of the four roles>.
GRANT sl_public, sl_student, sl_endorser, sl_recruiter, sl_admin TO sl_app WITH INHERIT FALSE, SET TRUE;
GRANT pg_monitor TO sl_app;   -- lets the ADBMS Lab page read lock / WAL statistics
