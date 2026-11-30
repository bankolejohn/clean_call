-- Minimal Supabase stand-in for local RLS tests. Idempotent: it runs once at
-- container init (docker-entrypoint-initdb.d, against the default test DB) and
-- again by the TS helpers on every freshly created scratch database.
-- Must be applied BEFORE migrations 001-004 (004 references auth.users, auth.uid(), auth.jwt()).

-- ---- roles (cluster level) -------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOINHERIT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
    END IF;
    -- Login role the tests connect as; it SETs ROLE to one of the three above.
    -- Deliberately not superuser and without BYPASSRLS.
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rls_login') THEN
        CREATE ROLE rls_login LOGIN NOINHERIT PASSWORD 'rls_test_only';
    END IF;
END
$$;

GRANT anon, authenticated, service_role TO rls_login;

-- ---- auth schema stub ------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS auth;

-- Column names follow real Supabase (raw_app_meta_data / raw_user_meta_data).
CREATE TABLE IF NOT EXISTS auth.users (
    id UUID PRIMARY KEY,
    email TEXT,
    raw_app_meta_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    raw_user_meta_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Same shape as Supabase: claims come from the request.jwt.claims GUC that
-- PostgREST sets per request. NULLIF guards the '' left after a prior set_config.
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS JSONB
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(auth.jwt() ->> 'sub', '')::uuid
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(auth.jwt() ->> 'role', '')
$$;

-- ---- schema usage + Supabase-style default grants ---------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
-- Supabase lets the API roles read auth.uid()/jwt(); tables in auth stay closed.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
GRANT ALL ON TABLE auth.users TO service_role;

-- Supabase's default: every new public object created by the owner is fully
-- granted to the API roles. This is what makes the migration's REVOKE tests meaningful.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

-- Marker the TS safety gate checks before it will talk to a database.
DO $$
BEGIN
    EXECUTE format('COMMENT ON DATABASE %I IS %L', current_database(), 'cleancall-rls-throwaway');
END
$$;
