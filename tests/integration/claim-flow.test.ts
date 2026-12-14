/**
 * Integration tests for the verified-email and Claim_Code claim paths
 * (task 15.3 / 15.4; part of 15.10). Runs the real server actions against an
 * in-memory fake of the Supabase service client with the real unique constraints.
 *
 * Validates: Requirements 2.1-2.8, 2.10-2.13, 2.15, 2.16, 2.18, 4.7, 22
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashClaimCode } from "@/lib/auth/claim-codes";
import { MESSAGES } from "@/lib/constants/messages";
import { SELF_SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/config/self-service";

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
let idSeq = 0;
let authUser: Row | null = null;
const UNIQUE: Record<string, string[]> = {
  account_links: ["auth_user_id", "customer_id", "collector_id"],
  login_attempts: ["email"],
};

class Query {
  private op: "select" | "insert" | "update" | "upsert" = "select";
  private payload: Row = {};
  private filters: Array<(r: Row) => boolean> = [];
  private conflict?: string;
  constructor(private table: string) {}
  select() { return this; }
  insert(p: Row) { this.op = "insert"; this.payload = p; return this; }
  update(p: Row) { this.op = "update"; this.payload = p; return this; }
  upsert(p: Row, o?: { onConflict: string }) { this.op = "upsert"; this.payload = p; this.conflict = o?.onConflict; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gt(c: string, v: any) { this.filters.push((r) => new Date(r[c]) > new Date(v)); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  ilike(c: string, v: string) {
    const lit = v.replace(/\\(.)/g, "$1").toLowerCase();
    this.filters.push((r) => String(r[c] ?? "").toLowerCase() === lit);
    return this;
  }
  private run(): { data: any; error: any } {
    const rows = (db[this.table] ??= []);
    if (this.op === "insert") {
      for (const col of UNIQUE[this.table] ?? []) {
        if (this.payload[col] != null && rows.some((r) => r[col] === this.payload[col])) {
          return { data: null, error: { code: "23505" } };
        }
      }
      const row = { id: `id-${++idSeq}`, ...this.payload };
      rows.push(row);
      return { data: [row], error: null };
    }
    if (this.op === "upsert") {
      const key = this.conflict!;
      const ex = rows.find((r) => r[key] === this.payload[key]);
      if (ex) Object.assign(ex, this.payload); else rows.push({ ...this.payload });
      return { data: null, error: null };
    }
    const matched = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === "update") {
      matched.forEach((r) => Object.assign(r, this.payload));
    }
    return { data: matched, error: null };
  }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
  single() { const r = this.run(); return Promise.resolve(r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: { code: "PGRST116" } }); }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
}
const fakeService = { from: (t: string) => new Query(t) };

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": "1.2.3.4" })),
  cookies: vi.fn(async () => ({ getAll: () => [], set: vi.fn() })),
}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => fakeService }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: authUser }, error: null }) },
  }),
}));

import { previewEmailClaim, confirmEmailClaim } from "@/lib/actions/claim-by-verified-email";
import { redeemClaimCode } from "@/lib/actions/claim-by-code";

const verifiedUser = (id = "u1", email = "Ada@Example.com") => ({
  id, email, email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: {},
});
const customer = (id: string, email: string | null, extra: Row = {}) => ({
  id, email, full_name: "Ada Obi", phone: id, status: "Active", ...extra,
});
const collector = (id: string, email: string | null, extra: Row = {}) => ({
  id, email, business_name: "Clean Co", status: "Active", ...extra,
});
const addCode = (code: string, extra: Row) =>
  db.claim_codes.push({
    id: `cc-${code}`, record_kind: "CUSTOMER", customer_id: "c1", collector_id: null,
    code_hash: hashClaimCode(code), expires_at: new Date(Date.now() + 3600_000).toISOString(),
    used_at: null, ...extra,
  });
const activities = () => db.activity_log;
const types = () => activities().map((a) => a.action_type);

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, {
    customers: [customer("c1", "ada@example.com"), customer("c-noemail", null)],
    collectors: [collector("k1", "ada@example.com")],
    account_links: [], claim_codes: [], activity_log: [], login_attempts: [],
  });
  authUser = verifiedUser();
  process.env.SELF_SERVICE_ENABLED = "true";
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("verified-email claim", () => {
  it("claims a customer after preview + confirm, leaving the record unchanged", async () => {
    const before = JSON.stringify(db.customers);
    const p = await previewEmailClaim("CUSTOMER");
    expect(p.success).toBe(true);
    expect(db.account_links).toHaveLength(0); // nothing created before confirmation
    expect(p.preview?.maskedEmail).toBe("a***@example.com");
    const r = await confirmEmailClaim("CUSTOMER", p.preview!.recordId);
    expect(r.success).toBe(true);
    expect(db.account_links).toEqual([
      expect.objectContaining({ auth_user_id: "u1", role: "CUSTOMER", customer_id: "c1" }),
    ]);
    expect(JSON.stringify(db.customers)).toBe(before);
    expect(types()).toContain("customer_account_activated");
    expect(activities()[0]).toMatchObject({ actor_user_id: "u1", actor_role: "CUSTOMER" });
  });

  it("claims an Active collector and keeps status Active", async () => {
    const p = await previewEmailClaim("WASTE_MANAGER");
    const r = await confirmEmailClaim("WASTE_MANAGER", p.preview!.recordId);
    expect(r.success).toBe(true);
    expect(db.account_links[0]).toMatchObject({ role: "WASTE_MANAGER", collector_id: "k1" });
    expect(db.collectors[0].status).toBe("Active");
    expect(types()).toContain("waste_manager_account_activated");
  });

  it("rejects an unverified email", async () => {
    authUser = { ...verifiedUser(), email_confirmed_at: null };
    const r = await previewEmailClaim("CUSTOMER");
    expect(r).toEqual({ success: false, error: MESSAGES.VERIFY_EMAIL_BEFORE_CLAIM });
    expect(db.account_links).toHaveLength(0);
  });

  it("ignores a typed email: only the verified auth email is used", async () => {
    authUser = verifiedUser("u1", "nobody@example.com");
    // @ts-expect-error extra argument must be ignored
    const r = await previewEmailClaim("CUSTOMER", "ada@example.com");
    expect(r).toEqual({ success: false, error: MESSAGES.CLAIM_NO_MATCH });
  });

  it("matches case-insensitively", async () => {
    db.customers[0].email = "ADA@EXAMPLE.COM";
    expect((await previewEmailClaim("CUSTOMER")).success).toBe(true);
  });

  it("routes two matches to admin-assisted activation", async () => {
    db.customers.push(customer("c2", "ada@example.com"));
    const r = await previewEmailClaim("CUSTOMER");
    expect(r).toMatchObject({ success: false, error: MESSAGES.CONTACT_ADMIN_ACTIVATE, adminAssisted: true });
    expect(types()).toContain("claim_rejected");
  });

  it("rejects generically when the record is already claimed", async () => {
    db.account_links.push({ id: "l", auth_user_id: "other", role: "CUSTOMER", customer_id: "c1", collector_id: null });
    expect(await previewEmailClaim("CUSTOMER")).toEqual({ success: false, error: MESSAGES.CLAIM_NO_MATCH });
  });

  it("rejects when the auth user is already linked", async () => {
    db.account_links.push({ id: "l", auth_user_id: "u1", role: "WASTE_MANAGER", collector_id: "k1", customer_id: null });
    expect(await previewEmailClaim("CUSTOMER")).toEqual({ success: false, error: MESSAGES.CLAIM_NO_MATCH });
  });

  it("cannot claim a no-email record by email", async () => {
    db.customers = [customer("c-noemail", null)];
    expect(await previewEmailClaim("CUSTOMER")).toEqual({ success: false, error: MESSAGES.CLAIM_NO_MATCH });
  });

  it("rejects confirm with a record id other than the verified match", async () => {
    db.customers.push(customer("c9", "someone@else.com"));
    const r = await confirmEmailClaim("CUSTOMER", "c9");
    expect(r.success).toBe(false);
    expect(db.account_links).toHaveLength(0);
  });

  it("maps a unique-constraint race (23505) to the generic message", async () => {
    const p = await previewEmailClaim("CUSTOMER");
    // Another user claims the record between preview and confirm's insert.
    const orig = fakeService.from;
    fakeService.from = (t: string) => {
      const q = orig(t);
      if (t === "account_links") {
        const insert = q.insert.bind(q);
        q.insert = (pl: Row) => { db.account_links.push({ id: "race", auth_user_id: "x", role: "CUSTOMER", customer_id: "c1" }); return insert(pl); };
      }
      return q;
    };
    try {
      const r = await confirmEmailClaim("CUSTOMER", p.preview!.recordId);
      expect(r).toEqual({ success: false, error: MESSAGES.CLAIM_NO_MATCH });
    } finally { fakeService.from = orig; }
  });

  it("is blocked when the self-service switch is off", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    const r = await previewEmailClaim("CUSTOMER");
    expect(r).toEqual({ success: false, error: SELF_SERVICE_UNAVAILABLE_MESSAGE });
    expect(db.account_links).toHaveLength(0);
  });
});

describe("Claim_Code claim", () => {
  it("redeems a valid code, links the record, marks the code used", async () => {
    addCode("ABCD2345EFGH", {});
    const before = JSON.stringify(db.customers);
    const r = await redeemClaimCode("ABCD2345EFGH");
    expect(r.success).toBe(true);
    expect(db.account_links[0]).toMatchObject({ auth_user_id: "u1", role: "CUSTOMER", customer_id: "c1" });
    expect(db.claim_codes[0].used_at).not.toBeNull();
    expect(JSON.stringify(db.customers)).toBe(before);
    expect(types()).toContain("customer_account_activated");
  });

  it("works for a no-email record and a collector code", async () => {
    addCode("NOEMAIL2345A", { customer_id: "c-noemail" });
    addCode("COLLECT2345B", { record_kind: "COLLECTOR", customer_id: null, collector_id: "k1" });
    expect((await redeemClaimCode("NOEMAIL2345A")).success).toBe(true);
    authUser = verifiedUser("u2");
    expect((await redeemClaimCode("COLLECT2345B")).success).toBe(true);
    expect(db.collectors[0].status).toBe("Active");
    expect(types()).toContain("waste_manager_account_activated");
  });

  it("requires a verified contact", async () => {
    addCode("ABCD2345EFGH", {});
    authUser = { ...verifiedUser(), email_confirmed_at: null };
    expect(await redeemClaimCode("ABCD2345EFGH")).toEqual({ success: false, error: MESSAGES.VERIFY_EMAIL_BEFORE_CLAIM });
    expect(db.account_links).toHaveLength(0);
  });

  it("returns the identical message for unknown, expired, used and wrong-kind codes", async () => {
    addCode("EXPIRED2345A", { expires_at: new Date(Date.now() - 1000).toISOString() });
    addCode("USEDCODE234A", { used_at: new Date().toISOString() });
    addCode("COLLECT2345B", { record_kind: "COLLECTOR", customer_id: null, collector_id: "k1" });
    const results = [
      await redeemClaimCode("UNKNOWN23456"),
      await redeemClaimCode("EXPIRED2345A"),
      await redeemClaimCode("USEDCODE234A"),
      await redeemClaimCode("COLLECT2345B", "CUSTOMER"),
    ];
    for (const r of results) expect(r).toEqual({ success: false, error: MESSAGES.CLAIM_CODE_INVALID });
    expect(db.account_links).toHaveLength(0);
    expect(db.claim_codes[2].used_at).toBeNull(); // wrong-kind code not consumed
    expect(db.claim_codes[0].used_at).toBeNull(); // expired untouched
  });

  it("cannot be redeemed twice", async () => {
    addCode("ABCD2345EFGH", {});
    expect((await redeemClaimCode("ABCD2345EFGH")).success).toBe(true);
    authUser = verifiedUser("u2");
    expect(await redeemClaimCode("ABCD2345EFGH")).toEqual({ success: false, error: MESSAGES.CLAIM_CODE_INVALID });
    expect(db.account_links).toHaveLength(1);
  });

  it("rejects when the auth user is already linked and keeps the code usable", async () => {
    addCode("ABCD2345EFGH", {});
    db.account_links.push({ id: "l", auth_user_id: "u1", role: "WASTE_MANAGER", collector_id: "k1", customer_id: null });
    expect((await redeemClaimCode("ABCD2345EFGH")).success).toBe(false);
    expect(db.claim_codes[0].used_at).toBeNull();
  });

  it("rate limits after repeated failures, even for a valid code", async () => {
    for (let i = 0; i < 5; i++) await redeemClaimCode("WRONG2345678");
    addCode("ABCD2345EFGH", {});
    const r = await redeemClaimCode("ABCD2345EFGH");
    expect(r.success).toBe(false);
    expect(r.error).not.toBe(MESSAGES.CLAIM_CODE_INVALID);
    expect(db.account_links).toHaveLength(0);
  });

  it("resets the user counter on success", async () => {
    addCode("ABCD2345EFGH", {});
    await redeemClaimCode("WRONG2345678");
    await redeemClaimCode("ABCD2345EFGH");
    expect(db.login_attempts.find((a) => a.email === "claim:user:u1")?.attempt_count).toBe(0);
  });

  it("is blocked when the self-service switch is off", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    addCode("ABCD2345EFGH", {});
    expect(await redeemClaimCode("ABCD2345EFGH")).toEqual({ success: false, error: SELF_SERVICE_UNAVAILABLE_MESSAGE });
    expect(db.claim_codes[0].used_at).toBeNull();
  });

  it("never writes the code, its hash or tokens into the activity log", async () => {
    addCode("ABCD2345EFGH", {});
    await redeemClaimCode("WRONG2345678");
    await redeemClaimCode("ABCD2345EFGH");
    const dump = JSON.stringify(activities());
    expect(activities().length).toBeGreaterThan(0);
    for (const secret of ["ABCD2345EFGH", "WRONG2345678", hashClaimCode("ABCD2345EFGH"), hashClaimCode("WRONG2345678")]) {
      expect(dump).not.toContain(secret);
    }
  });
});
