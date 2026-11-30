/**
 * Test helpers for the ephemeral local Postgres 17 RLS harness (Phase 4, task 7).
 *
 * The database is driven through `docker exec <container> psql` using
 * `child_process.execFileSync` (no shell, no new npm dependency, no `pg` driver).
 *
 * SAFETY GATE. Nothing here talks to a database unless ALL of these hold:
 *   - RLS_TEST_DATABASE_URL is set, is a postgres:// URL, host is 127.0.0.1 or
 *     localhost, port is explicit and is not 5432, the database is exactly
 *     `cleancall_rls_test`, and the user is `postgres`.
 *   - The container name (RLS_TEST_CONTAINER, default `cleancall-rls-pg`) starts
 *     with `cleancall-rls-`, carries the label `cleancall.rls-harness=true`, is
 *     running, and publishes the URL's port on 127.0.0.1 only.
 *   - The target database carries the marker comment `cleancall-rls-throwaway`
 *     written by tests/rls/init/00-auth-stub.sql.
 * These helpers never read `.db.local`, `.env*`, NEXT_PUBLIC_SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY or any production credential. The only environment
 * variables consulted are RLS_TEST_DATABASE_URL and RLS_TEST_CONTAINER.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

export const BASE_DATABASE = "cleancall_rls_test";
export const CONTAINER_PREFIX = "cleancall-rls-";
export const DEFAULT_CONTAINER = "cleancall-rls-pg";
export const HARNESS_LABEL = "cleancall.rls-harness";
export const DB_MARKER = "cleancall-rls-throwaway";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../supabase/migrations");
const STUB_SQL = path.resolve(__dirname, "init/00-auth-stub.sql");

export const MIGRATION_FILES = [
  "001_initial_schema.sql",
  "002_phase2_admin.sql",
  "003_phase3_collection_requests.sql",
  "004_phase4_auth_self_service.sql",
] as const;

/** Gate for `describe.skipIf(!hasRlsDb)`. True only when the env var is set. */
export const hasRlsDb = !!process.env.RLS_TEST_DATABASE_URL;

// ---------------------------------------------------------------------------
// Safety gate (pure parts are unit-tested without a database)
// ---------------------------------------------------------------------------

export interface RlsConfig {
  host: string;
  port: number;
  user: string;
  database: string;
  container: string;
}

export function parseRlsDatabaseUrl(
  url: string | undefined,
  container: string = DEFAULT_CONTAINER
): RlsConfig {
  if (!url) throw new Error("RLS_TEST_DATABASE_URL is not set; refusing to run.");
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("RLS_TEST_DATABASE_URL is not a valid URL; refusing to run.");
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
    throw new Error("RLS_TEST_DATABASE_URL must be a postgres:// URL; refusing to run.");
  }
  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
    throw new Error(
      `Refusing to run: host "${u.hostname}" is not 127.0.0.1/localhost (only the local throwaway container is allowed).`
    );
  }
  if (!u.port || Number(u.port) === 5432) {
    throw new Error("Refusing to run: the URL needs an explicit non-default port (not 5432).");
  }
  const database = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (database !== BASE_DATABASE) {
    throw new Error(`Refusing to run: database must be "${BASE_DATABASE}", got "${database}".`);
  }
  const user = decodeURIComponent(u.username);
  if (user !== "postgres") {
    throw new Error(`Refusing to run: user must be "postgres" for the harness, got "${user}".`);
  }
  if (!container.startsWith(CONTAINER_PREFIX)) {
    throw new Error(`Refusing to run: container name must start with "${CONTAINER_PREFIX}".`);
  }
  if (!/^[a-z0-9][a-z0-9_.-]*$/.test(container)) {
    throw new Error("Refusing to run: container name has unexpected characters.");
  }
  return { host: u.hostname, port: Number(u.port), user, database, container };
}

/** A harness database: the base one or `<base>_<suffix>` scratch databases. */
export function isHarnessDatabaseName(name: string): boolean {
  return name === BASE_DATABASE || new RegExp(`^${BASE_DATABASE}_[a-z0-9_]{1,40}$`).test(name);
}

let cachedConfig: RlsConfig | null = null;

function docker(args: string[], input?: string): string {
  return execFileSync("docker", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Validates the env var and the container once, then returns the config. */
export function getRlsConfig(): RlsConfig {
  if (cachedConfig) return cachedConfig;
  const cfg = parseRlsDatabaseUrl(
    process.env.RLS_TEST_DATABASE_URL,
    process.env.RLS_TEST_CONTAINER || DEFAULT_CONTAINER
  );
  let info: Array<{
    State: { Running: boolean };
    Config: { Labels: Record<string, string> | null };
    NetworkSettings: { Ports: Record<string, Array<{ HostIp: string; HostPort: string }> | null> };
  }>;
  try {
    info = JSON.parse(docker(["inspect", cfg.container]));
  } catch {
    throw new Error(`Refusing to run: container "${cfg.container}" not found. Start it with tests/rls/harness.sh up.`);
  }
  const c = info[0];
  if (c.Config.Labels?.[HARNESS_LABEL] !== "true") {
    throw new Error(`Refusing to run: container "${cfg.container}" lacks the ${HARNESS_LABEL}=true label.`);
  }
  if (!c.State.Running) throw new Error(`Container "${cfg.container}" is not running.`);
  const bindings = c.NetworkSettings.Ports["5432/tcp"] ?? [];
  const ok =
    bindings.length > 0 &&
    bindings.every((b) => b.HostIp === "127.0.0.1") &&
    bindings.some((b) => Number(b.HostPort) === cfg.port);
  if (!ok) {
    throw new Error(
      `Refusing to run: container must publish 5432 on 127.0.0.1:${cfg.port} only (found ${JSON.stringify(bindings)}).`
    );
  }
  const marker = psqlRaw(cfg, cfg.database, cfg.user, "SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname = current_database();");
  if (marker.rows[0]?.[0] !== DB_MARKER) {
    throw new Error(`Refusing to run: database lacks the "${DB_MARKER}" marker comment.`);
  }
  cachedConfig = cfg;
  return cfg;
}

// ---------------------------------------------------------------------------
// psql runner
// ---------------------------------------------------------------------------

const FS = "\x1f";
const RS = "\x1e";
const RC_MARKER = "@@RC@@";

export type Row = Array<string | null>;
export interface QueryResult {
  rows: Row[];
  rowCount: number;
}

function psqlRaw(
  cfg: RlsConfig,
  database: string,
  user: string,
  script: string,
  vars: Record<string, string> = {},
  extraArgs: string[] = []
): QueryResult {
  const args = [
    "exec", "-i", "-e", "PGOPTIONS=-c client_min_messages=warning", cfg.container,
    "psql", "-X", "-q", "-t", "-A", "-F", FS, "-R", RS, "-P", "null=\\N",
    "-v", "ON_ERROR_STOP=1", "-U", user, "-d", database, ...extraArgs,
  ];
  for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
  args.push("-f", "-");
  const out = docker(args, script);
  const idx = out.lastIndexOf(RC_MARKER);
  const body = idx >= 0 ? out.slice(0, idx) : out;
  const rowCount = idx >= 0 ? Number(out.slice(idx + RC_MARKER.length).trim()) : 0;
  const trimmed = body.replace(/\n$/, "");
  const rows: Row[] =
    trimmed === ""
      ? []
      : trimmed
          .split(RS)
          .filter((r) => r !== "" && r !== "\n")
          .map((r) => r.replace(/^\n/, "").split(FS).map((v) => (v === "\\N" ? null : v)));
  return { rows, rowCount: Number.isNaN(rowCount) ? rows.length : rowCount };
}

function withTrailer(sql: string): string {
  return `${sql.trim().replace(/;?\s*$/, ";")}\n\\echo ${RC_MARKER} :ROW_COUNT\n`;
}

/** Run SQL as the `postgres` superuser (fixtures, introspection, migrations). Throws on error. */
export function admin(sql: string, database: string = BASE_DATABASE): QueryResult {
  const cfg = getRlsConfig();
  if (!isHarnessDatabaseName(database)) throw new Error(`Refusing database "${database}".`);
  return psqlRaw(cfg, database, cfg.user, withTrailer(sql));
}

/** First column of the first row, or null. */
export function adminScalar(sql: string, database: string = BASE_DATABASE): string | null {
  return admin(sql, database).rows[0]?.[0] ?? null;
}

export type DbRole = "anon" | "authenticated" | "service_role";
export type JwtClaims = Record<string, unknown> | null;

export interface RoleResult extends QueryResult {
  /** psql stderr text when the statement failed (the transaction is rolled back). */
  error?: string;
}

/**
 * Runs `sql` the way PostgREST would for a request: inside one transaction,
 * `SET LOCAL ROLE <role>` and `set_config('request.jwt.claims', <claims>, true)`.
 * Rolls back afterwards unless `commit` is true. Errors (permission denied, RLS
 * violations, ...) are returned in `error`, not thrown. `claims = null` sends no JWT.
 */
export function asRole(
  role: DbRole,
  claims: JwtClaims,
  sql: string,
  opts: { commit?: boolean; database?: string } = {}
): RoleResult {
  if (!["anon", "authenticated", "service_role"].includes(role)) throw new Error(`bad role ${role}`);
  const database = opts.database ?? BASE_DATABASE;
  if (!isHarnessDatabaseName(database)) throw new Error(`Refusing database "${database}".`);
  const cfg = getRlsConfig();
  const setup = [
    "BEGIN;",
    `SET LOCAL ROLE ${role};`,
    claims === null
      ? "SELECT 1 AS _c \\gset"
      : "SELECT set_config('request.jwt.claims', :'claims', true) AS _c \\gset",
  ].join("\n");
  const script = `${setup}\n${withTrailer(sql)}${opts.commit ? "COMMIT;" : "ROLLBACK;"}\n`;
  try {
    const r = psqlRaw(cfg, database, "rls_login", script, claims === null ? {} : { claims: JSON.stringify(claims) });
    return r;
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    return { rows: [], rowCount: 0, error: (err.stderr || err.message).trim() };
  }
}

/** SQL string literal. */
export function lit(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

// ---------------------------------------------------------------------------
// JWT claim builders
// ---------------------------------------------------------------------------

export const adminClaims = (sub: string) => ({ sub, role: "authenticated", app_metadata: { role: "admin" } });
export const userClaims = (sub: string) => ({ sub, role: "authenticated", app_metadata: {} });
/** user_metadata is end-user editable and must never grant anything. */
export const userMetadataAdminClaims = (sub: string) => ({
  sub,
  role: "authenticated",
  user_metadata: { role: "admin" },
});

// ---------------------------------------------------------------------------
// Database lifecycle (fresh scratch databases inside the throwaway container)
// ---------------------------------------------------------------------------

/** Applies the auth stub (roles, auth schema, default grants). Idempotent. */
export function applyStub(database: string): void {
  const cfg = getRlsConfig();
  if (!isHarnessDatabaseName(database)) throw new Error(`Refusing database "${database}".`);
  psqlRaw(cfg, database, cfg.user, readFileSync(STUB_SQL, "utf8"), {}, ["--single-transaction"]);
}

/** Applies one migration file with ON_ERROR_STOP and --single-transaction. Returns after success, throws on SQL error. */
export function applyMigration(database: string, file: (typeof MIGRATION_FILES)[number]): void {
  const cfg = getRlsConfig();
  if (!isHarnessDatabaseName(database)) throw new Error(`Refusing database "${database}".`);
  psqlRaw(cfg, database, cfg.user, readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"), {}, ["--single-transaction"]);
}

/** Drops (if present) and recreates `<base>_<suffix>` as an empty database with the auth stub applied. */
export function createFreshDatabase(suffix: string): string {
  const name = `${BASE_DATABASE}_${suffix}`;
  if (!isHarnessDatabaseName(name) || name === BASE_DATABASE) throw new Error(`bad scratch suffix "${suffix}"`);
  const cfg = getRlsConfig();
  psqlRaw(cfg, "postgres", cfg.user, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE);\nCREATE DATABASE "${name}";\n`);
  applyStub(name);
  return name;
}

export function dropDatabase(name: string): void {
  if (!isHarnessDatabaseName(name) || name === BASE_DATABASE) throw new Error(`Refusing to drop "${name}".`);
  const cfg = getRlsConfig();
  psqlRaw(cfg, "postgres", cfg.user, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE);\n`);
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const FIX = {
  users: {
    admin: id(1),
    customer1: id(2),
    customer2: id(3),
    wmActive: id(4),
    wmPending: id(5),
    unlinked: id(6),
  },
  customers: { c1: id(101), c2: id(102), legacy: id(103) },
  collectors: { active: id(201), pending: id(202), legacy: id(203) },
  requests: {
    pending: id(301),
    underReview: id(302),
    assigned: id(303),
    accepted: id(304),
    enRoute: id(305),
    completed: id(306),
    cancelled: id(307),
    disputed: id(308),
    guest: id(309),
  },
  claimCodes: { customerLegacy: id(401), collectorLegacy: id(402) },
  notifications: { customer1: id(501), customer2: id(502), wmActive: id(503), admin: id(504) },
} as const;

/**
 * Wipes every Phase 1-4 table (and auth.users) in `database` and inserts a known
 * fixture set: 1 admin, 2 linked customers + 1 legacy customer, 2 linked
 * collectors (Active, Pending) + 1 legacy collector, a request in each of the 8
 * statuses plus a guest request, claim codes, notifications, a decline response,
 * activity rows and a login_attempts row. Requires migration 004 to be applied.
 */
export function seedFixtures(database: string = BASE_DATABASE): void {
  const U = FIX.users, C = FIX.customers, K = FIX.collectors, R = FIX.requests;
  const req = (n: string, rid: string, status: string, cust: string | null, coll: string | null, lga: string) =>
    `(${lit(rid)}, ${lit("CR-20260101-" + n)}, ${lit("tok-" + n)}, 'Fixture Person', '08012345678', ${cust ? lit(cust) : "NULL"}, '1 Test Street', ${lit(lga)}, 'HOUSEHOLD', '2 bags', CURRENT_DATE, 'Morning', ${coll ? lit(coll) : "NULL"}, ${lit(status)}, 'ADMIN-ONLY-NOTE')`;
  admin(
    `
TRUNCATE collection_request_responses, notifications, claim_codes, account_links, collection_requests,
         activity_log, login_attempts, customers, collectors, auth.users CASCADE;

INSERT INTO auth.users (id, email, raw_app_meta_data) VALUES
 (${lit(U.admin)}, 'admin@test.local', '{"role":"admin"}'),
 (${lit(U.customer1)}, 'c1@test.local', '{}'),
 (${lit(U.customer2)}, 'c2@test.local', '{}'),
 (${lit(U.wmActive)}, 'wm-active@test.local', '{}'),
 (${lit(U.wmPending)}, 'wm-pending@test.local', '{}'),
 (${lit(U.unlinked)}, 'nobody@test.local', '{}');

INSERT INTO customers (id, full_name, phone, email, address, lga, category, disposal_method, collection_frequency) VALUES
 (${lit(C.c1)}, 'Customer One', '08011111111', 'c1@test.local', '1 Test Street', 'Ado-Ekiti', 'Household', 'Burning', 'Weekly'),
 (${lit(C.c2)}, 'Customer Two', '08022222222', NULL, '2 Test Street', 'Ikere', 'Business', 'Burying', 'Daily'),
 (${lit(C.legacy)}, 'Legacy Customer', '08033333333', NULL, '3 Test Street', 'Oye', 'School', 'Other', 'Monthly');

INSERT INTO collectors (id, business_name, contact_person, phone, email, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation, status) VALUES
 (${lit(K.active)}, 'Active Haulers', 'Ada', '08044444444', 'active@test.local', '4 Depot Rd', ARRAY['Ado-Ekiti'], ARRAY['HOUSEHOLD'], 3, 1, 2, 'Active'),
 (${lit(K.pending)}, 'Pending Haulers', 'Bola', '08055555555', 'pending@test.local', '5 Depot Rd', ARRAY['Ado-Ekiti'], ARRAY['HOUSEHOLD'], 3, 1, 2, 'Pending'),
 (${lit(K.legacy)}, 'Legacy Haulers', 'Chi', '08066666666', 'legacy@test.local', '6 Depot Rd', ARRAY['Oye'], ARRAY['RECYCLABLE'], 3, 1, 2, 'Active');

INSERT INTO account_links (auth_user_id, role, customer_id, collector_id) VALUES
 (${lit(U.customer1)}, 'CUSTOMER', ${lit(C.c1)}, NULL),
 (${lit(U.customer2)}, 'CUSTOMER', ${lit(C.c2)}, NULL),
 (${lit(U.wmActive)}, 'WASTE_MANAGER', NULL, ${lit(K.active)}),
 (${lit(U.wmPending)}, 'WASTE_MANAGER', NULL, ${lit(K.pending)});

INSERT INTO collection_requests (id, request_number, tracking_token, full_name, phone, customer_id, pickup_address, lga, waste_type, estimated_quantity, preferred_pickup_date, preferred_pickup_time, collector_id, status, internal_notes) VALUES
 ${[
   req("0001", R.pending, "PENDING", C.c1, null, "Ado-Ekiti"),
   req("0002", R.underReview, "UNDER_REVIEW", C.c2, null, "Ikere"),
   req("0003", R.assigned, "ASSIGNED", C.c1, K.active, "Ado-Ekiti"),
   req("0004", R.accepted, "ACCEPTED", C.c2, K.active, "Ado-Ekiti"),
   req("0005", R.enRoute, "EN_ROUTE", C.c1, K.active, "Ado-Ekiti"),
   req("0006", R.completed, "COMPLETED", C.c2, K.active, "Ado-Ekiti"),
   req("0007", R.cancelled, "CANCELLED", C.c1, null, "Ado-Ekiti"),
   req("0008", R.disputed, "DISPUTED", C.c2, K.pending, "Ado-Ekiti"),
   req("0009", R.guest, "PENDING", null, null, "Oye"),
 ].join(",\n ")};

INSERT INTO claim_codes (id, record_kind, customer_id, collector_id, code_hash, expires_at) VALUES
 (${lit(FIX.claimCodes.customerLegacy)}, 'CUSTOMER', ${lit(C.legacy)}, NULL, repeat('a', 64), now() + interval '72 hours'),
 (${lit(FIX.claimCodes.collectorLegacy)}, 'COLLECTOR', NULL, ${lit(K.legacy)}, repeat('b', 64), now() + interval '72 hours');

INSERT INTO notifications (id, recipient_user_id, type, title, message, request_id) VALUES
 (${lit(FIX.notifications.customer1)}, ${lit(U.customer1)}, 'REQUEST_ASSIGNED', 'n1', 'for customer 1', ${lit(R.assigned)}),
 (${lit(FIX.notifications.customer2)}, ${lit(U.customer2)}, 'REQUEST_ASSIGNED', 'n2', 'for customer 2', ${lit(R.accepted)}),
 (${lit(FIX.notifications.wmActive)}, ${lit(U.wmActive)}, 'NEW_OPEN_REQUEST', 'n3', 'for active wm', ${lit(R.pending)}),
 (${lit(FIX.notifications.admin)}, ${lit(U.admin)}, 'NEW_REQUEST', 'n4', 'for admin', NULL);

INSERT INTO collection_request_responses (request_id, collector_id, decision) VALUES
 (${lit(R.pending)}, ${lit(K.active)}, 'DECLINED');

INSERT INTO activity_log (action_type, description, metadata) VALUES
 ('FIXTURE', 'fixture row 1', '{"n":1}'),
 ('FIXTURE', 'fixture row 2', '{"n":2}');

INSERT INTO login_attempts (email, attempt_count) VALUES ('admin@test.local', 1);
`,
    database
  );
}
