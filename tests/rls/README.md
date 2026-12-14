# RLS test harness (Phase 4)

Throwaway Postgres 17 in Docker, bound to `127.0.0.1:54329`, data in tmpfs. It is not Supabase, only a stand-in with the `auth` schema and API roles that migrations 001-004 and their RLS policies need.

```bash
tests/rls/harness.sh up       # start, wait, apply 001-004
tests/rls/harness.sh reset    # recreate from scratch
tests/rls/harness.sh down     # stop and delete everything
tests/rls/harness.sh status

source ~/.nvm/nvm.sh && nvm use 22 && \
RLS_TEST_DATABASE_URL=postgresql://postgres:rls_test_only@127.0.0.1:54329/cleancall_rls_test \
  npx vitest run tests/rls
```

Without `RLS_TEST_DATABASE_URL`, the database suites are skipped.

## Safety

`helpers.ts` refuses to run unless the URL is `127.0.0.1`/`localhost` with an explicit port other than 5432, database `cleancall_rls_test`, user `postgres`, and the container (`RLS_TEST_CONTAINER`, default `cleancall-rls-pg`) is running, labelled `cleancall.rls-harness=true`, publishes 5432 on 127.0.0.1 only, and the database has the `cleancall-rls-throwaway` marker comment. It never reads `.env*`, `.db.local` or any Supabase variable.

Each test file that mutates data should use its own scratch database (`createFreshDatabase("name")`, named `cleancall_rls_test_<name>`) so vitest's parallel files do not interfere.

## Known differences from Supabase

- `auth.users` has only `id, email, raw_app_meta_data, raw_user_meta_data, created_at`. `auth.uid()`, `auth.jwt()`, `auth.role()` read the `request.jwt.claims` setting, as PostgREST does.
- Roles are created by the stub: `anon`, `authenticated`, `service_role` (NOLOGIN, `service_role` BYPASSRLS) and `rls_login`, a non-superuser login role the tests `SET ROLE` from. Real Supabase uses `authenticator` for that.
- Default privileges on `public` grant ALL to the three API roles to imitate Supabase defaults. Real Supabase also grants on `storage`, `graphql`, `extensions` schemas and has other roles (`supabase_admin`, `dashboard_user`); none are modeled.
- Migration owner is `postgres` (superuser), so SECURITY DEFINER helper functions bypass RLS. In Supabase the owner is `postgres` with BYPASSRLS but not superuser.
- No PostgREST, so column privileges and RLS are checked in SQL only.
