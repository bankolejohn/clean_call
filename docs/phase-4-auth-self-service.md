# CleanCall Phase 4: Authentication and Self-Service Portals

> A learning-and-reproducibility guide. Read it top to bottom and you will understand what Phase 4 is, how it was built, why it was built that way, and how to reproduce the production release step by step. Migration `004` has been **authored and rehearsed on a throwaway local Postgres 17 (Docker)**. It has **not been applied to production**. The production steps below are a forward-looking, approval-gated operator checklist, not a record of something that happened.

- **Project:** `clean_call`
- **Branch:** `feature/phase-4-auth-self-service`
- **Stack:** Next.js 15 (App Router) · TypeScript · Tailwind · shadcn/ui · Supabase Auth / Postgres
- **Migration:** `supabase/migrations/004_phase4_auth_self_service.sql`
- **Related guides:** [Phase 2: Admin dashboard](./phase-2-admin-dashboard.md) · [Phase 3: Collection requests](./phase-3-collection-requests.md)

---

## Table of contents

1. [WHAT: What Phase 4 is](#what-phase-4-is)
2. [WHY: Design principles](#why-design-principles)
3. [WHAT was built (features)](#what-was-built-features)
4. [HOW it was built (architecture)](#how-it-was-built-architecture)
5. [RLS policy matrix](#rls-policy-matrix)
6. [Free-tier notes](#free-tier-notes)
7. [Testing](#testing)
8. [Operator checklist (production release)](#operator-checklist-production-release)
9. [Release order and why](#release-order-and-why)
10. [Rollback](#rollback)
11. [Known limitations and follow-ups](#known-limitations-and-follow-ups)
12. [Security reminders](#security-reminders)

---

## WHAT Phase 4 is

Phases 1 to 3 had exactly one authenticated user: the admin. Customers registered through a public form, collectors (Waste Managers) were records the admin managed, and the admin performed every step of a collection request on the Waste Manager's behalf.

Phase 4 gives the other two parties **identities and self-service portals**:

- A **Customer** can sign in, submit collection requests tied to their account, track and cancel them, receive notifications, and edit their profile.
- A **Waste Manager** can sign in, see requests they are eligible for, **accept or decline** them, move accepted jobs to `EN_ROUTE` and `COMPLETED`, receive notifications, and edit their profile.
- The **admin remains the supervisory layer**. The admin approves registrations, issues claim codes, can still assign and override requests, and sees who did what in the activity log.

Public, no-account request submission and token tracking from Phase 3 keep working unchanged.

---

## WHY: Design principles

1. **Trusted identities.** Every privilege derives from something the user cannot edit. The admin role comes from a JWT claim (`app_metadata.role`) that only the service role can set. Customer and Waste Manager roles come from a server-managed `account_links` row. `user_metadata`, which users can edit, is never read for authorization.
2. **Legacy-record preservation.** Phase 1 and 2 already hold real customer and collector rows with no login. Phase 4 must not rewrite, delete, or backfill them. People attach a login to an existing record through a **claim flow**. The migration contains no `UPDATE`, `DELETE`, `DROP TABLE/COLUMN`, `RENAME`, or `TRUNCATE`.
3. **Smallest secure architecture.** One mapping table, a handful of `SECURITY DEFINER` helpers, server-side loaders for portal data, one shared request-creation function, and no new third-party service. Where a feature could be built two ways, the version with fewer moving parts and fewer places to get authorization wrong won.

---

## WHAT was built (features)

### Customer portal (`/customer/...`)

Dashboard, request list and detail (`/customer/requests`, `/customer/requests/[id]`), a signed-in request form (`/customer/request-pickup`), notifications, and profile. Requests created here carry the customer's `customer_id`. A customer can cancel their own request while it is still cancellable.

### Waste Manager portal (`/waste-manager/...`)

Dashboard, **available requests** (`/waste-manager/available`), jobs list and detail (`/waste-manager/jobs`), notifications, and profile. Actions: accept, decline, mark en route, mark completed. Only an **Active** (approved) Waste Manager can see or accept open requests.

### Claim and activation flows (`/claim`)

Existing customers and collectors attach a login to their legacy record in one of two ways (details under [Claim flow](#claim-flow)):

- **Verified-email claim**, with an explicit confirmation step.
- **Admin-issued claim code**, hashed, single use, valid for 72 hours. This covers records that have no usable email.

### Registration and role-aware login

- `/register/customer`, `/register/collector`, and `/register/account` create the registration record and the Auth account.
- `/login` signs in any role and redirects to that role's home. `/admin/login` remains for the admin. A signed-in user whose role is unknown lands on `/account/no-role`.

### Account recovery

`/forgot-password` and `/reset-password` use Supabase Auth's recovery email.

### Notifications

Persistent in-app notifications with read state, shown on each portal and as an unread count. Customers are notified when their request is accepted, goes en route, is completed, or is cancelled. Eligible Active Waste Managers are notified when a new matching request becomes available.

### Admin additions

- **Account state** on customer and collector detail pages (linked or unlinked).
- **Claim-code issuance** from those pages (`POST /api/admin/customers/[id]/claim-code` and `/api/admin/collectors/[id]/claim-code`). Issuing a new code invalidates outstanding ones for the same record. The plaintext is shown once.
- **Activity log actor** columns, so portal actions show who acted and in what role.
- Admin updates of customers and collectors now work through the session client (see [the latent Phase 2 defect](#the-latent-phase-2-defect)).

---

## HOW it was built (architecture)

### Roles

| Role | Where it comes from |
| --- | --- |
| Admin | `app_metadata.role = 'admin'` in the JWT. Set only by an operator with the service role key (`scripts/set-admin-role.ts`). |
| Customer | A row in `account_links` with `role = 'CUSTOMER'` and a `customer_id`. |
| Waste Manager | A row in `account_links` with `role = 'WASTE_MANAGER'` and a `collector_id`. |

There is deliberately **no fallback** that treats "any authenticated user" as admin. That Phase 2 posture ends here.

### `account_links` instead of `auth_user_id` columns

The alternative was an `auth_user_id` column on `customers` and on `collectors`. A single mapping table was chosen because:

- **One identity, one role, one record** is enforced structurally. `auth_user_id` is `UNIQUE`; `customer_id` and `collector_id` are each `UNIQUE`; and a `CHECK` (`account_links_one_target_only`) requires exactly one target that matches the role. Two columns on two tables cannot express "this user is not also linked on the other table" without cross-table triggers.
- **The legacy tables stay untouched.** No new column or constraint lands on `customers` or `collectors`, which are anon-insertable public tables.
- **A link is a privilege grant**, so it lives in one table with no write policy for any non-service role. Auditing "who can act as whom" is one `SELECT`.

### Session context and guards

- `getSessionContext()` (`src/lib/auth/session-context.ts`) verifies the user with Supabase (`getUser()`, not the raw cookie), derives the role (`derive-role.ts`), and for non-admins loads the `account_links` row. It returns user id, role, and linked record id.
- `requireRole(...roles)` throws an `AuthError` (`UNAUTHENTICATED` or `FORBIDDEN`). `guardApi(...roles)` is the API-route form and returns the context or a ready response (`src/lib/auth/guard.ts`).
- Status codes: **401** no session, **403** wrong role, **404** resource missing **or not owned** (identical body, so existence never leaks).
- Server actions take the user, customer, and collector ids only from this context, never from request input.

### Middleware versus server layouts

The two layers have different jobs:

- **Middleware** (`src/middleware.ts`, Edge runtime) does shallow work only: refresh the session cookie, redirect unauthenticated visitors to the area's login, require the admin claim under `/admin`, and keep an admin out of the customer and Waste Manager areas. It cannot query `account_links`, so it cannot tell a Customer from a Waste Manager.
- **Server layouts and API guards** do the real check. Portal layouts call `getSessionContext`/`requireRole` and redirect a user to their own dashboard if they are in the wrong area. Admin pages use an admin guard. API routes use `guardApi`.

If middleware were bypassed, the server layers still deny access.

### RLS replacement

Before Phase 4, every admin-facing policy was `authenticated USING (true)`: any signed-in user was effectively admin. Migration `004` replaces those policies with role-scoped ones built on five helper functions:

`is_admin()`, `current_customer_id()`, `current_collector_id()`, `current_collector_is_active()`, `current_collector_service_areas()`.

The helpers are `SECURITY DEFINER` so that policies on `customers` and `collectors` can read `account_links` without re-entering its own RLS (which would recurse). Each one pins `search_path = public, pg_temp`, schema-qualifies its references, takes no arguments (identity comes only from `auth.uid()` and `auth.jwt()`), and has `EXECUTE` revoked from `PUBLIC` and `anon`.

The anon `INSERT` policies on `customers` and `collectors` and every `service_role` policy are unchanged.

### Documented deviation: no direct read on `collection_requests` for customers and Waste Managers

A natural design is a row-scoped `SELECT` policy: "a customer sees rows where `customer_id` is theirs", "a Waste Manager sees their jobs plus the open pool for their areas". This was **not** done, because **RLS restricts rows, not columns**. Such a policy would let a browser JWT read every column of its rows, including admin-only `internal_notes` and the secret `tracking_token`. For the open pool it would also let a collector read customer name, phone, and address before accepting anything.

Instead, customers and Waste Managers have **no policy at all** on `collection_requests`. Portal reads run in **server-side loaders using the service client**, scoped by the server-derived `customer_id` or `collector_id`, with an **explicit column list** per view (for example `AVAILABLE_REQUEST_COLUMNS` for the open pool). All writes also go through service-role server actions. The cost: portal data access depends on server code being correct, which is why those loaders are covered by the authorization sweep described under [Testing](#testing).

### Grant tightening

Supabase grants `anon` and `authenticated` the full privilege set on every public table by default, and RLS does not govern `TRUNCATE`, `REFERENCES`, or `TRIGGER`. Section 4 of the migration revokes everything from `anon` and `authenticated` on the affected tables and re-grants only what the policies use:

- `anon`: `INSERT` on `customers` and `collectors` (public registration).
- `authenticated`: `SELECT, UPDATE` on `customers`, `collectors`, `collection_requests`; `SELECT` on `activity_log` and `account_links`; `SELECT` plus `UPDATE (read_at)` only on `notifications`.
- `service_role`: all privileges.
- `login_attempts`, `claim_codes`, `collection_request_responses`: no access for `anon` or `authenticated`.

### Concurrency-safe acceptance

Acceptance is two guarded single-statement `UPDATE`s. The guard lives in the `WHERE` clause, so two concurrent accepters race at the database: one matches the row, the other matches zero rows and gets the generic "request unavailable" result.

Admin-assigned request, accepted by the assigned collector:

```ts
.update({ status: 'ACCEPTED', accepted_at: now })
.eq('id', requestId)
.eq('collector_id', collectorId)
.eq('status', 'ASSIGNED')
.select('id').maybeSingle();
```

Open-pool request, accepted by an eligible Active Waste Manager:

```ts
.update({ collector_id: collectorId, status: 'ACCEPTED', assigned_at: now, accepted_at: now })
.eq('id', requestId)
.is('collector_id', null)
.in('status', ['PENDING', 'UNDER_REVIEW'])
.select('id').maybeSingle();
```

Eligibility (collector is Active, request LGA is in the collector's service areas, waste type matches, collector has not declined) is checked server-side first, using the shared pure predicates in `src/lib/utils/eligibility.ts` and `accept-predicates.ts`. These acceptance transitions are intentionally outside the Phase 3 `ALLOWED_TRANSITIONS` table.

### Decline history

A decline inserts a row into `collection_request_responses` (`UNIQUE (request_id, collector_id)`, `decision = 'DECLINED'`) and **never modifies `collection_requests`**. A repeat decline is an idempotent success. A declined request disappears from that collector's available list but stays open for others. Admin-assigned (`ASSIGNED`) requests cannot be declined in Phase 4.

### Notifications

The `notifications` table stores `recipient_user_id`, `type`, `title`, `message`, an optional `request_id`, and `read_at` (null means unread). Rows are written only by server code using the service role. A user can `SELECT` their own rows and update **only** the `read_at` column (row scope by policy, column scope by a column-level `GRANT`).

Customer types: `request_accepted`, `request_en_route`, `request_completed`, `request_cancelled`. Waste Manager type: `new_eligible_request`.

When a request becomes available, the fan-out goes to eligible Active Waste Managers. The cap is **50** (`NOTIFICATION_FANOUT_CAP`); if more than 50 are eligible, the fan-out is skipped rather than truncated. Notification creation is best effort and never fails the action that triggered it.

### Activity-log actor columns

`activity_log` gains nullable `actor_user_id` (FK to `auth.users`) and `actor_role` (`ADMIN`, `CUSTOMER`, or `WASTE_MANAGER`). Existing rows keep `NULL`, since no actor was ever recorded for them. New action types include `request_accepted_by_waste_manager` and `request_declined_by_waste_manager`.

### Claim flow

A claim attaches a login to a legacy record by inserting one `account_links` row. Two routes exist:

1. **Verified email.** A signed-in user whose Auth email is verified is matched server-side against unclaimed records with that email. If exactly one matches, the user is shown it and must **explicitly confirm**. The server re-derives the match at confirmation time and links only if it is still the single unclaimed record the user was shown. No match, an ambiguous match, or an already-linked record never links.
2. **Admin-issued claim code** (Admin-assisted activation, and the **no-email path**). The admin issues a code for one customer or collector record from the admin UI. The code is random, **valid for 72 hours, single use**, and only its **sha256 hex digest** is stored in `claim_codes`; the plaintext is shown to the admin once. The user enters it at `/claim` while signed in. Issuing a new code invalidates earlier unused ones for that record.

### `Self_Service_Switch` (default off)

The environment variable `SELF_SERVICE_ENABLED` gates customer and Waste Manager **sign-up and claim**. It defaults to **off** and only the exact value `true` turns it on. When off, registration and claim pages 404 and gated server actions return a generic "not available yet" message. It does not block the admin, and it is read on every call, so flipping it is a deployment-environment change, not a migration.

### Shared request-creation function

The public form (Phase 3), the Customer portal form, and the admin path all call one function, `src/lib/requests/create-request.ts`. It validates, generates the request number and tracking token, inserts with the service client, records activity, and triggers the best-effort Waste Manager fan-out. The only difference between callers is whether `customer_id` is set from the verified session. This keeps validation and privileged-column handling in one place.

---

## RLS policy matrix

`—` means no policy exists, so access is denied. `service_role` bypasses RLS and has all privileges on every table below. Tables not listed (`login_attempts`) are service-role only.

| Table | anon | Customer | Waste Manager | Admin |
| --- | --- | --- | --- | --- |
| `customers` | INSERT | SELECT own record | — | SELECT, UPDATE |
| `collectors` | INSERT | — | SELECT own record | SELECT, UPDATE |
| `collection_requests` | — | — (server loaders) | — (server loaders) | SELECT, UPDATE |
| `collection_request_responses` | — | — | — (server writes) | — (service only) |
| `account_links` | — | SELECT own link | SELECT own link | SELECT |
| `claim_codes` | — | — | — | — (service only) |
| `notifications` | — | SELECT own; UPDATE `read_at` only | SELECT own; UPDATE `read_at` only | SELECT own; UPDATE `read_at` only (no special admin policy) |
| `activity_log` | — | — | — | SELECT |

Notes:

- "Admin" means `is_admin()`: the verified `app_metadata.role = 'admin'` claim.
- Admin work that goes through the service client (assign, status changes, claim-code issuance, exports) is not governed by these policies.
- `INSERT` and `DELETE` have no policy for `authenticated` on any table. Writes by non-admins happen only in server actions using the service role.

---

## Free-tier notes

- **Supabase built-in email is not usable for real signups.** On the free plan it sends only to addresses of team members on the project and is limited to about 2 emails per hour. Verification and recovery emails to real customers would silently not arrive. A **custom SMTP provider (for example Resend or Brevo) must be configured before `SELF_SERVICE_ENABLED` is turned on.** Leave the switch off until a verification email has reached a non-team address.
- **No branching.** The free plan has no database branching, and the account has no spare project for staging. Migration `004` was instead rehearsed on a throwaway local Postgres 17 container (see [Testing](#testing)), then production will be backed up, migrated in a single transaction, and verified.

---

## Testing

Stack: vitest, fast-check, and @testing-library/react, as in earlier phases.

Results at the last checkpoint:

- **Without a database:** 1118 passed, 193 skipped. The skipped tests are the DB-backed suites.
- **With the local throwaway Postgres:** 190 RLS tests.

What is covered:

- **RLS suites** (`tests/rls/`): `rls-admin`, `rls-customer`, `rls-waste-manager`, and `rls-anon-service-grants` check allowed and denied operations per role against every table, including the regression that an admin `UPDATE` of one `customers` row and one `collectors` row now changes exactly one row.
- **Migration rehearsal** (`migration-rehearsal.test.ts`): applies 001 to 004 in order on a fresh database and applies 004 a second time to prove idempotency.
- **Concurrency** (`accept-concurrency.test.ts`): includes **real-Postgres parallel sessions** racing to accept the same request. Exactly one wins, and the others match zero rows.
- **Route audit:** every API route and server action must be classified by the guard it uses, so a new unguarded route fails the test.
- **Authorization sweep:** exercises the server loaders and actions as each role (and as no role) to confirm the 401, 403, and 404 behavior and that a user cannot reach another user's data.
- **Pure-module unit and property tests:** role derivation, route protection, claim-code hashing and expiry, eligibility, acceptance predicates, notification fan-out cap, and the validators.
- **Safety gate** (`safety-gate.test.ts`, `helpers.ts`): the RLS harness refuses to run unless the target is a local, labelled, throwaway container. It never reads `.env*` or `.db.local`.

Run the RLS suites locally:

```bash
tests/rls/harness.sh up        # throwaway Postgres 17 in Docker, applies 001-004
source ~/.nvm/nvm.sh && nvm use 22 && \
RLS_TEST_DATABASE_URL=postgresql://postgres:rls_test_only@127.0.0.1:54329/cleancall_rls_test \
  npx vitest run tests/rls
tests/rls/harness.sh down      # delete the container
```

Without `RLS_TEST_DATABASE_URL`, the database suites are skipped. The harness is a stand-in for Supabase, not Supabase itself (see `tests/rls/README.md` for the known differences, such as the role used to connect and the owner of the `SECURITY DEFINER` functions).

---

## Operator checklist (production release)

> **NOT YET DONE.** Every step below needs explicit human approval and is to be run by an operator. Automated tools must not run any of it. Do the steps **in this order** (see [Release order and why](#release-order-and-why)).

**1. Configure custom SMTP.** In the Supabase dashboard, set the provider credentials and sender address and raise the Auth email rate limit. Keep `SELF_SERVICE_ENABLED` unset or `false`. Send a test verification email and confirm it reaches a non-team address.

**2. Set the admin claim.** Provide `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the shell (never as arguments), then run the dry run first and the write second:

```bash
set -a; source <env-file>; set +a
node --experimental-strip-types scripts/set-admin-role.ts --email <admin-email>           # dry run
node --experimental-strip-types scripts/set-admin-role.ts --email <admin-email> --apply   # writes
```

The script refuses if zero or more than one user matches, merges into existing `app_metadata`, and prints the before and after values without printing keys.

**3. Admin signs out and signs in.** The role claim lives in the JWT, so the existing session does not have it until a new one is issued. Confirm the admin can open `/admin/dashboard` after signing back in. Do not continue until this works.

**4. Back up production.** Use the session-pooler connection string (`aws-0-<region>.pooler.supabase.com:5432`, user `postgres.<ref>`) stored as `PROD_DB_URL` in the gitignored `.db.local`, and the `postgres:17` image to match the server version:

```bash
docker run --rm -e PGURL="$PROD_DB_URL" postgres:17 \
  sh -c 'pg_dump "$PGURL" --no-owner --no-privileges' \
  > backups/prod_backup_<ts>.pre_phase4.dump.sql
```

Record row counts of `customers`, `collectors`, `collection_requests`, `activity_log`, and `login_attempts` before the migration.

**5. Apply migration 004 in a single transaction.**

```bash
psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/004_phase4_auth_self_service.sql
```

The file has no `BEGIN`/`COMMIT` of its own; `--single-transaction` makes it all-or-nothing.

**6. Verify.**

- Four new tables exist: `account_links`, `claim_codes`, `collection_request_responses`, `notifications`. `activity_log` has `actor_user_id` and `actor_role`.
- `pg_policies` shows the role-scoped policies from the [matrix](#rls-policy-matrix) and no remaining `authenticated USING (true)` policy on the replaced tables. `collection_requests` has only admin and service policies.
- Row counts from step 4 are unchanged.
- Apply `004` a second time and confirm it succeeds with no error.

**7. Admin status-change smoke test.** In the admin UI, change the status of one customer and one collector (and change it back). Before this migration, those updates matched zero rows (see [the latent defect](#the-latent-phase-2-defect)), so success here confirms the new admin `UPDATE` policies work with the admin's real JWT.

**8. Deploy the code** (Vercel), with `SELF_SERVICE_ENABLED` still off. Confirm the admin area, the public request form, and token tracking still work.

**9. Enable self-service.** Set `SELF_SERVICE_ENABLED=true` in the deployment environment and redeploy if your host requires it. Confirm that the registration and claim pages appear and that a test customer can sign up, verify the email, and reach `/customer/dashboard`.

**10. Know the break-glass procedure.** If the admin is locked out (for example the claim was lost or never refreshed), run from a trusted terminal:

```bash
node --experimental-strip-types scripts/break-glass-admin-access.ts diagnose <admin-email>
node --experimental-strip-types scripts/break-glass-admin-access.ts restore <admin-email> --confirm
```

`diagnose` is read-only and reports the user id, provider, whether the admin claim is present, whether an `account_links` row exists, and the last sign-in. `restore` merges the admin claim into `app_metadata`, needs `--confirm`, and refuses if zero or several users match or the user already has an `account_links` row. The user must sign out and in afterward for the new claim to appear in the JWT. `diagnose` also works as a pre-deploy gate before step 8.

### The latent Phase 2 defect

Phase 2's admin PATCH routes update `customers` and `collectors` through the session client, but those tables had no `authenticated` `UPDATE` policy. Postgres returns zero rows and no error in that case, so status changes silently did nothing. Migration `004` adds `Admin update customers` and `Admin update collectors`, and the RLS suites assert exactly one row changes.

---

## Release order and why

The order is **claim, then migrate, then deploy**:

1. Configure SMTP.
2. Set the admin `app_metadata` claim and have the admin sign out and in.
3. Back up, then apply migration `004`.
4. Deploy the code.
5. Enable `SELF_SERVICE_ENABLED`.

The reason is that Phase 4 code and policies identify the admin **only** through the JWT claim. If the code (or the new policies) go live before the claim is set, the admin is treated as an ordinary signed-in user and is **locked out** of the admin area and every admin API. Setting the claim first is harmless: the old code ignores it. The migration goes before the code because the new code expects the new tables and columns; the old code keeps working against the migrated schema because the migration only adds structure.

---

## Rollback

The migration is additive, so rollback is structural. Choose one.

**A) Reverse SQL** for the new objects (run in a transaction):

```sql
BEGIN;

-- Policies added or replaced by 004 (new tables lose theirs when dropped)
DROP POLICY IF EXISTS "Admin update customers"            ON customers;
DROP POLICY IF EXISTS "Customer select own record"        ON customers;
DROP POLICY IF EXISTS "Admin update collectors"           ON collectors;
DROP POLICY IF EXISTS "Collector select own record"       ON collectors;

-- Restore the pre-004 policies (the Phase 2 and 3 posture: authenticated USING (true))
DROP POLICY IF EXISTS "Admin select customers"    ON customers;
CREATE POLICY "Admin select customers"    ON customers
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admin select collectors"   ON collectors;
CREATE POLICY "Admin select collectors"   ON collectors
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admin select requests"     ON collection_requests;
CREATE POLICY "Admin select requests"     ON collection_requests
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admin update requests"     ON collection_requests;
CREATE POLICY "Admin update requests"     ON collection_requests
    FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Admin select activity_log" ON activity_log;
CREATE POLICY "Admin select activity_log" ON activity_log
    FOR SELECT TO authenticated USING (true);

-- New tables (cascades their indexes, constraints, and policies)
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS collection_request_responses;
DROP TABLE IF EXISTS claim_codes;
DROP TABLE IF EXISTS account_links;

-- New activity_log columns and index
DROP INDEX IF EXISTS idx_activity_log_actor_user;
ALTER TABLE activity_log DROP COLUMN IF EXISTS actor_role;
ALTER TABLE activity_log DROP COLUMN IF EXISTS actor_user_id;

-- Helper functions
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.current_customer_id();
DROP FUNCTION IF EXISTS public.current_collector_id();
DROP FUNCTION IF EXISTS public.current_collector_is_active();
DROP FUNCTION IF EXISTS public.current_collector_service_areas();

COMMIT;
```

Order matters: the policies that call the helpers are dropped or replaced before the functions are dropped.

> **Do NOT drop `set_updated_at()`.** It is shared with the triggers on `customers`, `collectors`, and `collection_requests`. It is not part of migration `004`, and dropping it breaks earlier phases.

Grants are not reversed by the SQL above. After rollback, re-check `anon` and `authenticated` privileges against your expectations. The tightened grants are a strict subset of what the old policies used, so leaving them in place is safe. Before running this rollback, confirm the exact pre-004 policy definitions against the dump taken in step 4 (`pg_policies`), and prefer option B if they differ.

**B) Restore from the `pg_dump`** taken in step 4. This returns the schema and data to the pre-004 state. Anything written after the migration (new accounts, notifications, requests created in the portals) is lost, so use it only if no valuable post-migration data exists.

**Code and switch rollback.** Set `SELF_SERVICE_ENABLED=false` first: it stops new registrations and claims without a deploy of code or schema. Redeploying the previous code is safe against the migrated schema, **but only if the admin claim stays set**, because the old code does not read it and the new policies require it. If the admin is locked out at any point, use the break-glass script.

---

## Known limitations and follow-ups

- **Reassignment is still deferred.** Once a Waste Manager accepts a request, the admin cannot reassign it through the UI. Declined and unaccepted requests stay open as described above.
- **Admin dispute notifications reuse the nearest type.** There is no dedicated notification type for an admin-raised dispute; the closest existing type is used.
- **A non-admin who signs in at `/admin/login` is bounced.** The guards redirect them away from the admin area; they should use `/login`. The admin login page does not guide them there.
- **Lint configuration.** `npm run lint` uses `next lint`, and the ESLint setup has not been revisited in this phase. Treat lint output as advisory until that is cleaned up.
- **Fan-out above 50 is skipped, not truncated.** If more than 50 Waste Managers are eligible for one request, none are notified; they still see the request on their available list.
- **Row-scoped direct reads were rejected on purpose.** If a future feature needs browser-side realtime reads of `collection_requests`, it needs a column-limited view or function, not a base-table policy.

---

## Security reminders

- **Rotate the Supabase database password and clear `.db.local`.** A live credential was used for the Phase 2 migration, and this is still outstanding. Do it before using a connection string for the Phase 4 backup, or immediately after.
- Never commit `.db.local`, `.env.local`, or the files under `backups/`. Treat dumps as sensitive: they contain customer contact details.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS. It must exist only in the server environment and in an operator's shell for the two scripts, never in client code, logs, or script arguments.
- The RLS test harness refuses any database that is not the local throwaway container. Do not point it at production.
