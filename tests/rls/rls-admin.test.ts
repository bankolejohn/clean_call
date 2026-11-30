/**
 * RLS tests for the ADMIN role (Phase 4, task 7.4) against every table.
 *
 * "Admin" means an `authenticated` JWT with app_metadata.role = 'admin'.
 * A user_metadata.role = 'admin' claim (end-user editable) must grant nothing.
 * Expectations follow the RLS matrix and the "Deviation from original matrix"
 * note in design.md: Admin keeps SELECT/UPDATE on collection_requests, but no
 * INSERT/DELETE; the audit log is read-only for non-service roles.
 *
 * Mutating statements run inside a rolled-back transaction (asRole default),
 * but a dedicated scratch database is still used so parallel files cannot clash.
 *
 * Requirements: 24.8, 24.11, 21.5, 33.7
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  hasRlsDb,
  asRole,
  applyMigration,
  createFreshDatabase,
  dropDatabase,
  seedFixtures,
  adminClaims,
  userClaims,
  userMetadataAdminClaims,
  FIX,
  lit,
  MIGRATION_FILES,
} from "./helpers";

describe.skipIf(!hasRlsDb)("RLS: ADMIN role", () => {
  let db: string;

  beforeAll(() => {
    db = createFreshDatabase("rls_admin");
    for (const f of MIGRATION_FILES) applyMigration(db, f);
    seedFixtures(db);
  }, 180_000);

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  const asAdmin = (sql: string) => asRole("authenticated", adminClaims(FIX.users.admin), sql, { database: db });
  const asFake = (sql: string) =>
    asRole("authenticated", userMetadataAdminClaims(FIX.users.unlinked), sql, { database: db });
  const asPlainUser = (sql: string) =>
    asRole("authenticated", userClaims(FIX.users.customer1), sql, { database: db });
  const asAnon = (sql: string) => asRole("anon", null, sql, { database: db });

  const denied = (r: { error?: string }) => {
    expect(r.error).toBeDefined();
    expect(r.error).toMatch(/permission denied|row-level security/i);
  };

  // ---- customers ----------------------------------------------------------
  describe("customers", () => {
    it("admin selects all rows", () => {
      const r = asAdmin("SELECT id FROM customers");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(3);
    });

    it("admin UPDATE changes exactly one row (latent Phase 2 defect regression)", () => {
      const r = asAdmin(`UPDATE customers SET status = 'Contacted' WHERE id = ${lit(FIX.customers.c1)} RETURNING id, status`);
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([[FIX.customers.c1, "Contacted"]]);
    });

    it("admin UPDATE with no filter touches every row but only via the policy", () => {
      const r = asAdmin("UPDATE customers SET status = 'Inactive' RETURNING id");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(3);
    });

    it("admin cannot INSERT or DELETE customers (grant revoked)", () => {
      denied(
        asAdmin(
          `INSERT INTO customers (full_name, phone, address, lga, category, disposal_method, collection_frequency)
           VALUES ('X', '08099999999', 'a', 'Oye', 'Other', 'Other', 'Daily')`
        )
      );
      denied(asAdmin(`DELETE FROM customers WHERE id = ${lit(FIX.customers.c1)}`));
    });

    it("anon public-registration INSERT policy is unaffected", () => {
      const r = asAnon(
        `INSERT INTO customers (full_name, phone, address, lga, category, disposal_method, collection_frequency)
         VALUES ('Anon Reg', '08077777777', 'a', 'Oye', 'Other', 'Other', 'Daily')`
      );
      expect(r.error).toBeUndefined();
    });

    it("anon cannot read, update or delete customers", () => {
      denied(asAnon("SELECT id FROM customers"));
      denied(asAnon("UPDATE customers SET status = 'Inactive'"));
      denied(asAnon("DELETE FROM customers"));
    });

    it("user_metadata.role='admin' sees and updates nothing", () => {
      const s = asFake("SELECT id FROM customers");
      expect(s.error).toBeUndefined();
      expect(s.rows).toHaveLength(0);
      const u = asFake("UPDATE customers SET status = 'Inactive' RETURNING id");
      expect(u.error).toBeUndefined();
      expect(u.rows).toHaveLength(0);
    });
  });

  // ---- collectors ---------------------------------------------------------
  describe("collectors", () => {
    it("admin selects all rows", () => {
      const r = asAdmin("SELECT id FROM collectors");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(3);
    });

    it("admin UPDATE changes exactly one row (latent Phase 2 defect regression)", () => {
      const r = asAdmin(`UPDATE collectors SET status = 'Suspended' WHERE id = ${lit(FIX.collectors.active)} RETURNING id, status`);
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([[FIX.collectors.active, "Suspended"]]);
    });

    it("admin cannot INSERT or DELETE collectors", () => {
      denied(
        asAdmin(
          `INSERT INTO collectors (business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation)
           VALUES ('B','C','08099999999','b@t.local','a',ARRAY['Oye'],ARRAY['HOUSEHOLD'],1,1,1)`
        )
      );
      denied(asAdmin(`DELETE FROM collectors WHERE id = ${lit(FIX.collectors.active)}`));
    });

    it("anon public-registration INSERT policy is unaffected; anon cannot read", () => {
      const r = asAnon(
        `INSERT INTO collectors (business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation)
         VALUES ('B','C','08099999999','b@t.local','a',ARRAY['Oye'],ARRAY['HOUSEHOLD'],1,1,1)`
      );
      expect(r.error).toBeUndefined();
      denied(asAnon("SELECT id FROM collectors"));
      denied(asAnon("UPDATE collectors SET status = 'Active'"));
    });

    it("user_metadata.role='admin' sees and updates nothing", () => {
      expect(asFake("SELECT id FROM collectors").rows).toHaveLength(0);
      const u = asFake("UPDATE collectors SET status = 'Active' RETURNING id");
      expect(u.error).toBeUndefined();
      expect(u.rows).toHaveLength(0);
    });
  });

  // ---- collection_requests ------------------------------------------------
  describe("collection_requests", () => {
    it("admin selects all 9 rows including internal_notes", () => {
      const r = asAdmin("SELECT id, internal_notes FROM collection_requests");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(9);
      expect(r.rows.every((row) => row[1] === "ADMIN-ONLY-NOTE")).toBe(true);
    });

    it("admin UPDATE changes exactly one row", () => {
      const r = asAdmin(
        `UPDATE collection_requests SET internal_notes = 'edited' WHERE id = ${lit(FIX.requests.pending)} RETURNING id`
      );
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(1);
    });

    it("admin cannot INSERT or DELETE", () => {
      denied(asAdmin("INSERT INTO collection_requests (full_name) VALUES ('x')"));
      denied(asAdmin(`DELETE FROM collection_requests WHERE id = ${lit(FIX.requests.pending)}`));
    });

    it("anon has no access at all", () => {
      denied(asAnon("SELECT id FROM collection_requests"));
      denied(asAnon("UPDATE collection_requests SET status = 'CANCELLED'"));
      denied(asAnon("INSERT INTO collection_requests (full_name) VALUES ('x')"));
    });

    it("user_metadata.role='admin' sees and updates nothing", () => {
      expect(asFake("SELECT id FROM collection_requests").rows).toHaveLength(0);
      const u = asFake("UPDATE collection_requests SET internal_notes = 'x' RETURNING id");
      expect(u.error).toBeUndefined();
      expect(u.rows).toHaveLength(0);
    });

    it("a non-admin authenticated user (empty app_metadata) sees and updates nothing", () => {
      expect(asPlainUser("SELECT id FROM collection_requests").rows).toHaveLength(0);
      expect(asPlainUser("UPDATE collection_requests SET internal_notes = 'x' RETURNING id").rows).toHaveLength(0);
    });
  });

  // ---- activity_log -------------------------------------------------------
  describe("activity_log", () => {
    it("admin selects the log", () => {
      const r = asAdmin("SELECT id FROM activity_log");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(2);
    });

    it("admin cannot INSERT, UPDATE or DELETE (service_role only)", () => {
      denied(asAdmin("INSERT INTO activity_log (action_type, description) VALUES ('X', 'forged')"));
      denied(asAdmin("UPDATE activity_log SET description = 'tampered'"));
      denied(asAdmin("DELETE FROM activity_log"));
    });

    it("anon cannot read; user_metadata admin and non-admin users read nothing", () => {
      denied(asAnon("SELECT id FROM activity_log"));
      expect(asFake("SELECT id FROM activity_log").rows).toHaveLength(0);
      expect(asPlainUser("SELECT id FROM activity_log").rows).toHaveLength(0);
    });
  });

  // ---- account_links ------------------------------------------------------
  describe("account_links", () => {
    it("admin selects every link", () => {
      const r = asAdmin("SELECT id FROM account_links");
      expect(r.error).toBeUndefined();
      expect(r.rows).toHaveLength(4);
    });

    it("admin cannot INSERT, UPDATE or DELETE a link", () => {
      denied(
        asAdmin(
          `INSERT INTO account_links (auth_user_id, role, customer_id) VALUES (${lit(FIX.users.unlinked)}, 'CUSTOMER', ${lit(FIX.customers.legacy)})`
        )
      );
      denied(asAdmin(`UPDATE account_links SET role = 'CUSTOMER'`));
      denied(asAdmin("DELETE FROM account_links"));
    });

    it("user_metadata.role='admin' sees no links; anon is denied", () => {
      expect(asFake("SELECT id FROM account_links").rows).toHaveLength(0);
      denied(asAnon("SELECT id FROM account_links"));
    });
  });

  // ---- notifications ------------------------------------------------------
  describe("notifications", () => {
    it("admin sees only notifications addressed to itself", () => {
      const r = asAdmin("SELECT id FROM notifications");
      expect(r.error).toBeUndefined();
      expect(r.rows).toEqual([[FIX.notifications.admin]]);
    });

    it("admin can set read_at on its own notification only", () => {
      const own = asAdmin(
        `UPDATE notifications SET read_at = now() WHERE id = ${lit(FIX.notifications.admin)} RETURNING id`
      );
      expect(own.error).toBeUndefined();
      expect(own.rows).toHaveLength(1);
      const other = asAdmin(
        `UPDATE notifications SET read_at = now() WHERE id = ${lit(FIX.notifications.customer1)} RETURNING id`
      );
      expect(other.error).toBeUndefined();
      expect(other.rows).toHaveLength(0);
    });

    it("admin cannot change any other column, INSERT or DELETE", () => {
      denied(asAdmin(`UPDATE notifications SET title = 'x' WHERE id = ${lit(FIX.notifications.admin)}`));
      denied(asAdmin(`UPDATE notifications SET recipient_user_id = ${lit(FIX.users.customer1)}`));
      denied(
        asAdmin(
          `INSERT INTO notifications (recipient_user_id, type, title, message) VALUES (${lit(FIX.users.admin)}, 'NEW_REQUEST', 't', 'm')`
        )
      );
      denied(asAdmin("DELETE FROM notifications"));
    });

    it("user_metadata.role='admin' (unlinked user) sees nothing; anon is denied", () => {
      expect(asFake("SELECT id FROM notifications").rows).toHaveLength(0);
      denied(asAnon("SELECT id FROM notifications"));
    });
  });

  // ---- claim_codes, collection_request_responses, login_attempts ----------
  describe.each(["claim_codes", "collection_request_responses", "login_attempts"])("%s (service_role only)", (table) => {
    it("admin cannot SELECT, INSERT, UPDATE or DELETE", () => {
      denied(asAdmin(`SELECT * FROM ${table}`));
      denied(asAdmin(`UPDATE ${table} SET id = id`.replace("SET id = id", table === "login_attempts" ? "SET attempt_count = 0" : "SET id = id")));
      denied(asAdmin(`DELETE FROM ${table}`));
      denied(asAdmin(`INSERT INTO ${table} DEFAULT VALUES`));
    });

    it("anon and user_metadata.role='admin' are denied too", () => {
      denied(asAnon(`SELECT * FROM ${table}`));
      denied(asFake(`SELECT * FROM ${table}`));
    });

    it("service_role can read the fixture rows", () => {
      const r = asRole("service_role", null, `SELECT count(*) FROM ${table}`, { database: db });
      expect(r.error).toBeUndefined();
      expect(Number(r.rows[0][0])).toBeGreaterThan(0);
    });
  });
});
