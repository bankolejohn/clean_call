/**
 * Migration rehearsal for `004_phase4_auth_self_service.sql` (stands in for a
 * staging database).
 *
 * Validates: Requirements 23.2, 23.3, 23.6, 23.7, 24.2, 24.9, 32.1
 *
 * Gated by RLS_TEST_DATABASE_URL (see tests/rls/README.md). When it is unset the
 * whole suite is skipped and no process is spawned. When set, the safety gate in
 * helpers.ts refuses anything but the local throwaway Docker container.
 *
 * Flow, in a scratch database `cleancall_rls_test_rehearsal` that is created
 * empty: stub -> 001 -> 002 -> 003 -> seed legacy rows -> snapshot -> 004 ->
 * snapshot -> 004 again -> snapshot.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  hasRlsDb,
  admin,
  adminScalar,
  asRole,
  applyMigration,
  createFreshDatabase,
  dropDatabase,
} from "./helpers";

type Snapshot = Record<string, { count: number; checksum: string | null }>;

const LEGACY_TABLES = ["customers", "collectors", "collection_requests", "activity_log", "login_attempts"] as const;
const NEW_TABLES = ["account_links", "claim_codes", "collection_request_responses", "notifications"] as const;
const NEW_FUNCTIONS = [
  "is_admin",
  "current_customer_id",
  "current_collector_id",
  "current_collector_is_active",
  "current_collector_service_areas",
];

describe.skipIf(!hasRlsDb)("Phase 4 migration rehearsal (ephemeral Postgres 17)", () => {
  let db: string;
  let before: Snapshot;
  let afterFirst: Snapshot;
  let afterSecond: Snapshot;
  let schemaFirst: string;
  let schemaSecond: string;

  const q = (sql: string) => admin(sql, db);

  /** Row count and an order-independent checksum over the pre-Phase-4 columns of each legacy table. */
  function snapshot(): Snapshot {
    const out: Snapshot = {};
    for (const t of LEGACY_TABLES) {
      const r = q(
        `SELECT count(*), md5(coalesce(string_agg(j, '|' ORDER BY j), ''))
         FROM (SELECT ((to_jsonb(x) - 'actor_user_id') - 'actor_role')::text AS j FROM ${t} x) s`
      ).rows[0];
      out[t] = { count: Number(r[0]), checksum: r[1] };
    }
    return out;
  }

  /** Canonical description of everything the migration can create or change. */
  function schemaFingerprint(): string {
    return q(`
      SELECT md5(string_agg(line, E'\\n' ORDER BY line)) || ' ' || count(*) FROM (
        SELECT 'col ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default,'') AS line
          FROM information_schema.columns WHERE table_schema = 'public'
        UNION ALL SELECT 'idx ' || tablename || ' ' || indexname || ' ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
        UNION ALL SELECT 'pol ' || tablename || ' ' || policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual,'') || ' ' || coalesce(with_check,'') FROM pg_policies WHERE schemaname = 'public'
        UNION ALL SELECT 'con ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace
        UNION ALL SELECT 'fn ' || p.oid::regprocedure::text || ' ' || p.prosecdef || ' ' || coalesce(p.proconfig::text,'') || ' ' || coalesce(p.proacl::text,'') || ' ' || md5(p.prosrc)
          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        UNION ALL SELECT 'rls ' || relname || ' ' || relrowsecurity || ' ' || coalesce(relacl::text,'')
          FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
        UNION ALL SELECT 'colacl ' || c.relname || '.' || a.attname || ' ' || a.attacl::text
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
          WHERE c.relnamespace = 'public'::regnamespace AND a.attacl IS NOT NULL
        UNION ALL SELECT 'trg ' || event_object_table || ' ' || trigger_name FROM information_schema.triggers WHERE trigger_schema = 'public'
      ) s`).rows[0].join("");
  }

  beforeAll(() => {
    db = createFreshDatabase("rehearsal");
    applyMigration(db, "001_initial_schema.sql");
    applyMigration(db, "002_phase2_admin.sql");
    applyMigration(db, "003_phase3_collection_requests.sql");

    // Phase 1-3-shaped legacy data: 12 customers (6 without email), no collectors,
    // guest requests (no customer_id), activity rows (no actor columns exist yet).
    const customers = Array.from({ length: 12 }, (_, i) => {
      const n = i + 1;
      const email = n % 2 === 0 ? "NULL" : `'legacy${n}@example.com'`;
      const lga = ["Ado-Ekiti", "Ikere", "Oye", "Ikole"][i % 4];
      return `('${`00000000-0000-4000-8000-${String(1000 + n).padStart(12, "0")}`}', 'Legacy Customer ${n}', '0801${String(n).padStart(7, "0")}', ${email}, '${n} Old Road', '${lga}', 'Household', 'Burning', 'Weekly', ${n % 3 === 0 ? "'Yes'" : "NULL"}, '${["New", "Contacted", "Interested"][i % 3]}')`;
    });
    q(`INSERT INTO customers (id, full_name, phone, email, address, lga, category, disposal_method, collection_frequency, willingness_to_pay, status) VALUES\n${customers.join(",\n")};`);
    q(`INSERT INTO collection_requests (request_number, tracking_token, full_name, phone, pickup_address, lga, waste_type, estimated_quantity, preferred_pickup_date, preferred_pickup_time, status, internal_notes) VALUES
        ('CR-20250101-0001','legacy-tok-1','Guest One','08011111111','1 Guest St','Ado-Ekiti','HOUSEHOLD','3 bags','2025-01-05','Morning','PENDING',NULL),
        ('CR-20250101-0002','legacy-tok-2','Guest Two','08022222222','2 Guest St','Ikere','COMMERCIAL','1 skip','2025-01-06','Afternoon','COMPLETED','note kept'),
        ('CR-20250101-0003','legacy-tok-3','Guest Three','08033333333','3 Guest St','Oye','RECYCLABLE','5 bags','2025-01-07','Evening','CANCELLED',NULL);`);
    q(`INSERT INTO activity_log (action_type, description, metadata) VALUES
        ('CUSTOMER_STATUS','legacy a','{"k":1}'),('REQUEST_CREATED','legacy b','{"k":2}'),
        ('REQUEST_STATUS','legacy c','{"k":3}'),('EXPORT','legacy d','{}');`);
    q(`INSERT INTO login_attempts (email, attempt_count) VALUES ('admin@example.com', 2);`);

    before = snapshot();

    applyMigration(db, "004_phase4_auth_self_service.sql");
    afterFirst = snapshot();
    schemaFirst = schemaFingerprint();

    applyMigration(db, "004_phase4_auth_self_service.sql");
    afterSecond = snapshot();
    schemaSecond = schemaFingerprint();
  }, 120_000);

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  it("seeded the expected legacy shape before 004", () => {
    expect(before.customers.count).toBe(12);
    expect(adminScalar(`SELECT count(*) FROM customers WHERE email IS NULL`, db)).toBe("6");
    expect(before.collectors.count).toBe(0);
    expect(before.collection_requests.count).toBe(3);
    expect(before.activity_log.count).toBe(4);
    expect(before.login_attempts.count).toBe(1);
  });

  it("applies 004 twice without error (both applies ran in beforeAll)", () => {
    expect(schemaFirst).toBeTruthy();
    expect(schemaSecond).toBeTruthy();
  });

  it("leaves legacy table counts and row checksums unchanged after the first apply", () => {
    expect(afterFirst).toEqual(before);
  });

  it("leaves legacy table counts and row checksums unchanged after the second apply", () => {
    expect(afterSecond).toEqual(before);
  });

  it("keeps specific legacy values intact and gives legacy activity rows NULL actor columns", () => {
    expect(adminScalar(`SELECT full_name || '/' || coalesce(email,'-') || '/' || status FROM customers WHERE phone = '08010000002'`, db))
      .toBe("Legacy Customer 2/-/Contacted");
    expect(adminScalar(`SELECT internal_notes FROM collection_requests WHERE request_number = 'CR-20250101-0002'`, db)).toBe("note kept");
    expect(adminScalar(`SELECT count(*) FROM activity_log WHERE actor_user_id IS NULL AND actor_role IS NULL`, db)).toBe("4");
  });

  it("produces an identical schema, policy, function and grant fingerprint after the second apply", () => {
    expect(schemaSecond).toBe(schemaFirst);
  });

  it("creates each new table, function, policy and named index exactly once", () => {
    for (const t of NEW_TABLES) {
      expect(adminScalar(`SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename='${t}'`, db)).toBe("1");
      expect(adminScalar(`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.${t}'::regclass`, db)).toBe("t");
    }
    for (const f of NEW_FUNCTIONS) {
      expect(adminScalar(`SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='${f}'`, db)).toBe("1");
    }
    expect(adminScalar(`SELECT count(*) FROM (SELECT 1 FROM pg_policies GROUP BY schemaname, tablename, policyname HAVING count(*) > 1) d`, db)).toBe("0");
    expect(adminScalar(`SELECT count(*) FROM pg_policies WHERE schemaname='public'`, db)).not.toBe("0");
    for (const idx of [
      "idx_claim_codes_lookup", "idx_claim_codes_customer", "idx_claim_codes_collector",
      "idx_collection_request_responses_collector", "idx_notifications_recipient",
      "idx_notifications_recipient_unread", "idx_activity_log_actor_user",
    ]) {
      expect(adminScalar(`SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname='${idx}'`, db)).toBe("1");
    }
    expect(adminScalar(`SELECT count(*) FROM information_schema.columns WHERE table_name='activity_log' AND column_name IN ('actor_user_id','actor_role')`, db)).toBe("2");
  });

  it("leaves no authenticated policy that is USING (true) or WITH CHECK (true)", () => {
    const rows = q(`SELECT tablename || '.' || policyname FROM pg_policies
                    WHERE schemaname='public' AND 'authenticated' = ANY(roles)
                      AND (qual = 'true' OR with_check = 'true')`).rows;
    expect(rows).toEqual([]);
  });

  it("keeps anon INSERT on customers and collectors and no other privilege", () => {
    const tablePrivs = q(`SELECT table_name || ':' || privilege_type FROM information_schema.role_table_grants
                          WHERE grantee='anon' AND table_schema='public' ORDER BY 1`).rows.map((r) => r[0]);
    expect(tablePrivs).toEqual(["collectors:INSERT", "customers:INSERT"]);
    expect(q(`SELECT 1 FROM information_schema.role_column_grants WHERE grantee='anon' AND table_schema='public'
              AND privilege_type <> 'INSERT'`).rows).toEqual([]);
    for (const f of NEW_FUNCTIONS) {
      expect(adminScalar(`SELECT has_function_privilege('anon', 'public.${f}()', 'EXECUTE')`, db)).toBe("f");
    }
  });

  it("lets anon actually INSERT into customers and collectors but not read or touch other tables", () => {
    const ins = asRole(
      "anon",
      null,
      `INSERT INTO customers (full_name, phone, address, lga, category, disposal_method, collection_frequency)
       VALUES ('Anon Reg', '08077777777', '9 Road', 'Ado-Ekiti', 'Household', 'Burning', 'Weekly')`,
      { database: db }
    );
    expect(ins.error).toBeUndefined();
    expect(ins.rowCount).toBe(1);
    const insC = asRole(
      "anon",
      null,
      `INSERT INTO collectors (business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation)
       VALUES ('Anon Co', 'Anon', '08088888888', 'a@b.co', '1 Rd', ARRAY['Ado-Ekiti'], ARRAY['HOUSEHOLD'], 1, 1, 1)`,
      { database: db }
    );
    expect(insC.error).toBeUndefined();
    expect(insC.rowCount).toBe(1);
    for (const t of [...LEGACY_TABLES, ...NEW_TABLES]) {
      expect(asRole("anon", null, `SELECT count(*) FROM ${t}`, { database: db }).error, `anon SELECT ${t}`).toMatch(/permission denied/);
    }
    expect(asRole("anon", null, `INSERT INTO collection_requests (request_number) VALUES ('x')`, { database: db }).error).toMatch(/permission denied/);
    // The rollback default means the test inserts left no rows behind.
    expect(adminScalar(`SELECT count(*) FROM customers`, db)).toBe("12");
  });

  it("revokes TRUNCATE, REFERENCES and TRIGGER from anon and authenticated on every public table", () => {
    const rows = q(`SELECT grantee || ' ' || table_name || ' ' || privilege_type FROM information_schema.role_table_grants
                    WHERE table_schema='public' AND grantee IN ('anon','authenticated')
                      AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER')`).rows;
    expect(rows).toEqual([]);
  });
});
