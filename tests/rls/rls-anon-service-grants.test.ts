/**
 * RLS tests (Phase 4, task 7.7): anon, service_role, unlinked authenticated
 * users, and privilege-level grants.
 *
 * Validates: Requirements 24.6, 24.9, 1.4, 5.1, 33.7
 *
 * Runs against a scratch database inside the throwaway harness container.
 * Skipped unless RLS_TEST_DATABASE_URL is set.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FIX,
  MIGRATION_FILES,
  admin,
  applyMigration,
  asRole,
  createFreshDatabase,
  dropDatabase,
  hasRlsDb,
  lit,
  seedFixtures,
  userClaims,
  userMetadataAdminClaims,
  type JwtClaims,
  type RoleResult,
} from "./helpers";

const TABLES = [
  "customers",
  "collectors",
  "collection_requests",
  "activity_log",
  "login_attempts",
  "account_links",
  "claim_codes",
  "collection_request_responses",
  "notifications",
] as const;
const NEW_TABLES = ["account_links", "claim_codes", "collection_request_responses", "notifications"] as const;
const HELPER_FUNCTIONS = [
  "is_admin",
  "current_customer_id",
  "current_collector_id",
  "current_collector_is_active",
  "current_collector_service_areas",
] as const;

const validCustomer = (phone: string) =>
  `INSERT INTO customers (full_name, phone, address, lga, category, disposal_method, collection_frequency)
   VALUES ('Anon Person', ${lit(phone)}, '9 Test Street', 'Ado-Ekiti', 'Household', 'Burning', 'Weekly')`;
const validCollector = (phone: string) =>
  `INSERT INTO collectors (business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation)
   VALUES ('Anon Haulers', 'Zed', ${lit(phone)}, 'anon@test.local', '9 Depot Rd', ARRAY['Ado-Ekiti'], ARRAY['HOUSEHOLD'], 2, 1, 1)`;

const denied = (r: RoleResult) => /permission denied/i.test(r.error ?? "");
const policyViolation = (r: RoleResult) => /row-level security/i.test(r.error ?? "");
const count = (r: RoleResult) => Number(r.rows[0]?.[0]);

describe.skipIf(!hasRlsDb)("RLS: anon, service_role, unlinked authenticated, grants", () => {
  let db: string;

  const as = (role: "anon" | "authenticated" | "service_role", claims: JwtClaims, sql: string) =>
    asRole(role, claims, sql, { database: db });
  const q = (sql: string) => admin(sql, db);

  beforeAll(() => {
    db = createFreshDatabase("anon_service_grants");
    for (const f of MIGRATION_FILES) applyMigration(db, f);
    seedFixtures(db);
  });

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  describe("anon", () => {
    it("can still INSERT a valid customer and collector (public registration)", () => {
      const c = as("anon", null, validCustomer("08099990001"));
      expect(c.error).toBeUndefined();
      expect(c.rowCount).toBe(1);
      const k = as("anon", null, validCollector("08099990002"));
      expect(k.error).toBeUndefined();
      expect(k.rowCount).toBe(1);
    });

    it("still violates CHECK constraints on invalid rows", () => {
      const badPhone = as("anon", null, validCustomer("12345"));
      expect(badPhone.error).toMatch(/violates check constraint/i);
      const badCategory = as(
        "anon",
        null,
        validCustomer("08099990003").replace("'Household'", "'Spaceship'")
      );
      expect(badCategory.error).toMatch(/violates check constraint/i);
      const badStaff = as("anon", null, validCollector("08099990004").replace(", 2, 1, 1)", ", 0, 1, 1)"));
      expect(badStaff.error).toMatch(/violates check constraint/i);
    });

    it("cannot INSERT RETURNING (no SELECT) on customers or collectors", () => {
      expect(denied(as("anon", null, `${validCustomer("08099990005")} RETURNING id`))).toBe(true);
      expect(denied(as("anon", null, `${validCollector("08099990006")} RETURNING id`))).toBe(true);
    });

    for (const t of TABLES) {
      it(`has no SELECT/UPDATE/DELETE on ${t}`, () => {
        expect(denied(as("anon", null, `SELECT count(*) FROM ${t}`))).toBe(true);
        expect(denied(as("anon", null, `UPDATE ${t} SET ${t === "login_attempts" ? "email = email" : "id = id"}`))).toBe(true);
        expect(denied(as("anon", null, `DELETE FROM ${t}`))).toBe(true);
      });
    }

    for (const t of ["collection_requests", "activity_log", "login_attempts", ...NEW_TABLES]) {
      it(`cannot INSERT into ${t}`, () => {
        expect(denied(as("anon", null, `INSERT INTO ${t} DEFAULT VALUES`))).toBe(true);
      });
    }

    it("is not an admin even when sending an admin claim", () => {
      const r = as("anon", { role: "anon", app_metadata: { role: "admin" } }, "SELECT count(*) FROM customers");
      expect(denied(r)).toBe(true);
    });

    it("did not leak rows into the database from rolled-back inserts", () => {
      expect(q("SELECT count(*) FROM customers WHERE phone LIKE '0809999%'").rows[0][0]).toBe("0");
    });
  });

  describe("service_role", () => {
    for (const t of TABLES) {
      it(`can SELECT from ${t}`, () => {
        const r = as("service_role", null, `SELECT count(*) FROM ${t}`);
        expect(r.error).toBeUndefined();
        expect(count(r)).toBeGreaterThan(0);
      });
    }

    it("can INSERT into activity_log, including the Phase 4 actor columns", () => {
      const r = as(
        "service_role",
        null,
        `INSERT INTO activity_log (action_type, description, actor_user_id, actor_role)
         VALUES ('SVC_TEST', 'service insert', ${lit(FIX.users.admin)}, 'ADMIN')`
      );
      expect(r.error).toBeUndefined();
      expect(r.rowCount).toBe(1);
    });

    it("can write the new tables", () => {
      const ins = (sql: string) => {
        const r = as("service_role", null, sql);
        expect(r.error).toBeUndefined();
        expect(r.rowCount).toBe(1);
      };
      ins(
        `INSERT INTO notifications (recipient_user_id, type, title, message)
         VALUES (${lit(FIX.users.customer1)}, 'T', 'title', 'msg')`
      );
      ins(
        `INSERT INTO claim_codes (record_kind, customer_id, code_hash, expires_at)
         VALUES ('CUSTOMER', ${lit(FIX.customers.c1)}, repeat('c', 64), now() + interval '1 hour')`
      );
      ins(
        `INSERT INTO collection_request_responses (request_id, collector_id, decision)
         VALUES (${lit(FIX.requests.pending)}, ${lit(FIX.collectors.pending)}, 'DECLINED')`
      );
      ins(
        `INSERT INTO account_links (auth_user_id, role, customer_id)
         VALUES (${lit(FIX.users.unlinked)}, 'CUSTOMER', ${lit(FIX.customers.legacy)})`
      );
    });

    it("can UPDATE and DELETE on collection_requests, customers and login_attempts", () => {
      const u = as("service_role", null, `UPDATE collection_requests SET internal_notes = 'x'`);
      expect(u.error).toBeUndefined();
      expect(u.rowCount).toBeGreaterThan(0);
      const u2 = as("service_role", null, `UPDATE customers SET full_name = 'Renamed'`);
      expect(u2.error).toBeUndefined();
      expect(u2.rowCount).toBe(3);
      const d = as("service_role", null, `DELETE FROM login_attempts`);
      expect(d.error).toBeUndefined();
      expect(d.rowCount).toBe(1);
    });

    it("can execute the helper functions", () => {
      for (const fn of HELPER_FUNCTIONS) {
        expect(as("service_role", null, `SELECT public.${fn}()`).error).toBeUndefined();
      }
    });
  });

  describe("authenticated user with no account link and no admin claim", () => {
    const unlinked = () => userClaims(FIX.users.unlinked);

    for (const t of ["customers", "collectors", "collection_requests", "activity_log", "account_links", "notifications"]) {
      it(`reads zero rows from ${t}`, () => {
        const r = as("authenticated", unlinked(), `SELECT count(*) FROM ${t}`);
        expect(r.error).toBeUndefined();
        expect(count(r)).toBe(0);
      });
    }

    for (const t of ["login_attempts", "claim_codes", "collection_request_responses"]) {
      it(`has no privilege on ${t}`, () => {
        expect(denied(as("authenticated", unlinked(), `SELECT count(*) FROM ${t}`))).toBe(true);
      });
    }

    it("matches zero rows on UPDATE of customers, collectors, collection_requests", () => {
      for (const sql of [
        `UPDATE customers SET full_name = 'Hacked'`,
        `UPDATE collectors SET status = 'Active'`,
        `UPDATE collection_requests SET status = 'COMPLETED'`,
      ]) {
        const r = as("authenticated", unlinked(), sql);
        expect(r.error).toBeUndefined();
        expect(r.rowCount).toBe(0);
      }
    });

    it("cannot mark another user's notification read", () => {
      const r = as("authenticated", unlinked(), `UPDATE notifications SET read_at = now()`);
      expect(r.error).toBeUndefined();
      expect(r.rowCount).toBe(0);
    });

    it("cannot update notification columns other than read_at", () => {
      expect(denied(as("authenticated", unlinked(), `UPDATE notifications SET title = 'x'`))).toBe(true);
    });

    it("cannot INSERT or DELETE on any protected table", () => {
      for (const t of TABLES) {
        expect(denied(as("authenticated", unlinked(), `INSERT INTO ${t} DEFAULT VALUES`))).toBe(true);
        expect(denied(as("authenticated", unlinked(), `DELETE FROM ${t}`))).toBe(true);
      }
    });

    it("cannot create an account link for itself", () => {
      const r = as(
        "authenticated",
        unlinked(),
        `INSERT INTO account_links (auth_user_id, role, customer_id)
         VALUES (${lit(FIX.users.unlinked)}, 'CUSTOMER', ${lit(FIX.customers.c1)})`
      );
      expect(denied(r) || policyViolation(r)).toBe(true);
    });

    it("helper functions return empty/false/NULL for an unlinked user", () => {
      const r = as(
        "authenticated",
        unlinked(),
        `SELECT public.is_admin(), public.current_customer_id() IS NULL, public.current_collector_id() IS NULL,
                public.current_collector_is_active(), cardinality(public.current_collector_service_areas())`
      );
      expect(r.error).toBeUndefined();
      expect(r.rows[0]).toEqual(["f", "t", "t", "f", "0"]);
    });

    it("gains nothing from a user_metadata.role = 'admin' claim", () => {
      const claims = userMetadataAdminClaims(FIX.users.unlinked);
      for (const t of ["customers", "collectors", "collection_requests", "activity_log", "account_links"]) {
        expect(count(as("authenticated", claims, `SELECT count(*) FROM ${t}`))).toBe(0);
      }
      expect(as("authenticated", claims, `UPDATE customers SET full_name = 'x'`).rowCount).toBe(0);
    });

    it("authenticated JWT without a sub sees nothing", () => {
      const r = as("authenticated", { role: "authenticated" }, `SELECT count(*) FROM customers`);
      expect(count(r)).toBe(0);
    });
  });

  describe("grants and function hardening", () => {
    it("anon and authenticated hold no TRUNCATE, REFERENCES or TRIGGER on any public table (role_table_grants)", () => {
      const r = q(`
        SELECT grantee || ':' || table_name || ':' || privilege_type
        FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND grantee IN ('anon', 'authenticated')
          AND privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
        ORDER BY 1`);
      expect(r.rows.map((x) => x[0])).toEqual([]);
    });

    it("has_table_privilege agrees for every public table, including PUBLIC-inherited grants", () => {
      const r = q(`
        SELECT r.rolname || ':' || c.relname || ':' || p
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(rolname)
        CROSS JOIN (VALUES ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS pr(p)
        WHERE c.relkind IN ('r', 'p') AND has_table_privilege(r.rolname, c.oid, p)
        ORDER BY 1`);
      expect(r.rows.map((x) => x[0])).toEqual([]);
    });

    it("anon holds exactly INSERT on customers and collectors and nothing else on any public table", () => {
      const r = q(`
        SELECT table_name || ':' || privilege_type
        FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND grantee = 'anon'
        ORDER BY 1`);
      expect(r.rows.map((x) => x[0])).toEqual(["collectors:INSERT", "customers:INSERT"]);
      const cols = q(`
        SELECT count(*) FROM information_schema.column_privileges
        WHERE table_schema = 'public' AND grantee = 'anon' AND privilege_type <> 'INSERT'`);
      expect(cols.rows[0][0]).toBe("0");
    });

    it("authenticated has no INSERT or DELETE on any public table", () => {
      const r = q(`
        SELECT table_name || ':' || privilege_type
        FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND grantee = 'authenticated' AND privilege_type IN ('INSERT', 'DELETE')
        ORDER BY 1`);
      expect(r.rows.map((x) => x[0])).toEqual([]);
    });

    it("authenticated has no privilege on login_attempts, claim_codes, collection_request_responses", () => {
      const r = q(`
        SELECT count(*) FROM information_schema.role_table_grants
        WHERE table_schema = 'public' AND grantee = 'authenticated'
          AND table_name IN ('login_attempts', 'claim_codes', 'collection_request_responses')`);
      expect(r.rows[0][0]).toBe("0");
    });

    it("service_role holds ALL privileges on every protected table", () => {
      for (const t of TABLES) {
        for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
          expect(q(`SELECT has_table_privilege('service_role', 'public.${t}', ${lit(p)})`).rows[0][0]).toBe("t");
        }
      }
    });

    it("helper functions exist, are not executable by anon or PUBLIC, and are executable by authenticated and service_role", () => {
      for (const fn of HELPER_FUNCTIONS) {
        const sig = `public.${fn}()`;
        const r = q(`
          SELECT has_function_privilege('anon', ${lit(sig)}, 'EXECUTE'),
                 has_function_privilege('authenticated', ${lit(sig)}, 'EXECUTE'),
                 has_function_privilege('service_role', ${lit(sig)}, 'EXECUTE'),
                 EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                         WHERE p.oid = ${lit(sig)}::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'),
                 p.proacl IS NOT NULL
          FROM pg_proc p WHERE p.oid = ${lit(sig)}::regprocedure`);
        expect(r.rows[0], fn).toEqual(["f", "t", "t", "f", "t"]);
      }
    });

    it("anon calling a helper function is denied", () => {
      for (const fn of HELPER_FUNCTIONS) {
        expect(denied(as("anon", null, `SELECT public.${fn}()`)), fn).toBe(true);
      }
    });

    it("every SECURITY DEFINER function in public has a fixed search_path", () => {
      const r = q(`
        SELECT p.proname, coalesce(array_to_string(p.proconfig, ','), '')
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef
        ORDER BY 1`);
      expect(r.rows.map((x) => x[0]).sort()).toEqual([...HELPER_FUNCTIONS].sort());
      for (const [name, cfg] of r.rows) {
        expect(cfg, name!).toMatch(/search_path=public, pg_temp/);
      }
    });

    it("no SECURITY DEFINER function in public takes arguments", () => {
      const r = q(`
        SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.prosecdef AND p.pronargs > 0`);
      expect(r.rows[0][0]).toBe("0");
    });

    it("RLS is enabled on every protected table", () => {
      const r = q(`
        SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1`);
      expect(r.rows.map((x) => x[0])).toEqual([]);
    });
  });
});
