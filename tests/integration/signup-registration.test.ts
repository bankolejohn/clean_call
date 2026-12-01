/**
 * Task 15.7: sign-up and deferred registration completion.
 * Validates: Requirements 3.1-3.7, 4.1-4.4, 28, 31
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let authUser: Row | null = null;
const signUpCalls: Row[] = [];
let signUpError: Row | null = null;
let failNextInsert: { table: string; code: string } | null = null;

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (n: string) => (n === "x-forwarded-for" ? "1.2.3.4" : n === "host" ? "localhost" : null),
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: authUser } }),
      signUp: async (args: Row) => {
        signUpCalls.push(args);
        return { data: {}, error: signUpError };
      },
    },
  }),
}));

vi.mock("@/lib/supabase/service", () => {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let op = "select";
    let payload: Row = {};
    const b: Record<string, unknown> = {};
    const matches = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    b.select = () => b;
    b.limit = () => b;
    b.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), b);
    b.ilike = (k: string, v: string) => (
      filters.push((r) => String(r[k] ?? "").toLowerCase() === v.toLowerCase()), b
    );
    b.insert = (row: Row) => ((op = "insert"), (payload = row), b);
    b.delete = () => ((op = "delete"), b);
    const run = () => {
      if (op === "insert") {
        if (failNextInsert?.table === table) {
          const code = failNextInsert.code;
          failNextInsert = null;
          return { data: null, error: { code } };
        }
        const t = (db[table] ??= []);
        if (table === "account_links" && t.some((r) => r.auth_user_id === payload.auth_user_id)) {
          return { data: null, error: { code: "23505" } };
        }
        const row = { id: `${table}-${t.length + 1}`, ...payload };
        t.push(row);
        return { data: row, error: null };
      }
      if (op === "delete") {
        db[table] = (db[table] ?? []).filter((r) => !matches().includes(r));
        return { data: null, error: null };
      }
      return { data: matches(), error: null };
    };
    b.single = async () => run();
    b.maybeSingle = async () => ({ data: matches()[0] ?? null, error: null });
    b.upsert = async (row: Row) => {
      const t = (db[table] ??= []);
      const i = t.findIndex((r) => r.email === row.email);
      if (i >= 0) t[i] = { ...t[i], ...row };
      else t.push(row);
      return { error: null };
    };
    b.then = (f: (v: unknown) => unknown) => Promise.resolve(run()).then(f);
    return b;
  };
  return { createServiceClient: () => ({ from }) };
});

import { signUpCustomer, signUpWasteManager } from "@/lib/actions/sign-up";
import { completeRegistration } from "@/lib/actions/complete-registration";

const fd = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) {
    if (Array.isArray(v)) v.forEach((x) => f.append(k, x));
    else f.append(k, v);
  }
  return f;
};

const customerForm = (over: Record<string, string> = {}) =>
  fd({
    full_name: "Ada Obi",
    phone: "08012345678",
    email: "Ada@Example.com",
    address: "1 Main St",
    lga: "Ado-Ekiti",
    category: "Household",
    disposal_method: "Burning",
    collection_frequency: "Weekly",
    password: "password123",
    ...over,
  });

const wmForm = (over: Record<string, string> = {}) =>
  fd({
    business_name: "Clean Co",
    contact_person: "Bola",
    phone: "08098765432",
    email: "wm@example.com",
    business_address: "2 Biz Rd",
    staff_count: "5",
    vehicle_count: "2",
    years_in_operation: "3",
    service_areas: ["Ado-Ekiti"],
    waste_types: ["RECYCLABLE"],
    password: "password123",
    ...over,
  });

const verified = (meta: Row, over: Row = {}) => ({
  id: "user-1",
  email: "ada@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  user_metadata: meta,
  ...over,
});

const customerMeta = () => signUpCalls[0].options as { data: Row };

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  signUpCalls.length = 0;
  authUser = null;
  signUpError = null;
  failNextInsert = null;
  process.env.SELF_SERVICE_ENABLED = "true";
});
afterEach(() => {
  delete process.env.SELF_SERVICE_ENABLED;
});

describe("sign-up", () => {
  it("returns the generic message and creates no customers/collectors row", async () => {
    const r = await signUpCustomer(customerForm());
    expect(r).toMatchObject({ success: true, error: MESSAGES.REGISTRATION_GENERIC });
    expect(db.customers ?? []).toHaveLength(0);
    expect(db.account_links ?? []).toHaveLength(0);
    const call = signUpCalls[0] as { email: string; options: { data: Row; emailRedirectTo: string } };
    expect(call.email).toBe("ada@example.com");
    expect(call.options.emailRedirectTo).toMatch(/\/auth\/callback$/);
    expect(call.options.data.intended_role).toBe("CUSTOMER");
    expect(call.options.data).not.toHaveProperty("password");

    const w = await signUpWasteManager(wmForm());
    expect(w.success).toBe(true);
    expect(db.collectors ?? []).toHaveLength(0);
    expect((signUpCalls[1].options as { data: Row }).data.intended_role).toBe("WASTE_MANAGER");
  });

  it("responds identically whether or not the email already exists", async () => {
    const fresh = await signUpCustomer(customerForm());
    signUpError = { status: 422, code: "user_already_exists", message: "exists" };
    const existing = await signUpCustomer(customerForm());
    expect(existing).toEqual(fresh);
  });

  it("rejects short passwords and invalid fields with field errors", async () => {
    const r = await signUpCustomer(customerForm({ password: "short", lga: "Nowhere" }));
    expect(r.success).toBe(false);
    expect(r.fieldErrors).toHaveProperty("password");
    expect(r.fieldErrors).toHaveProperty("lga");
    expect(signUpCalls).toHaveLength(0);
  });

  it("is blocked when the self-service switch is off", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    const r = await signUpCustomer(customerForm());
    expect(r.success).toBe(false);
    expect(signUpCalls).toHaveLength(0);
    expect((await signUpWasteManager(wmForm())).success).toBe(false);
    expect((await completeRegistration()).success).toBe(false);
  });
});

describe("completeRegistration", () => {
  const customerUser = async (over: Row = {}) => {
    await signUpCustomer(customerForm());
    authUser = verified(customerMeta().data, over);
  };

  it("creates the customer (status New) and link once, idempotently", async () => {
    await customerUser();
    const r1 = await completeRegistration();
    expect(r1).toEqual({ success: true, redirectTo: "/customer/dashboard" });
    expect(db.customers).toHaveLength(1);
    expect(db.customers[0]).toMatchObject({ status: "New", phone: "08012345678", email: "ada@example.com" });
    expect(db.account_links).toHaveLength(1);
    expect(db.account_links[0]).toMatchObject({ role: "CUSTOMER", customer_id: db.customers[0].id });
    expect(db.activity_log[0]).toMatchObject({
      action_type: "customer_account_activated",
      actor_user_id: "user-1",
      actor_role: "CUSTOMER",
    });

    const r2 = await completeRegistration();
    expect(r2.redirectTo).toBe("/customer/dashboard");
    expect(db.customers).toHaveLength(1);
    expect(db.account_links).toHaveLength(1);
    expect(db.activity_log).toHaveLength(1);
  });

  it("creates a Waste Manager as Pending even if metadata says otherwise", async () => {
    await signUpWasteManager(wmForm());
    const data = { ...(signUpCalls[0].options as { data: Row }).data, status: "Active" };
    authUser = verified(data, { email: "wm@example.com" });
    const r = await completeRegistration();
    expect(r.redirectTo).toBe("/waste-manager/dashboard");
    expect(db.collectors).toHaveLength(1);
    expect(db.collectors[0].status).toBe("Pending");
    expect(db.account_links[0]).toMatchObject({ role: "WASTE_MANAGER", collector_id: db.collectors[0].id });
    expect(db.activity_log[0].action_type).toBe("waste_manager_account_activated");
  });

  it("routes a legacy phone or email match to claim without inserting", async () => {
    db.customers = [{ id: "legacy", phone: "08012345678", email: null }];
    await customerUser();
    const r = await completeRegistration();
    expect(r).toMatchObject({ success: false, redirectTo: "/claim" });
    expect(db.customers).toHaveLength(1);
    expect(db.account_links ?? []).toHaveLength(0);

    db.customers = [{ id: "legacy2", phone: "08000000000", email: "ADA@example.com" }];
    expect((await completeRegistration()).redirectTo).toBe("/claim");
    expect(db.customers).toHaveLength(1);

    db.collectors = [{ id: "c0", email: "wm@example.com" }];
    await signUpWasteManager(wmForm());
    authUser = verified((signUpCalls.at(-1)!.options as { data: Row }).data, { email: "wm@example.com" });
    expect((await completeRegistration()).redirectTo).toBe("/claim");
    expect(db.collectors).toHaveLength(1);
  });

  it("routes a 23505 race to claim", async () => {
    await customerUser();
    failNextInsert = { table: "customers", code: "23505" };
    const r = await completeRegistration();
    expect(r).toMatchObject({ success: false, redirectTo: "/claim" });
    expect(db.account_links ?? []).toHaveLength(0);
  });

  it("rejects a forged intended_role and never creates ADMIN access", async () => {
    await customerUser();
    for (const forged of ["admin", "ADMIN", "", undefined]) {
      authUser = verified({ ...(authUser!.user_metadata as Row), intended_role: forged });
      const r = await completeRegistration();
      expect(r.success).toBe(false);
    }
    expect(db.customers ?? []).toHaveLength(0);
    expect(db.account_links ?? []).toHaveLength(0);
  });

  it("rejects tampered metadata that fails re-validation", async () => {
    await customerUser();
    authUser = verified({ ...(authUser!.user_metadata as Row), lga: "Atlantis" });
    expect((await completeRegistration()).success).toBe(false);
    expect(db.customers ?? []).toHaveLength(0);
  });

  it("does not complete for an unverified email or no session", async () => {
    await customerUser({ email_confirmed_at: null });
    const r = await completeRegistration();
    expect(r.success).toBe(false);
    expect(db.customers ?? []).toHaveLength(0);
    authUser = null;
    expect((await completeRegistration()).success).toBe(false);
  });
});
