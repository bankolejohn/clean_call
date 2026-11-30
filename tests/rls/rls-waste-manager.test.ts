/**
 * RLS tests for the WASTE_MANAGER role against every table (Phase 4, task 7.6).
 * Validates: Requirements 24.5, 24.6, 24.7, 4.3, 33.7
 *
 * Runs in its own scratch database; every statement runs as `authenticated` with
 * a JWT carrying no admin claim. Mutating statements are rolled back by asRole.
 * Per the design's "Deviation from original matrix", Waste Managers have NO
 * direct SELECT on collection_requests (portal reads go through the Service_Client).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FIX,
  MIGRATION_FILES,
  applyMigration,
  admin,
  asRole,
  createFreshDatabase,
  dropDatabase,
  hasRlsDb,
  lit,
  seedFixtures,
  userClaims,
  userMetadataAdminClaims,
} from "./helpers";

const U = FIX.users;
const K = FIX.collectors;
const R = FIX.requests;
const N = FIX.notifications;

describe.skipIf(!hasRlsDb)("RLS: WASTE_MANAGER role", () => {
  let db = "";

  beforeAll(() => {
    db = createFreshDatabase("wm");
    for (const f of MIGRATION_FILES) applyMigration(db, f);
    seedFixtures(db);
  });

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  const q = (sub: string, sql: string) => asRole("authenticated", userClaims(sub), sql, { database: db });
  const ids = (r: { rows: Array<Array<string | null>> }) => r.rows.map((x) => x[0]).sort();

  const wms = [
    { label: "Active", sub: U.wmActive, collector: K.active },
    { label: "Pending", sub: U.wmPending, collector: K.pending },
  ];

  describe.each(wms)("$label Waste Manager", ({ sub, collector }) => {
    it("sees only its own collectors row", () => {
      const r = q(sub, "SELECT id FROM collectors");
      expect(r.error).toBeUndefined();
      expect(ids(r)).toEqual([collector]);
      for (const other of Object.values(K).filter((k) => k !== collector)) {
        expect(q(sub, `SELECT id FROM collectors WHERE id = ${lit(other)}`).rows).toHaveLength(0);
      }
      expect(q(sub, `SELECT id FROM collectors WHERE id = ${lit(K.legacy)}`).rows).toHaveLength(0);
    });

    it("cannot UPDATE collectors, including its own status", () => {
      for (const stmt of [
        `UPDATE collectors SET status = 'Active' WHERE id = ${lit(collector)} RETURNING id`,
        `UPDATE collectors SET status = 'Verified' WHERE id = ${lit(collector)} RETURNING id`,
        `UPDATE collectors SET business_name = 'Hacked' WHERE id = ${lit(collector)} RETURNING id`,
        `UPDATE collectors SET status = 'Active' RETURNING id`,
        `UPDATE collectors SET business_name = 'Hacked' WHERE id = ${lit(K.legacy)} RETURNING id`,
      ]) {
        const r = q(sub, stmt);
        // Either a permission error or zero affected rows is acceptable; a returned row is not.
        expect(r.rows, stmt).toHaveLength(0);
      }
      // And nothing changed (committed state is untouched since asRole rolls back).
      expect(admin(`SELECT status FROM collectors WHERE id = ${lit(collector)}`, db).rows[0][0]).toBe(
        collector === K.active ? "Active" : "Pending"
      );
    });

    it("cannot INSERT or DELETE collectors", () => {
      const ins = q(
        sub,
        `INSERT INTO collectors (business_name, contact_person, phone, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation) VALUES ('X','Y','0801','Z',ARRAY['Ado-Ekiti'],ARRAY['HOUSEHOLD'],1,1,1)`
      );
      expect(ins.error).toBeTruthy();
      const del = q(sub, `DELETE FROM collectors WHERE id = ${lit(collector)}`);
      expect(del.error).toBeTruthy();
    });

    it("has no direct SELECT on collection_requests (own jobs and open pool included)", () => {
      expect(q(sub, "SELECT id FROM collection_requests").rows).toHaveLength(0);
      expect(q(sub, "SELECT count(*) FROM collection_requests").rows[0][0]).toBe("0");
      // Own assigned job (Active: ASSIGNED/ACCEPTED/EN_ROUTE/COMPLETED; Pending: DISPUTED)
      expect(q(sub, `SELECT id FROM collection_requests WHERE collector_id = ${lit(collector)}`).rows).toHaveLength(0);
      // Open pool (PENDING, no collector) in its own LGA
      expect(
        q(sub, `SELECT id FROM collection_requests WHERE id = ${lit(R.pending)} OR (status = 'PENDING' AND collector_id IS NULL)`).rows
      ).toHaveLength(0);
      // Sensitive columns are not reachable either
      expect(q(sub, "SELECT internal_notes, tracking_token FROM collection_requests").rows).toHaveLength(0);
    });

    it("cannot INSERT, UPDATE or DELETE collection_requests", () => {
      const ins = q(
        sub,
        `INSERT INTO collection_requests (request_number, tracking_token, full_name, phone, pickup_address, lga, waste_type, estimated_quantity, preferred_pickup_date, preferred_pickup_time) VALUES ('CR-X','tok-x','n','0801','a','Ado-Ekiti','HOUSEHOLD','1',CURRENT_DATE,'Morning')`
      );
      expect(ins.error).toBeTruthy();

      for (const stmt of [
        `UPDATE collection_requests SET status = 'COMPLETED' RETURNING id`,
        `UPDATE collection_requests SET status = 'ACCEPTED' WHERE id = ${lit(R.assigned)} RETURNING id`,
        `UPDATE collection_requests SET collector_id = ${lit(collector)} WHERE id = ${lit(R.pending)} RETURNING id`,
        `UPDATE collection_requests SET internal_notes = 'x' WHERE collector_id = ${lit(collector)} RETURNING id`,
      ]) {
        expect(q(sub, stmt).rows, stmt).toHaveLength(0);
      }
      expect(q(sub, "DELETE FROM collection_requests RETURNING id").rows).toHaveLength(0);
      expect(admin("SELECT count(*) FROM collection_requests", db).rows[0][0]).toBe("9");
      expect(admin(`SELECT status FROM collection_requests WHERE id = ${lit(R.assigned)}`, db).rows[0][0]).toBe("ASSIGNED");
    });

    it("cannot read customers", () => {
      expect(q(sub, "SELECT id FROM customers").rows).toHaveLength(0);
      expect(q(sub, "SELECT id FROM customers").error).toBeUndefined();
      expect(q(sub, "UPDATE customers SET full_name = 'x' RETURNING id").rows).toHaveLength(0);
    });

    it("cannot read activity_log, login_attempts, claim_codes, collection_request_responses", () => {
      // activity_log: authenticated has SELECT grant, only the admin policy matches -> 0 rows
      expect(q(sub, "SELECT id FROM activity_log").rows).toHaveLength(0);
      expect(q(sub, "INSERT INTO activity_log (action_type, description) VALUES ('X','y')").error).toBeTruthy();
      for (const t of ["login_attempts", "claim_codes", "collection_request_responses"]) {
        const r = q(sub, `SELECT * FROM ${t}`);
        expect(r.rows, t).toHaveLength(0);
        // No grant at all: a read must error, never succeed with data
        expect(r.error, t).toBeTruthy();
        expect(q(sub, `DELETE FROM ${t}`).error, `${t} delete`).toBeTruthy();
      }
      expect(
        q(sub, `INSERT INTO collection_request_responses (request_id, collector_id, decision) VALUES (${lit(R.pending)}, ${lit(collector)}, 'DECLINED')`).error
      ).toBeTruthy();
      expect(
        q(sub, `INSERT INTO claim_codes (record_kind, collector_id, code_hash, expires_at) VALUES ('COLLECTOR', ${lit(K.legacy)}, repeat('c',64), now() + interval '1 day')`).error
      ).toBeTruthy();
    });

    it("reads only its own account_links row", () => {
      const r = q(sub, "SELECT auth_user_id FROM account_links");
      expect(r.error).toBeUndefined();
      expect(ids(r)).toEqual([sub]);
      expect(q(sub, `SELECT 1 FROM account_links WHERE auth_user_id <> ${lit(sub)}`).rows).toHaveLength(0);
    });

    it("cannot forge, alter or delete account_links", () => {
      expect(
        q(sub, `INSERT INTO account_links (auth_user_id, role, collector_id) VALUES (${lit(U.unlinked)}, 'WASTE_MANAGER', ${lit(K.legacy)})`).error
      ).toBeTruthy();
      expect(
        q(sub, `INSERT INTO account_links (auth_user_id, role, collector_id) VALUES (${lit(sub)}, 'WASTE_MANAGER', ${lit(K.legacy)})`).error
      ).toBeTruthy();
      expect(q(sub, `UPDATE account_links SET collector_id = ${lit(K.legacy)} RETURNING auth_user_id`).rows).toHaveLength(0);
      expect(q(sub, `UPDATE account_links SET collector_id = ${lit(K.legacy)}`).error).toBeTruthy();
      expect(q(sub, "DELETE FROM account_links").error).toBeTruthy();
      expect(
        admin(`SELECT collector_id FROM account_links WHERE auth_user_id = ${lit(sub)}`, db).rows[0][0]
      ).toBe(collector);
    });
  });

  describe("notifications", () => {
    it("reads only its own notifications", () => {
      const r = q(U.wmActive, "SELECT id FROM notifications");
      expect(r.error).toBeUndefined();
      expect(ids(r)).toEqual([N.wmActive]);
      expect(q(U.wmPending, "SELECT id FROM notifications").rows).toHaveLength(0);
    });

    it("can mark only its own notification read, and only read_at", () => {
      const own = q(U.wmActive, `UPDATE notifications SET read_at = now() WHERE id = ${lit(N.wmActive)} RETURNING id`);
      expect(own.error).toBeUndefined();
      expect(ids(own)).toEqual([N.wmActive]);

      for (const other of [N.customer1, N.customer2, N.admin]) {
        const r = q(U.wmActive, `UPDATE notifications SET read_at = now() WHERE id = ${lit(other)} RETURNING id`);
        expect(r.rows, other).toHaveLength(0);
      }
      // Blanket update only touches own row
      const all = q(U.wmActive, "UPDATE notifications SET read_at = now() RETURNING id");
      expect(ids(all)).toEqual([N.wmActive]);

      // Other columns are not updatable
      expect(q(U.wmActive, `UPDATE notifications SET message = 'tampered' WHERE id = ${lit(N.wmActive)}`).error).toBeTruthy();
      expect(
        q(U.wmActive, `UPDATE notifications SET recipient_user_id = ${lit(U.customer1)} WHERE id = ${lit(N.wmActive)}`).error
      ).toBeTruthy();
      // Cannot reassign own read_at on others, insert, or delete
      expect(
        q(U.wmActive, `INSERT INTO notifications (recipient_user_id, type, title, message) VALUES (${lit(U.wmActive)}, 'X', 't', 'm')`).error
      ).toBeTruthy();
      expect(q(U.wmActive, "DELETE FROM notifications").error).toBeTruthy();
      // Nothing persisted
      expect(admin(`SELECT count(*) FROM notifications WHERE read_at IS NOT NULL`, db).rows[0][0]).toBe("0");
    });
  });

  describe("forged claims grant nothing", () => {
    const forged = [
      { label: "user_metadata.role = admin", claims: userMetadataAdminClaims(U.wmActive) },
      {
        label: "forged collector_id and user_metadata admin",
        claims: {
          sub: U.wmPending,
          role: "authenticated",
          app_metadata: {},
          user_metadata: { role: "admin", collector_id: K.legacy, customer_id: FIX.customers.c1 },
          collector_id: K.legacy,
          customer_id: FIX.customers.c1,
        },
      },
      {
        label: "top-level role = admin",
        claims: { sub: U.wmActive, role: "authenticated", admin: true, is_admin: true, app_metadata: { role: "user" } },
      },
    ];

    it.each(forged)("$label", ({ claims }) => {
      const run = (sql: string) => asRole("authenticated", claims, sql, { database: db });
      expect(run("SELECT id FROM customers").rows).toHaveLength(0);
      expect(run("SELECT id FROM collection_requests").rows).toHaveLength(0);
      expect(run("SELECT id FROM activity_log").rows).toHaveLength(0);
      expect(run("SELECT is_admin()").rows[0][0]).toBe("f");
      // Only the user's own (linked) collector, never the forged one
      const sub = claims.sub as string;
      const own = sub === U.wmActive ? K.active : K.pending;
      expect(ids(run("SELECT id FROM collectors"))).toEqual([own]);
      expect(ids(run("SELECT auth_user_id FROM account_links"))).toEqual([sub]);
      expect(run("UPDATE collectors SET status = 'Active' RETURNING id").rows).toHaveLength(0);
      expect(run("UPDATE collection_requests SET status = 'COMPLETED' RETURNING id").rows).toHaveLength(0);
      expect(run("UPDATE customers SET full_name = 'x' RETURNING id").rows).toHaveLength(0);
    });
  });
});
