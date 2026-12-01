/**
 * Task 15.8: role-aware login, logout, recovery, password update, email change.
 *
 * Validates: Requirements 20.3, 21.7, 26, 27, 28, 31
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";
import { SELF_SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/config/self-service";
import { getHomeForRole } from "@/lib/auth/home";

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const touched: string[] = [];

class Query {
  private filters: Array<(r: Row) => boolean> = [];
  private op: "select" | "insert" | "upsert" = "select";
  private payload: Row = {};
  private conflict = "";
  constructor(private table: string) {}
  select() { return this; }
  insert(p: Row) { this.op = "insert"; this.payload = p; return this; }
  upsert(p: Row, o: { onConflict: string }) { this.op = "upsert"; this.payload = p; this.conflict = o.onConflict; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  private run() {
    touched.push(`${this.op}:${this.table}`);
    const rows = (db[this.table] ??= []);
    if (this.op === "insert") { rows.push({ ...this.payload }); return { data: null, error: null }; }
    if (this.op === "upsert") {
      const ex = rows.find((r) => r[this.conflict] === this.payload[this.conflict]);
      if (ex) Object.assign(ex, this.payload); else rows.push({ ...this.payload });
      return { data: null, error: null };
    }
    const m = rows.filter((r) => this.filters.every((f) => f(r)));
    return { data: m[0] ?? null, error: m[0] ? null : { code: "PGRST116" } };
  }
  single() { return Promise.resolve(this.run()); }
  maybeSingle() { return Promise.resolve(this.run()); }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
}

const signIn = vi.fn();
const signOut = vi.fn(async () => ({ error: null }));
const getUser = vi.fn();
const updateUser = vi.fn();
const resetPasswordForEmail = vi.fn();
const sessionCtx = vi.fn();

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": "9.9.9.9", host: "app.test" })),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { signInWithPassword: signIn, signOut, getUser, updateUser, resetPasswordForEmail },
  })),
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: vi.fn(() => ({ from: (t: string) => new Query(t) })),
}));
vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: () => sessionCtx(),
}));

import {
  loginUser, logoutUser, requestPasswordRecovery, updatePassword, requestEmailChange,
} from "@/lib/actions/user-auth";

const form = (email: string, password: string) => {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  return f;
};
const ctx = (role: any) => ({ userId: "u1", role, customerId: null, collectorId: null, collectorStatus: null });
const okSignIn = (confirmed = true) =>
  signIn.mockResolvedValue({
    data: { user: { id: "u1", email_confirmed_at: confirmed ? "2024-01-01" : null } },
    error: null,
  });
const redirectOf = async (p: Promise<unknown>) => {
  try { await p; } catch (e: any) { return String(e.message).replace("NEXT_REDIRECT:", ""); }
  return null;
};

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  touched.length = 0;
  vi.clearAllMocks();
  process.env.SELF_SERVICE_ENABLED = "true";
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  updateUser.mockResolvedValue({ error: null });
  resetPasswordForEmail.mockResolvedValue({ error: null });
});
afterEach(() => { delete process.env.SELF_SERVICE_ENABLED; });

describe("getHomeForRole", () => {
  it("maps each role and the roleless case", () => {
    expect(getHomeForRole("ADMIN")).toBe("/admin/dashboard");
    expect(getHomeForRole("CUSTOMER")).toBe("/customer/dashboard");
    expect(getHomeForRole("WASTE_MANAGER")).toBe("/waste-manager/dashboard");
    expect(getHomeForRole(null)).toBe("/claim");
  });
});

describe("loginUser: role-aware redirect", () => {
  it.each([
    ["ADMIN", "/admin/dashboard"],
    ["CUSTOMER", "/customer/dashboard"],
    ["WASTE_MANAGER", "/waste-manager/dashboard"],
    [null, "/claim"],
  ])("role %s -> %s", async (role, path) => {
    okSignIn();
    sessionCtx.mockResolvedValue(ctx(role));
    expect(await redirectOf(loginUser(form("a@b.com", "password123")))).toBe(path);
  });

  it("records login activity with the actor for customer and waste manager only", async () => {
    okSignIn();
    sessionCtx.mockResolvedValue(ctx("CUSTOMER"));
    await redirectOf(loginUser(form("a@b.com", "password123")));
    sessionCtx.mockResolvedValue(ctx("WASTE_MANAGER"));
    await redirectOf(loginUser(form("c@d.com", "password123")));
    sessionCtx.mockResolvedValue(ctx("ADMIN"));
    await redirectOf(loginUser(form("e@f.com", "password123")));
    expect(db.activity_log.map((r) => [r.action_type, r.actor_user_id, r.actor_role])).toEqual([
      ["customer_login", "u1", "CUSTOMER"],
      ["waste_manager_login", "u1", "WASTE_MANAGER"],
    ]);
  });
});

describe("loginUser: failures", () => {
  it("returns the same generic message for every failure mode", async () => {
    const messages: string[] = [];
    // wrong password / unknown email (provider gives the same error)
    signIn.mockResolvedValue({ data: {}, error: { status: 400, message: "Invalid login credentials" } });
    messages.push((await loginUser(form("a@b.com", "wrongpass1"))).error!);
    // unverified email
    okSignIn(false);
    messages.push((await loginUser(form("u@b.com", "password123"))).error!);
    // verified but no session context (no role resolvable)
    okSignIn();
    sessionCtx.mockResolvedValue(null);
    messages.push((await loginUser(form("n@b.com", "password123"))).error!);
    // invalid input
    messages.push((await loginUser(form("not-an-email", "x"))).error!);
    expect(new Set(messages)).toEqual(new Set([MESSAGES.LOGIN_INVALID_CREDENTIALS]));
    expect(signOut).toHaveBeenCalled();
  });

  it("reports provider outages with the unavailable message", async () => {
    signIn.mockResolvedValue({ data: {}, error: { status: 503 } });
    expect((await loginUser(form("a@b.com", "password123"))).error).toBe(MESSAGES.AUTH_SERVICE_UNAVAILABLE);
  });

  it("locks out after 5 failures with the rate-limit message", async () => {
    signIn.mockResolvedValue({ data: {}, error: { status: 400 } });
    for (let i = 0; i < 5; i++) await loginUser(form("a@b.com", "wrongpass1"));
    signIn.mockClear();
    const r = await loginUser(form("a@b.com", "wrongpass1"));
    expect(r.error).toBe(MESSAGES.AUTH_RATE_LIMITED);
    expect(signIn).not.toHaveBeenCalled();
  });
});

describe("loginUser: Self_Service_Switch", () => {
  it("blocks customer and waste manager when off, and signs them out", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    okSignIn();
    for (const role of ["CUSTOMER", "WASTE_MANAGER"]) {
      sessionCtx.mockResolvedValue(ctx(role));
      const r = await loginUser(form("a@b.com", "password123"));
      expect(r).toEqual({ success: false, error: SELF_SERVICE_UNAVAILABLE_MESSAGE });
    }
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(db.activity_log ?? []).toHaveLength(0);
  });

  it("never blocks the admin", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    okSignIn();
    sessionCtx.mockResolvedValue(ctx("ADMIN"));
    expect(await redirectOf(loginUser(form("a@b.com", "password123")))).toBe("/admin/dashboard");
  });
});

describe("logoutUser", () => {
  it("signs out and redirects to /login", async () => {
    expect(await redirectOf(logoutUser())).toBe("/login");
    expect(signOut).toHaveBeenCalled();
  });
});

describe("requestPasswordRecovery", () => {
  it("gives the same response for existing and nonexistent emails", async () => {
    const a = await requestPasswordRecovery("exists@b.com");
    resetPasswordForEmail.mockResolvedValue({ error: { status: 400, message: "User not found" } });
    const b = await requestPasswordRecovery("ghost@b.com");
    const c = await requestPasswordRecovery("not-an-email");
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(a.message).toBe(MESSAGES.RECOVERY_GENERIC);
    expect(resetPasswordForEmail).toHaveBeenCalledWith(
      "ghost@b.com",
      expect.objectContaining({ redirectTo: expect.stringContaining("/auth/callback?type=recovery") })
    );
  });

  it("is rate limited but responds identically", async () => {
    let last: any;
    for (let i = 0; i < 8; i++) last = await requestPasswordRecovery("a@b.com");
    expect(last.message).toBe(MESSAGES.RECOVERY_GENERIC);
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(5);
  });

  it("does not log tokens, passwords or provider messages", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    resetPasswordForEmail.mockResolvedValue({ error: { status: 429, message: "token=SECRET-TOKEN" } });
    await requestPasswordRecovery("a@b.com");
    sessionCtx.mockResolvedValue(null);
    signIn.mockResolvedValue({ data: {}, error: { status: 400, message: "pw=hunter2hunter2" } });
    await loginUser(form("a@b.com", "hunter2hunter2"));
    const out = JSON.stringify([...spy.mock.calls, ...log.mock.calls]);
    expect(out).not.toContain("SECRET-TOKEN");
    expect(out).not.toContain("hunter2");
    spy.mockRestore();
    log.mockRestore();
  });
});

describe("updatePassword", () => {
  it("rejects short passwords without calling the provider", async () => {
    const r = await updatePassword("short");
    expect(r.success).toBe(false);
    expect(r.fieldErrors?.password).toBeTruthy();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await updatePassword("longenough1")).success).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("updates the password and returns the role home", async () => {
    sessionCtx.mockResolvedValue(ctx("CUSTOMER"));
    const r = await updatePassword("longenough1");
    expect(updateUser).toHaveBeenCalledWith({ password: "longenough1" });
    expect(r).toEqual({ success: true, redirectTo: "/customer/dashboard" });
  });
});

describe("requestEmailChange", () => {
  it("uses the Supabase flow and never touches links or profile rows", async () => {
    db.account_links = [{ auth_user_id: "u1", customer_id: "c1" }];
    const before = JSON.stringify(db);
    const r = await requestEmailChange("new@b.com");
    expect(updateUser).toHaveBeenCalledWith({ email: "new@b.com" }, expect.any(Object));
    expect(r.message).toBe(MESSAGES.EMAIL_CHANGE_GENERIC);
    expect(JSON.stringify(db)).toBe(before);
    expect(touched.filter((t) => /account_links|customers|collectors/.test(t))).toEqual([]);
  });

  it("gives the same response when the provider rejects the address", async () => {
    updateUser.mockResolvedValue({ error: { status: 422, message: "already registered" } });
    const r = await requestEmailChange("taken@b.com");
    expect(r).toEqual({ success: true, message: MESSAGES.EMAIL_CHANGE_GENERIC });
  });

  it("rejects an invalid email", async () => {
    expect((await requestEmailChange("nope")).success).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
  });
});
