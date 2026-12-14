/**
 * Static checks of `supabase/migrations/004_phase4_auth_self_service.sql`.
 * Reads the SQL text only; never connects to any database.
 *
 * Validates: Requirements 23.1, 23.2, 23.3, 24.2
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const MIGRATIONS = resolve(__dirname, "../../supabase/migrations");
const FILE = resolve(MIGRATIONS, "004_phase4_auth_self_service.sql");

/** Remove `--` line comments so prose in comments is not scanned as SQL. */
function stripComments(sql: string): string {
  return sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n");
}

describe("migration 004 (static)", () => {
  it("exists", () => {
    expect(existsSync(FILE)).toBe(true);
  });

  const raw = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
  const sql = stripComments(raw);

  it("contains no destructive statements", () => {
    const forbidden: [string, RegExp][] = [
      ["DROP TABLE", /\bDROP\s+TABLE\b/i],
      ["DROP COLUMN", /\bDROP\s+COLUMN\b/i],
      ["TRUNCATE", /\bTRUNCATE\b/i],
      ["RENAME", /\bRENAME\b/i],
      ["ALTER COLUMN ... TYPE", /\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i],
      ["DELETE FROM", /\bDELETE\s+FROM\b/i],
      ["UPDATE ... SET", /\bUPDATE\s+[\w."]+\s+SET\b/i],
    ];
    for (const [name, re] of forbidden) {
      expect(re.test(sql), `forbidden: ${name}`).toBe(false);
    }
  });

  it("guards CREATE TABLE / CREATE INDEX with IF NOT EXISTS", () => {
    const creates = sql.match(/\bCREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\b[^;]*/gi) ?? [];
    expect(creates.length).toBeGreaterThan(0);
    for (const c of creates) expect(c).toMatch(/IF\s+NOT\s+EXISTS/i);
    const adds = sql.match(/\bADD\s+COLUMN\b[^;]*/gi) ?? [];
    for (const a of adds) expect(a).toMatch(/IF\s+NOT\s+EXISTS/i);
  });

  it("guards every DROP POLICY with IF EXISTS and every CREATE POLICY with a preceding DROP", () => {
    const drops = sql.match(/\bDROP\s+POLICY\b[^;]*/gi) ?? [];
    expect(drops.length).toBeGreaterThan(0);
    for (const d of drops) expect(d).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS/i);

    const creates = [...sql.matchAll(/\bCREATE\s+POLICY\s+("[^"]+")\s+ON\s+(\w+)/gi)];
    expect(creates.length).toBeGreaterThan(0);
    for (const [, name, table] of creates) {
      const re = new RegExp(`DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+${name}\\s+ON\\s+${table}\\s*;`, "i");
      expect(re.test(sql), `${name} on ${table} lacks guarded DROP`).toBe(true);
    }
  });

  it("has no USING (true) policy for the authenticated role", () => {
    const policies = sql.match(/\bCREATE\s+POLICY\b[^;]*/gi) ?? [];
    for (const p of policies) {
      if (/\bTO\s+[^;]*\bauthenticated\b/i.test(p)) {
        expect(p, p).not.toMatch(/USING\s*\(\s*true\s*\)/i);
        expect(p, p).not.toMatch(/WITH\s+CHECK\s*\(\s*true\s*\)/i);
      }
    }
  });

  it("keeps the anon INSERT policies (defined in 001, not dropped by 004)", () => {
    const initial = readFileSync(resolve(MIGRATIONS, "001_initial_schema.sql"), "utf8");
    for (const t of ["customers", "collectors"]) {
      expect(initial).toMatch(
        new RegExp(`CREATE POLICY "Allow public insert" ON ${t}\\s+FOR INSERT TO anon`, "i")
      );
      expect(sql).not.toMatch(
        new RegExp(`DROP\\s+POLICY[^;]*"Allow public insert"[^;]*ON\\s+${t}`, "i")
      );
    }
    // anon is narrowed to INSERT on customers/collectors only.
    expect(sql).toMatch(/GRANT\s+INSERT\s+ON\s+customers\s+TO\s+anon\s*;/i);
    expect(sql).toMatch(/GRANT\s+INSERT\s+ON\s+collectors\s+TO\s+anon\s*;/i);
    const anonGrants = sql.match(/\bGRANT\b[^;]*\bTO\s+[^;]*\banon\b[^;]*/gi) ?? [];
    for (const g of anonGrants) {
      expect(g).toMatch(/GRANT\s+INSERT\s+ON\s+(customers|collectors)\s+TO\s+anon$/i);
    }
  });

  it("pins search_path on every SECURITY DEFINER function", () => {
    const fns = sql.match(/\bCREATE\s+(OR\s+REPLACE\s+)?FUNCTION\b[\s\S]*?\$\$\s*;/gi) ?? [];
    expect(fns.length).toBeGreaterThan(0);
    let definers = 0;
    for (const f of fns) {
      expect(f).toMatch(/CREATE\s+OR\s+REPLACE\s+FUNCTION/i);
      if (/SECURITY\s+DEFINER/i.test(f)) {
        definers++;
        expect(f).toMatch(/SET\s+search_path\s*=\s*public\s*,\s*pg_temp/i);
      }
    }
    expect(definers).toBe(fns.length);
    // Execute is revoked from PUBLIC/anon for every function.
    const revokes = sql.match(/REVOKE\s+EXECUTE\s+ON\s+FUNCTION[^;]*/gi) ?? [];
    expect(revokes.length).toBe(fns.length);
    for (const r of revokes) expect(r).toMatch(/FROM\s+PUBLIC\s*,\s*anon/i);
  });
  it("defines no non-admin SELECT policy on collection_requests", () => {
    const policies = sql.match(/\bCREATE\s+POLICY\b[^;]*/gi) ?? [];
    const onRequests = policies.filter((p) => /\bON\s+collection_requests\b/i.test(p));
    expect(onRequests.length).toBeGreaterThan(0);
    for (const p of onRequests) {
      if (/\bFOR\s+SELECT\b/i.test(p) && /\bTO\s+authenticated\b/i.test(p)) {
        expect(p, p).toMatch(/public\.is_admin\(\)/i);
      }
      expect(p, p).not.toMatch(/current_customer_id|current_collector_id|current_collector_service_areas/i);
    }
    for (const name of ["Customer select own requests", "Collector select own and eligible requests"]) {
      expect(sql).toMatch(new RegExp(`DROP\\s+POLICY\\s+IF\\s+EXISTS\\s+"${name}"\\s+ON\\s+collection_requests\\s*;`, "i"));
      expect(sql).not.toMatch(new RegExp(`CREATE\\s+POLICY\\s+"${name}"`, "i"));
    }
  });
});
