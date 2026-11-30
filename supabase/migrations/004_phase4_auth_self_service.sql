-- CleanCall Phase 4: Authentication and Self-Service Portals
-- Additive, non-destructive extension of the Phase 1-3 schema
-- (001_initial_schema.sql, 002_phase2_admin.sql, 003_phase3_collection_requests.sql).
--
-- SAFETY NOTES:
--   * ADDITIVE-ONLY: this migration contains NO DROP TABLE/COLUMN, RENAME,
--     TRUNCATE, ALTER COLUMN TYPE, or DELETE statements, and NO UPDATE/backfill
--     of existing rows. It only ADDs tables, columns, indexes, functions,
--     policies and grants. The only DROPs (added by later sections) are the
--     guarded DROP POLICY IF EXISTS idempotency guards for the replaced
--     policies; they operate on definitions, never on table data.
--   * NON-DESTRUCTIVE: it creates four new tables (account_links, claim_codes,
--     collection_request_responses, notifications) and adds two nullable
--     columns to activity_log. No constraint is added to existing customers or
--     collectors data; existing rows keep NULL in the new activity_log columns.
--   * IDEMPOTENT: uses CREATE TABLE/INDEX IF NOT EXISTS and ADD COLUMN IF NOT
--     EXISTS (and, in later sections, CREATE OR REPLACE and guarded
--     DROP POLICY IF EXISTS + CREATE), so re-running the file is safe.
--   * NO TRANSACTION in the file: the operator applies it with
--     --single-transaction.
--   * MUST be backed up (pg_dump of production first) and rehearsed on a local
--     Docker Postgres before it is ever applied to production. It is applied to
--     production only by a human operator (see the Operator Checklist in
--     design.md). It MUST NOT be pointed at any database by automated tasks.
--
-- SECTIONS:
--   1. New tables, columns, constraints and indexes   (task 6.1)
--   2. SECURITY DEFINER helper functions               (task 6.2)
--   3. RLS enable + role-scoped policies               (task 6.3)
--   4. Grant tightening + idempotency footer           (task 6.4)

-- ============================================================
-- SECTION 1: TABLES, COLUMNS, CONSTRAINTS, INDEXES (task 6.1)
-- ============================================================

-- ------------------------------------------------------------
-- account_links: one row per linked Auth_User.
-- Centralized mapping so "one Auth_User -> at most one Role -> at most one
-- linked record" is enforced structurally (see design.md, "account_links vs.
-- auth_user_id columns"). The UNIQUE constraints are created inline so the
-- table is idempotent as a unit; unique nullable columns permit many NULLs.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id),
    role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'WASTE_MANAGER')),
    customer_id UUID NULL UNIQUE REFERENCES customers(id),
    collector_id UUID NULL UNIQUE REFERENCES collectors(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT account_links_one_target_only CHECK (
        (customer_id IS NOT NULL AND collector_id IS NULL AND role = 'CUSTOMER')
        OR
        (collector_id IS NOT NULL AND customer_id IS NULL AND role = 'WASTE_MANAGER')
    )
);

ALTER TABLE account_links ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- claim_codes: Admin-issued, single-use, 72h Claim_Codes.
-- Only the sha256 hex digest is stored; the plaintext code is never persisted.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS claim_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    record_kind TEXT NOT NULL CHECK (record_kind IN ('CUSTOMER', 'COLLECTOR')),
    customer_id UUID NULL REFERENCES customers(id),
    collector_id UUID NULL REFERENCES collectors(id),
    code_hash TEXT NOT NULL,                      -- sha256 hex digest; plaintext never stored
    expires_at TIMESTAMPTZ NOT NULL,              -- issued_at + 72h
    used_at TIMESTAMPTZ NULL,
    issued_by TEXT NOT NULL DEFAULT 'admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT claim_codes_one_target_only CHECK (
        (record_kind = 'CUSTOMER' AND customer_id IS NOT NULL AND collector_id IS NULL)
        OR
        (record_kind = 'COLLECTOR' AND collector_id IS NOT NULL AND customer_id IS NULL)
    )
);

ALTER TABLE claim_codes ENABLE ROW LEVEL SECURITY;

-- Verification lookup: unused codes by hash.
CREATE INDEX IF NOT EXISTS idx_claim_codes_lookup
    ON claim_codes (code_hash) WHERE used_at IS NULL;
-- Reissue invalidation: find outstanding codes for a record.
CREATE INDEX IF NOT EXISTS idx_claim_codes_customer
    ON claim_codes (customer_id) WHERE used_at IS NULL AND customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_claim_codes_collector
    ON claim_codes (collector_id) WHERE used_at IS NULL AND collector_id IS NOT NULL;

-- ------------------------------------------------------------
-- collection_request_responses: per-(request, collector) decline record.
-- decision is DECLINED only; acceptance lives on collection_requests itself.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS collection_request_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id UUID NOT NULL REFERENCES collection_requests(id),
    collector_id UUID NOT NULL REFERENCES collectors(id),
    decision TEXT NOT NULL CHECK (decision IN ('DECLINED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (request_id, collector_id)
);

ALTER TABLE collection_request_responses ENABLE ROW LEVEL SECURITY;

-- Eligibility anti-join filters by collector_id (the UNIQUE index leads with request_id).
CREATE INDEX IF NOT EXISTS idx_collection_request_responses_collector
    ON collection_request_responses (collector_id);

-- ------------------------------------------------------------
-- notifications: persistent per-user notifications with read state.
-- read_at IS NULL means unread. Written server-side (service role) only.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id UUID NOT NULL REFERENCES auth.users(id),
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    request_id UUID NULL REFERENCES collection_requests(id),
    read_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
    ON notifications (recipient_user_id, created_at DESC);
-- Unread count / badge lookups.
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
    ON notifications (recipient_user_id) WHERE read_at IS NULL;

-- ------------------------------------------------------------
-- activity_log: nullable actor columns. Existing rows keep NULL (no actor was
-- ever recorded for them). All other actor/entity ids stay in metadata.
-- ------------------------------------------------------------
ALTER TABLE activity_log
    ADD COLUMN IF NOT EXISTS actor_user_id UUID NULL REFERENCES auth.users(id);
ALTER TABLE activity_log
    ADD COLUMN IF NOT EXISTS actor_role TEXT NULL
        CHECK (actor_role IN ('ADMIN', 'CUSTOMER', 'WASTE_MANAGER'));

CREATE INDEX IF NOT EXISTS idx_activity_log_actor_user
    ON activity_log (actor_user_id, created_at DESC) WHERE actor_user_id IS NOT NULL;

-- ============================================================
-- SECTION 2: SECURITY DEFINER HELPER FUNCTIONS (task 6.2)
-- ============================================================
-- Why helpers: policies on customers/collectors/collection_requests need the
-- caller's linked record id. Reading account_links directly inside those
-- policies would re-enter account_links' own RLS. SECURITY DEFINER functions
-- run as the (RLS-bypassing) table owner, so no recursion occurs.
--
-- Hardening applied to every function below:
--   * SET search_path = public, pg_temp  (pinned; objects are also schema-qualified)
--   * CREATE OR REPLACE                  (re-runnable)
--   * REVOKE EXECUTE FROM PUBLIC, anon   (then GRANT to authenticated, service_role only)
--   * No dynamic SQL, no arguments (caller identity comes only from auth.uid()/auth.jwt()).
--
-- The Admin role is NEVER derived from account_links; it comes only from the
-- JWT app_metadata.role claim, which end users cannot edit (user_metadata is
-- user-editable and is deliberately never read).

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.current_customer_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT al.customer_id
    FROM public.account_links al
    WHERE al.auth_user_id = auth.uid()
      AND al.role = 'CUSTOMER';
$$;

CREATE OR REPLACE FUNCTION public.current_collector_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT al.collector_id
    FROM public.account_links al
    WHERE al.auth_user_id = auth.uid()
      AND al.role = 'WASTE_MANAGER';
$$;

-- True only when the caller is a linked Waste Manager whose collector is Active
-- (the Approved_Waste_Manager state). Available to policies and server code.
CREATE OR REPLACE FUNCTION public.current_collector_is_active()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT c.status = 'Active'
         FROM public.account_links al
         JOIN public.collectors c ON c.id = al.collector_id
         WHERE al.auth_user_id = auth.uid()
           AND al.role = 'WASTE_MANAGER'),
        false);
$$;

-- The caller's collector service areas, for the open-pool LGA clause.
-- Returns an empty array (never NULL) when the caller has no linked collector.
CREATE OR REPLACE FUNCTION public.current_collector_service_areas()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT c.service_areas
         FROM public.account_links al
         JOIN public.collectors c ON c.id = al.collector_id
         WHERE al.auth_user_id = auth.uid()
           AND al.role = 'WASTE_MANAGER'),
        ARRAY[]::TEXT[]);
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_customer_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_collector_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_collector_is_active() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_collector_service_areas() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_customer_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_collector_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_collector_is_active() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_collector_service_areas() TO authenticated, service_role;

-- ============================================================
-- SECTION 3: ROW LEVEL SECURITY POLICIES (task 6.3)
-- ============================================================
-- Existing policy names (001-003, verified against live pg_policies; no drift):
--   customers:           "Allow public insert" (anon INSERT), "Admin select customers"
--   collectors:          "Allow public insert" (anon INSERT), "Admin select collectors"
--   activity_log:        "Admin select activity_log", "Service insert activity_log"
--   collection_requests: "Admin select requests", "Admin update requests",
--                        "Service manage requests"
--   login_attempts:      "Service role only"
-- The "Allow public insert" policies and every service_role policy are left
-- untouched. Only the five `authenticated USING (true)` policies are replaced.
-- CREATE POLICY has no IF NOT EXISTS, so each is preceded by DROP POLICY IF EXISTS.
-- RLS is already ENABLED on all tables (001-003 and Section 1); re-enabling is a no-op.

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE collectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_request_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- ---- customers -------------------------------------------------------------
DROP POLICY IF EXISTS "Admin select customers" ON customers;
CREATE POLICY "Admin select customers" ON customers
    FOR SELECT TO authenticated
    USING (public.is_admin());

-- Fixes the latent Phase 2 defect: no authenticated UPDATE policy existed, so
-- Admin PATCH (session client) silently matched zero rows.
DROP POLICY IF EXISTS "Admin update customers" ON customers;
CREATE POLICY "Admin update customers" ON customers
    FOR UPDATE TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Customer select own record" ON customers;
CREATE POLICY "Customer select own record" ON customers
    FOR SELECT TO authenticated
    USING (id = public.current_customer_id());

-- ---- collectors ------------------------------------------------------------
DROP POLICY IF EXISTS "Admin select collectors" ON collectors;
CREATE POLICY "Admin select collectors" ON collectors
    FOR SELECT TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS "Admin update collectors" ON collectors;
CREATE POLICY "Admin update collectors" ON collectors
    FOR UPDATE TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Collector select own record" ON collectors;
CREATE POLICY "Collector select own record" ON collectors
    FOR SELECT TO authenticated
    USING (id = public.current_collector_id());

-- ---- collection_requests ---------------------------------------------------
DROP POLICY IF EXISTS "Admin select requests" ON collection_requests;
CREATE POLICY "Admin select requests" ON collection_requests
    FOR SELECT TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS "Admin update requests" ON collection_requests;
CREATE POLICY "Admin update requests" ON collection_requests
    FOR UPDATE TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Customers and Waste Managers get NO direct SELECT on collection_requests.
-- RLS restricts rows, not columns: a row-scoped policy would let a browser JWT
-- read admin-only internal_notes and tracking_token, and (for the open pool)
-- let a non-Active collector read customer name/phone/address. Portal reads go
-- through server-side loaders using the service client, scoped by the
-- server-derived customer_id/collector_id with explicit column lists. The
-- DROPs below clean any environment that created the earlier policies.
DROP POLICY IF EXISTS "Customer select own requests" ON collection_requests;
DROP POLICY IF EXISTS "Collector select own and eligible requests" ON collection_requests;
-- No non-admin SELECT/INSERT/UPDATE/DELETE policy on collection_requests (all writes
-- by Customers/Waste Managers go through service-role server actions).
-- "Service manage requests" (service_role ALL) is unchanged.

-- ---- activity_log ----------------------------------------------------------
DROP POLICY IF EXISTS "Admin select activity_log" ON activity_log;
CREATE POLICY "Admin select activity_log" ON activity_log
    FOR SELECT TO authenticated
    USING (public.is_admin());
-- "Service insert activity_log" (service_role INSERT) is unchanged.

-- ---- account_links ---------------------------------------------------------
-- Reads only for self and Admin. No INSERT/UPDATE/DELETE policy for any
-- non-service role: a link is a privilege grant.
DROP POLICY IF EXISTS "Self select own link" ON account_links;
CREATE POLICY "Self select own link" ON account_links
    FOR SELECT TO authenticated
    USING (auth_user_id = auth.uid());

DROP POLICY IF EXISTS "Admin select account_links" ON account_links;
CREATE POLICY "Admin select account_links" ON account_links
    FOR SELECT TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS "Service manage account_links" ON account_links;
CREATE POLICY "Service manage account_links" ON account_links
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ---- claim_codes (service_role only) --------------------------------------
DROP POLICY IF EXISTS "Service manage claim_codes" ON claim_codes;
CREATE POLICY "Service manage claim_codes" ON claim_codes
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ---- collection_request_responses (service_role only) ---------------------
DROP POLICY IF EXISTS "Service manage request responses" ON collection_request_responses;
CREATE POLICY "Service manage request responses" ON collection_request_responses
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ---- notifications ---------------------------------------------------------
DROP POLICY IF EXISTS "Self select own notifications" ON notifications;
CREATE POLICY "Self select own notifications" ON notifications
    FOR SELECT TO authenticated
    USING (recipient_user_id = auth.uid());

-- Row scope here; the column scope (read_at only) is enforced by the
-- column-level GRANT in Section 4.
DROP POLICY IF EXISTS "Self mark own notifications read" ON notifications;
CREATE POLICY "Self mark own notifications read" ON notifications
    FOR UPDATE TO authenticated
    USING (recipient_user_id = auth.uid())
    WITH CHECK (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS "Service manage notifications" ON notifications;
CREATE POLICY "Service manage notifications" ON notifications
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ============================================================
-- SECTION 4: GRANT TIGHTENING AND IDEMPOTENCY FOOTER (task 6.4)
-- ============================================================
-- Supabase gives anon/authenticated the full privilege set on every public
-- table by default. RLS does not govern TRUNCATE/REFERENCES/TRIGGER at all, so
-- the excess is removed at the grant level. Each table is first revoked in
-- full and then granted exactly what its policies need; REVOKE/GRANT are
-- idempotent, so re-running leaves an identical result. These are privilege
-- changes only; no row data is touched.
--
-- anon:          INSERT on customers and collectors ONLY (public registration).
-- authenticated: only what the policies above use. This covers every table the
--                existing Admin routes reach through the session client:
--                  SELECT on customers, collectors, collection_requests, activity_log
--                  UPDATE on customers, collectors, collection_requests
--                Admin export/assign/status/notes/candidates writes use the
--                service client and are unaffected.
-- service_role:  never revoked; explicitly re-granted ALL below (a no-op where
--                Supabase defaults already apply) and it bypasses RLS.

REVOKE ALL PRIVILEGES ON TABLE
    customers, collectors, collection_requests, activity_log, login_attempts,
    account_links, claim_codes, collection_request_responses, notifications
    FROM anon, authenticated;

-- anon: public registration only.
GRANT INSERT ON customers TO anon;
GRANT INSERT ON collectors TO anon;

-- authenticated: scoped by the RLS policies in Section 3.
GRANT SELECT, UPDATE ON customers TO authenticated;
GRANT SELECT, UPDATE ON collectors TO authenticated;
GRANT SELECT, UPDATE ON collection_requests TO authenticated;
GRANT SELECT ON activity_log TO authenticated;
GRANT SELECT ON account_links TO authenticated;
GRANT SELECT ON notifications TO authenticated;
GRANT UPDATE (read_at) ON notifications TO authenticated;
-- login_attempts, claim_codes, collection_request_responses: no grant for
-- anon/authenticated (service_role only).

GRANT ALL PRIVILEGES ON TABLE
    customers, collectors, collection_requests, activity_log, login_attempts,
    account_links, claim_codes, collection_request_responses, notifications
    TO service_role;

-- ------------------------------------------------------------
-- IDEMPOTENCY FOOTER
-- Every statement in this file is safe to re-run: CREATE TABLE/INDEX IF NOT
-- EXISTS, ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE FUNCTION, DROP POLICY IF
-- EXISTS + CREATE POLICY, ENABLE ROW LEVEL SECURITY, and REVOKE/GRANT. Applying
-- the file a second time must succeed with no error and yield an identical
-- schema. Do not wrap in BEGIN/COMMIT here; the operator uses --single-transaction.
-- ------------------------------------------------------------
