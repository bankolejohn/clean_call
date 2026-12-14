/**
 * Safety gate + harness smoke tests.
 *
 * Validates: Requirements 23.10, 33.7
 *
 * The gate tests are pure (no database, always run). The smoke tests need the
 * throwaway container and are gated by RLS_TEST_DATABASE_URL.
 */
import { describe, it, expect, beforeAll } from "vitest";
import {
  hasRlsDb,
  parseRlsDatabaseUrl,
  isHarnessDatabaseName,
  asRole,
  admin,
  adminScalar,
  adminClaims,
  userClaims,
  userMetadataAdminClaims,
  seedFixtures,
  FIX,
} from "./helpers";

const GOOD = "postgresql://postgres:rls_test_only@127.0.0.1:54329/cleancall_rls_test";

describe("RLS harness safety gate (pure)", () => {
  it("accepts the local throwaway URL", () => {
    expect(parseRlsDatabaseUrl(GOOD)).toMatchObject({ host: "127.0.0.1", port: 54329, database: "cleancall_rls_test" });
    expect(parseRlsDatabaseUrl(GOOD.replace("127.0.0.1", "localhost")).host).toBe("localhost");
  });

  it.each([
    ["unset", undefined],
    ["garbage", "not a url"],
    ["non-postgres scheme", "https://127.0.0.1:54329/cleancall_rls_test"],
    ["remote host", "postgresql://postgres:x@db.abcdefgh.supabase.co:54329/cleancall_rls_test"],
    ["non-local ip", "postgresql://postgres:x@10.0.0.5:54329/cleancall_rls_test"],
    ["default port", "postgresql://postgres:x@127.0.0.1:5432/cleancall_rls_test"],
    ["no port", "postgresql://postgres:x@127.0.0.1/cleancall_rls_test"],
    ["other database", "postgresql://postgres:x@127.0.0.1:54329/postgres"],
    ["other user", "postgresql://admin:x@127.0.0.1:54329/cleancall_rls_test"],
  ])("refuses %s", (_name, url) => {
    expect(() => parseRlsDatabaseUrl(url as string | undefined)).toThrow();
  });

  it("refuses containers without the harness prefix", () => {
    expect(() => parseRlsDatabaseUrl(GOOD, "obs-postgres")).toThrow(/cleancall-rls-/);
    expect(() => parseRlsDatabaseUrl(GOOD, "cleancall-rls-pg; rm")).toThrow();
  });

  it("only allows the base database and its scratch suffixes", () => {
    expect(isHarnessDatabaseName("cleancall_rls_test")).toBe(true);
    expect(isHarnessDatabaseName("cleancall_rls_test_rehearsal")).toBe(true);
    expect(isHarnessDatabaseName("postgres")).toBe(false);
    expect(isHarnessDatabaseName("cleancall_rls_testx")).toBe(false);
    expect(isHarnessDatabaseName('cleancall_rls_test_a"; drop')).toBe(false);
  });
});

describe.skipIf(!hasRlsDb)("RLS harness smoke (ephemeral Postgres 17)", () => {
  beforeAll(() => {
    seedFixtures();
  }, 60_000);

  it("seeds fixtures through the superuser path", () => {
    expect(adminScalar("SELECT count(*) FROM collection_requests")).toBe("9");
    expect(adminScalar("SELECT count(DISTINCT status) FROM collection_requests")).toBe("8");
  });

  it("asRole applies role and JWT claims like PostgREST", () => {
    const own = asRole("authenticated", userClaims(FIX.users.customer1), "SELECT auth.uid()::text, public.is_admin()::text");
    expect(own.error).toBeUndefined();
    expect(own.rows).toEqual([[FIX.users.customer1, "false"]]);
    expect(asRole("authenticated", adminClaims(FIX.users.admin), "SELECT public.is_admin()::text").rows).toEqual([["true"]]);
    expect(asRole("authenticated", userMetadataAdminClaims(FIX.users.unlinked), "SELECT public.is_admin()::text").rows).toEqual([["false"]]);
    expect(asRole("authenticated", userClaims(FIX.users.customer1), "SELECT current_user::text").rows).toEqual([["authenticated"]]);
  });

  it("returns SQL errors instead of throwing and rolls back by default", () => {
    const denied = asRole("anon", null, "SELECT * FROM activity_log");
    expect(denied.error).toMatch(/permission denied/);
    asRole("service_role", null, "DELETE FROM notifications");
    expect(adminScalar("SELECT count(*) FROM notifications")).toBe("4");
    asRole("service_role", null, "DELETE FROM notifications WHERE read_at IS NOT NULL", { commit: true });
    expect(admin("SELECT 1").rows).toEqual([["1"]]);
  });

  it("the login role cannot bypass RLS or act as superuser", () => {
    expect(adminScalar("SELECT rolsuper::text || rolbypassrls::text FROM pg_roles WHERE rolname='rls_login'")).toBe("falsefalse");
    expect(adminScalar("SELECT rolbypassrls::text FROM pg_roles WHERE rolname='service_role'")).toBe("true");
  });
});
