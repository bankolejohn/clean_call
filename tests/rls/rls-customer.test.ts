/**
 * RLS tests for the CUSTOMER role against every table (Phase 4, task 7.5).
 * Requirements: 24.4, 24.6, 24.7, 33.7.
 *
 * Gated by RLS_TEST_DATABASE_URL (local throwaway container only). Uses its own
 * scratch database so it can run in parallel with other RLS test files.
 *
 * Deviation from the original matrix (design.md): a Customer has NO direct
 * SELECT on collection_requests (0 rows, including own requests); portal reads
 * are served by server-side loaders.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FIX,
  applyMigration,
  asRole,
  admin,
  adminScalar,
  createFreshDatabase,
  dropDatabase,
  hasRlsDb,
  lit,
  MIGRATION_FILES,
  seedFixtures,
  userClaims,
  userMetadataAdminClaims,
  type RoleResult,
} from "./helpers";

const U = FIX.users;
const C = FIX.customers;
const R = FIX.requests;
const N = FIX.notifications;

describe.skipIf(!hasRlsDb)("RLS: CUSTOMER role", () => {
  let db = "";

  beforeAll(() => {
    db = createFreshDatabase("customer");
    for (const f of MIGRATION_FILES) applyMigration(db, f);
    seedFixtures(db);
  });

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  const asCustomer = (sql: string, sub: string = U.customer1) =>
    asRole("authenticated", userClaims(sub), sql, { database: db });
  const ids = (r: RoleResult) => r.rows.map((x) => x[0]).sort();
  /** Statement either errors (no grant/policy violation) or touches zero rows. */
  const noEffect = (r: RoleResult) => {
    if (r.error) return true;
    return r.rowCount === 0;
  };

  describe("customers", () => {
    it("sees only its own row", () => {
      const r = asCustomer("SELECT id FROM customers");
      expect(r.error).toBeUndefined();
      expect(ids(r)).toEqual([C.c1]);
    });

    it("cannot see another customer or the legacy customer", () => {
      const r = asCustomer(`SELECT id FROM customers WHERE id IN (${lit(C.c2)}, ${lit(C.legacy)})`);
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([]);
    });

    it("cannot UPDATE its own row or any other row directly", () => {
      for (const target of [C.c1, C.c2, C.legacy]) {
        const r = asCustomer(`UPDATE customers SET full_name = 'Hacked' WHERE id = ${lit(target)}`);
        expect(noEffect(r), `update ${target}`).toBe(true);
      }
      expect(adminScalar(`SELECT count(*) FROM customers WHERE full_name = 'Hacked'`, db)).toBe("0");
    });

    it("cannot self-approve via a status change", () => {
      const r = asCustomer(`UPDATE customers SET status = 'Active' WHERE id = ${lit(C.c1)}`);
      expect(noEffect(r)).toBe(true);
    });

    it("cannot INSERT or DELETE customers", () => {
      const ins = asCustomer(
        `INSERT INTO customers (full_name, phone, address, lga, category, disposal_method, collection_frequency)
         VALUES ('X','0801','a','Ado-Ekiti','Household','Burning','Weekly')`
      );
      expect(ins.error).toBeDefined();
      const del = asCustomer(`DELETE FROM customers WHERE id = ${lit(C.c1)}`);
      expect(del.error).toBeDefined();
      expect(adminScalar(`SELECT count(*) FROM customers`, db)).toBe("3");
    });
  });

  describe("collectors", () => {
    it("sees no collectors (no Customer policy)", () => {
      const r = asCustomer("SELECT id FROM collectors");
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([]);
    });

    it("cannot UPDATE, INSERT or DELETE collectors", () => {
      expect(noEffect(asCustomer(`UPDATE collectors SET status = 'Active'`))).toBe(true);
      expect(
        asCustomer(
          `INSERT INTO collectors (business_name, contact_person, phone, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation)
           VALUES ('X','Y','0801','a',ARRAY['Oye'],ARRAY['HOUSEHOLD'],1,1,1)`
        ).error
      ).toBeDefined();
      expect(asCustomer(`DELETE FROM collectors`).error).toBeDefined();
    });
  });

  describe("collection_requests (documented deviation: no direct access)", () => {
    it("reads 0 rows, including its own requests", () => {
      const all = asCustomer("SELECT id FROM collection_requests");
      expect(all.error).toBeUndefined();
      expect(all.rows).toEqual([]);
      const own = asCustomer(`SELECT id FROM collection_requests WHERE customer_id = ${lit(C.c1)}`);
      expect(own.error).toBeUndefined();
      expect(own.rows).toEqual([]);
    });

    it("cannot read admin-only columns (internal_notes, tracking_token)", () => {
      const r = asCustomer("SELECT internal_notes, tracking_token FROM collection_requests");
      expect(r.rows).toEqual([]);
    });

    it("cannot INSERT", () => {
      const r = asCustomer(
        `INSERT INTO collection_requests (request_number, tracking_token, full_name, phone, customer_id, pickup_address, lga, waste_type, estimated_quantity, preferred_pickup_date, preferred_pickup_time, status)
         VALUES ('CR-X','tok-x','n','0801',${lit(C.c1)},'a','Ado-Ekiti','HOUSEHOLD','1',CURRENT_DATE,'Morning','PENDING')`
      );
      expect(r.error).toBeDefined();
    });

    it("cannot UPDATE own request (status, collector, approval fields) or another's", () => {
      for (const sql of [
        `UPDATE collection_requests SET status = 'COMPLETED' WHERE id = ${lit(R.pending)}`,
        `UPDATE collection_requests SET status = 'CANCELLED' WHERE customer_id = ${lit(C.c1)}`,
        `UPDATE collection_requests SET collector_id = ${lit(FIX.collectors.active)} WHERE id = ${lit(R.pending)}`,
        `UPDATE collection_requests SET internal_notes = 'x'`,
        `UPDATE collection_requests SET status = 'COMPLETED' WHERE id = ${lit(R.accepted)}`,
      ]) {
        expect(noEffect(asCustomer(sql)), sql).toBe(true);
      }
      expect(adminScalar(`SELECT status FROM collection_requests WHERE id = ${lit(R.pending)}`, db)).toBe("PENDING");
      expect(adminScalar(`SELECT count(*) FROM collection_requests WHERE internal_notes = 'x'`, db)).toBe("0");
    });

    it("cannot DELETE", () => {
      expect(asCustomer(`DELETE FROM collection_requests WHERE customer_id = ${lit(C.c1)}`).error).toBeDefined();
      expect(adminScalar(`SELECT count(*) FROM collection_requests`, db)).toBe("9");
    });
  });

  describe("tables with no Customer access", () => {
    for (const table of ["activity_log", "login_attempts", "claim_codes", "collection_request_responses"]) {
      it(`${table}: no SELECT, INSERT, UPDATE or DELETE`, () => {
        const sel = asCustomer(`SELECT * FROM ${table}`);
        expect(sel.error ?? "", table).toMatch(/permission denied|^$/);
        expect(sel.rows).toEqual([]);
        expect(asCustomer(`DELETE FROM ${table}`).error).toBeDefined();
        expect(asCustomer(`UPDATE ${table} SET id = id`).error).toBeDefined();
      });
    }

    it("activity_log: cannot INSERT (forged audit entry)", () => {
      expect(asCustomer(`INSERT INTO activity_log (action_type, description) VALUES ('FORGED','x')`).error).toBeDefined();
    });

    it("claim_codes: cannot INSERT a code or mark one used", () => {
      expect(
        asCustomer(
          `INSERT INTO claim_codes (record_kind, customer_id, code_hash, expires_at)
           VALUES ('CUSTOMER', ${lit(C.c1)}, repeat('c',64), now() + interval '1 hour')`
        ).error
      ).toBeDefined();
      expect(asCustomer(`UPDATE claim_codes SET used_at = now()`).error).toBeDefined();
    });

    it("collection_request_responses: cannot INSERT", () => {
      expect(
        asCustomer(
          `INSERT INTO collection_request_responses (request_id, collector_id, decision)
           VALUES (${lit(R.pending)}, ${lit(FIX.collectors.pending)}, 'DECLINED')`
        ).error
      ).toBeDefined();
    });
  });

  describe("account_links", () => {
    it("reads only its own link", () => {
      const r = asCustomer("SELECT auth_user_id, role, customer_id FROM account_links");
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([[U.customer1, "CUSTOMER", C.c1]]);
    });

    it("cannot INSERT (forged link to another customer or a collector)", () => {
      const grantSelf = asCustomer(
        `INSERT INTO account_links (auth_user_id, role, customer_id) VALUES (${lit(U.unlinked)}, 'CUSTOMER', ${lit(C.legacy)})`
      );
      expect(grantSelf.error).toBeDefined();
      const asWm = asCustomer(
        `INSERT INTO account_links (auth_user_id, role, collector_id) VALUES (${lit(U.unlinked)}, 'WASTE_MANAGER', ${lit(FIX.collectors.legacy)})`
      );
      expect(asWm.error).toBeDefined();
    });

    it("cannot UPDATE own link to repoint it, or DELETE it", () => {
      expect(
        asCustomer(`UPDATE account_links SET customer_id = ${lit(C.legacy)} WHERE auth_user_id = ${lit(U.customer1)}`).error
      ).toBeDefined();
      expect(asCustomer(`UPDATE account_links SET role = 'WASTE_MANAGER'`).error).toBeDefined();
      expect(asCustomer(`DELETE FROM account_links WHERE auth_user_id = ${lit(U.customer1)}`).error).toBeDefined();
      expect(adminScalar(`SELECT customer_id FROM account_links WHERE auth_user_id = ${lit(U.customer1)}`, db)).toBe(C.c1);
    });
  });

  describe("notifications", () => {
    it("reads only its own notifications", () => {
      const r = asCustomer("SELECT id FROM notifications");
      expect(r.error).toBeUndefined();
      expect(ids(r)).toEqual([N.customer1]);
    });

    it("can set read_at on its own notification", () => {
      const r = asCustomer(`UPDATE notifications SET read_at = now() WHERE id = ${lit(N.customer1)}`);
      expect(r.error).toBeUndefined();
      expect(r.rowCount).toBe(1);
      // persist and verify, then restore
      const c = asRole("authenticated", userClaims(U.customer1), `UPDATE notifications SET read_at = now() WHERE id = ${lit(N.customer1)}`, {
        commit: true,
        database: db,
      });
      expect(c.error).toBeUndefined();
      expect(adminScalar(`SELECT read_at IS NOT NULL FROM notifications WHERE id = ${lit(N.customer1)}`, db)).toBe("t");
      admin(`UPDATE notifications SET read_at = NULL WHERE id = ${lit(N.customer1)}`, db);
    });

    it("cannot mark another user's notification read (0 rows)", () => {
      const r = asCustomer(`UPDATE notifications SET read_at = now() WHERE id IN (${lit(N.customer2)}, ${lit(N.wmActive)}, ${lit(N.admin)})`);
      expect(r.error).toBeUndefined();
      expect(r.rowCount).toBe(0);
    });

    it("cannot alter any column other than read_at", () => {
      for (const col of ["title = 'x'", "message = 'x'", "type = 'x'", `recipient_user_id = ${lit(U.customer2)}`, "created_at = now()", "request_id = NULL"]) {
        const r = asCustomer(`UPDATE notifications SET ${col} WHERE id = ${lit(N.customer1)}`);
        expect(r.error, col).toMatch(/permission denied/);
      }
    });

    it("cannot INSERT or DELETE notifications", () => {
      expect(
        asCustomer(
          `INSERT INTO notifications (recipient_user_id, type, title, message) VALUES (${lit(U.customer1)}, 't', 't', 'm')`
        ).error
      ).toBeDefined();
      expect(asCustomer(`DELETE FROM notifications WHERE id = ${lit(N.customer1)}`).error).toBeDefined();
    });
  });

  describe("forged claims and helper functions", () => {
    it("user_metadata.role = 'admin' grants nothing", () => {
      const claims = userMetadataAdminClaims(U.customer1);
      const run = (sql: string) => asRole("authenticated", claims, sql, { database: db });
      expect(ids(run("SELECT id FROM customers"))).toEqual([C.c1]);
      expect(run("SELECT id FROM collection_requests").rows).toEqual([]);
      expect(run("SELECT id FROM collectors").rows).toEqual([]);
      expect(run("SELECT * FROM activity_log").rows).toEqual([]);
      expect(run("SELECT public.is_admin()").rows).toEqual([["f"]]);
      expect(noEffect(run(`UPDATE customers SET status = 'Active'`))).toBe(true);
    });

    it("a forged top-level customer_id / role claim grants nothing", () => {
      const claims = { ...userClaims(U.customer1), customer_id: C.c2, role: "authenticated", admin: true, user_role: "admin" };
      const r = asRole("authenticated", claims, "SELECT id FROM customers", { database: db });
      expect(ids(r)).toEqual([C.c1]);
      expect(asRole("authenticated", claims, "SELECT public.current_customer_id()", { database: db }).rows).toEqual([[C.c1]]);
    });

    it("a forged app_metadata.customer_id does not change the linked customer", () => {
      const claims = { sub: U.customer1, role: "authenticated", app_metadata: { customer_id: C.c2 } };
      const r = asRole("authenticated", claims, "SELECT id FROM customers", { database: db });
      expect(ids(r)).toEqual([C.c1]);
    });

    it("an unlinked authenticated user sees no customers even with a customer's claim data", () => {
      const r = asCustomer("SELECT id FROM customers", U.unlinked);
      expect(r.rows).toEqual([]);
      expect(asCustomer("SELECT id FROM notifications", U.unlinked).rows).toEqual([]);
    });

    it("helpers return the caller's own identity only and no admin/collector power", () => {
      expect(asCustomer("SELECT public.is_admin()").rows).toEqual([["f"]]);
      expect(asCustomer("SELECT public.current_customer_id()").rows).toEqual([[C.c1]]);
      expect(asCustomer("SELECT public.current_collector_id()").rows).toEqual([[null]]);
      expect(asCustomer("SELECT public.current_collector_is_active()").rows).toEqual([["f"]]);
      expect(asCustomer("SELECT public.current_collector_service_areas()").rows).toEqual([["{}"]]);
    });

    it("the other customer resolves to its own identity (no cross-leak)", () => {
      expect(asCustomer("SELECT public.current_customer_id()", U.customer2).rows).toEqual([[C.c2]]);
      expect(ids(asCustomer("SELECT id FROM customers", U.customer2))).toEqual([C.c2]);
      expect(ids(asCustomer("SELECT id FROM notifications", U.customer2))).toEqual([N.customer2]);
    });

    it("cannot escalate to superuser via SET ROLE", () => {
      // Switching among the API roles is a harness property (rls_login is a member of
      // all three, like Supabase's authenticator); PostgREST never lets a client run it.
      expect(asCustomer("SET LOCAL ROLE postgres").error).toBeDefined();
    });
  });
});
