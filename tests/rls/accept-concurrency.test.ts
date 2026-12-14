/**
 * Real-Postgres concurrency test for the guarded acceptance UPDATEs (Task 13.7, layer B).
 * Validates: Requirements 14.3, 33.5
 *
 * Local only: gated by RLS_TEST_DATABASE_URL like the other tests/rls files, runs in
 * its own scratch database. The EXACT guarded statements from the design are issued
 * from N parallel `docker exec psql` sessions (async, so they truly overlap), each as
 * `service_role` (what the Service_Client uses), in its own committed transaction.
 * Sessions first sleep inside Postgres until a shared start instant so they hit the
 * row together; the winner holds its row lock briefly before COMMIT so the losers
 * block on it and must re-evaluate the WHERE predicate afterwards (READ COMMITTED).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FIX,
  MIGRATION_FILES,
  admin,
  adminScalar,
  applyMigration,
  createFreshDatabase,
  dropDatabase,
  getRlsConfig,
  hasRlsDb,
  lit,
  seedFixtures,
} from "./helpers";

const execFileAsync = promisify(execFile);
const RC = "@@RC@@";
const N = 8;
const ROUNDS = 5;

const collectorId = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;
const requestId = (n: number) => `00000000-0000-4000-8000-${String(800 + n).padStart(12, "0")}`;

/** The exact open-pool guarded UPDATE from the design (Requirement 14.1-14.5). */
const openPoolAccept = (req: string, collector: string) =>
  `UPDATE collection_requests
      SET collector_id = ${lit(collector)}, status = 'ACCEPTED', assigned_at = now(), accepted_at = now()
    WHERE id = ${lit(req)} AND collector_id IS NULL AND status IN ('PENDING', 'UNDER_REVIEW')`;

/** The exact admin-assigned guarded UPDATE from the design (Requirement 14.6). */
const assignedAccept = (req: string, collector: string) =>
  `UPDATE collection_requests
      SET status = 'ACCEPTED', accepted_at = now()
    WHERE id = ${lit(req)} AND collector_id = ${lit(collector)} AND status = 'ASSIGNED'`;

/** The admin assign route's guarded UPDATE. */
const adminAssign = (req: string, collector: string) =>
  `UPDATE collection_requests
      SET collector_id = ${lit(collector)}, status = 'ASSIGNED', assigned_at = now()
    WHERE id = ${lit(req)} AND collector_id IS NULL AND status IN ('PENDING', 'UNDER_REVIEW')`;

describe.skipIf(!hasRlsDb)("Postgres: concurrent guarded accept UPDATEs", () => {
  let db = "";
  let container = "";

  /** One psql session: wait until startAtMs, then BEGIN; <stmt>; hold; COMMIT. Returns rows updated. */
  async function session(stmt: string, startAtMs: number): Promise<number> {
    const script = [
      `SELECT pg_sleep(greatest(0, extract(epoch FROM (to_timestamp(${startAtMs / 1000}) - clock_timestamp()))));`,
      "BEGIN;",
      "SET LOCAL ROLE service_role;",
      `${stmt};`,
      `\\echo ${RC} :ROW_COUNT`,
      "SELECT pg_sleep(0.3);",
      "COMMIT;",
    ].join("\n");
    const child = execFileAsync(
      "docker",
      [
        "exec", "-i", "-e", "PGOPTIONS=-c client_min_messages=warning", container,
        "psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "rls_login", "-d", db, "-f", "-",
      ],
      { encoding: "utf8" },
    );
    child.child.stdin?.end(script);
    const { stdout } = await child;
    const idx = stdout.lastIndexOf(RC);
    if (idx < 0) throw new Error(`no row count in psql output: ${stdout}`);
    return Number(stdout.slice(idx + RC.length).trim());
  }

  /** Runs all statements as parallel sessions that start together. */
  async function race(stmts: string[]): Promise<number[]> {
    const startAt = Date.now() + 2500; // covers docker exec startup of the slowest session
    return Promise.all(stmts.map((s) => session(s, startAt)));
  }

  const row = (req: string) => admin(`SELECT status, collector_id FROM collection_requests WHERE id = ${lit(req)}`, db).rows[0];

  beforeAll(() => {
    container = getRlsConfig().container;
    db = createFreshDatabase("accept_conc");
    for (const f of MIGRATION_FILES) applyMigration(db, f);
    seedFixtures(db);
    // Extra Active collectors and PENDING requests for the races.
    const collectors = Array.from({ length: N }, (_, i) =>
      `(${lit(collectorId(i + 1))}, 'Racer ${i + 1}', 'Racer', '0807000000${i}', 'racer${i + 1}@test.local', '1 Depot Rd', ARRAY['Ado-Ekiti'], ARRAY['HOUSEHOLD'], 1, 1, 1, 'Active')`,
    ).join(",\n");
    const requests = Array.from({ length: ROUNDS * 4 }, (_, i) =>
      `(${lit(requestId(i + 1))}, 'CR-20260102-${String(i + 1).padStart(4, "0")}', 'tok-conc-${i + 1}', 'Racer Person', '08012345678', NULL, '1 Test Street', 'Ado-Ekiti', 'HOUSEHOLD', '2 bags', CURRENT_DATE, 'Morning', NULL, ${i % 2 ? "'UNDER_REVIEW'" : "'PENDING'"})`,
    ).join(",\n");
    admin(
      `INSERT INTO collectors (id, business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation, status) VALUES ${collectors};
       INSERT INTO collection_requests (id, request_number, tracking_token, full_name, phone, customer_id, pickup_address, lga, waste_type, estimated_quantity, preferred_pickup_date, preferred_pickup_time, collector_id, status) VALUES ${requests};`,
      db,
    );
  }, 120_000);

  afterAll(() => {
    if (db) dropDatabase(db);
  });

  it("service_role can run the guarded UPDATEs (harness sanity)", async () => {
    const r = requestId(ROUNDS * 4); // reserved for sanity, not reused below
    const [n] = await race([openPoolAccept(r, collectorId(1))]);
    expect(n).toBe(1);
    expect(row(r)).toEqual(["ACCEPTED", collectorId(1)]);
  }, 60_000);

  it(`open-pool accept: ${N} parallel sessions, exactly one row updated, repeated over ${ROUNDS - 1} rounds`, async () => {
    for (let round = 0; round < ROUNDS - 1; round++) {
      const req = requestId(round + 1);
      const counts = await race(Array.from({ length: N }, (_, i) => openPoolAccept(req, collectorId(i + 1))));
      expect(counts.filter((c) => c === 1)).toHaveLength(1);
      expect(counts.filter((c) => c === 0)).toHaveLength(N - 1);
      const [status, owner] = row(req);
      expect(status).toBe("ACCEPTED");
      expect(owner).toBe(collectorId(counts.indexOf(1) + 1));
      expect(adminScalar(`SELECT count(*) FROM collection_requests WHERE id = ${lit(req)} AND collector_id IS NOT NULL`, db)).toBe("1");
    }
  }, 180_000);

  it("same collector from several sessions: still exactly one row updated", async () => {
    const req = requestId(ROUNDS + 1);
    const counts = await race(Array.from({ length: 4 }, () => openPoolAccept(req, collectorId(1))));
    expect(counts.filter((c) => c === 1)).toHaveLength(1);
    expect(counts.filter((c) => c === 0)).toHaveLength(3);
    expect(row(req)).toEqual(["ACCEPTED", collectorId(1)]);
  }, 60_000);

  it("assigned-path accept: parallel sessions by the assigned collector, exactly one row updated", async () => {
    for (let round = 0; round < 2; round++) {
      const req = requestId(ROUNDS + 2 + round);
      admin(`UPDATE collection_requests SET collector_id = ${lit(collectorId(2))}, status = 'ASSIGNED', assigned_at = now() WHERE id = ${lit(req)}`, db);
      const counts = await race(Array.from({ length: 4 }, () => assignedAccept(req, collectorId(2))));
      expect(counts.filter((c) => c === 1)).toHaveLength(1);
      expect(counts.filter((c) => c === 0)).toHaveLength(3);
      expect(row(req)).toEqual(["ACCEPTED", collectorId(2)]);
    }
  }, 120_000);

  it("assigned-path accept by a different collector never matches", async () => {
    const req = requestId(ROUNDS + 4);
    admin(`UPDATE collection_requests SET collector_id = ${lit(collectorId(2))}, status = 'ASSIGNED', assigned_at = now() WHERE id = ${lit(req)}`, db);
    const counts = await race([assignedAccept(req, collectorId(3)), assignedAccept(req, collectorId(4))]);
    expect(counts).toEqual([0, 0]);
    expect(row(req)).toEqual(["ASSIGNED", collectorId(2)]);
  }, 60_000);

  it("open-pool accepts vs admin assign: exactly one winner, one collector_id", async () => {
    for (let round = 0; round < 2; round++) {
      const req = requestId(ROUNDS + 6 + round);
      const stmts = [
        adminAssign(req, collectorId(1)),
        ...Array.from({ length: 3 }, (_, i) => openPoolAccept(req, collectorId(i + 2))),
      ];
      const counts = await race(stmts);
      expect(counts.filter((c) => c === 1)).toHaveLength(1);
      expect(counts.filter((c) => c === 0)).toHaveLength(3);
      const [status, owner] = row(req);
      const w = counts.indexOf(1);
      expect(status).toBe(w === 0 ? "ASSIGNED" : "ACCEPTED");
      expect(owner).toBe(collectorId(w === 0 ? 1 : w + 1));
    }
  }, 120_000);

  it("fixtures untouched: the seeded PENDING fixture request is not affected by the races", () => {
    expect(row(FIX.requests.pending)).toEqual(["PENDING", null]);
  });
});
