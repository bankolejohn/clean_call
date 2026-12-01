// @vitest-environment node
/**
 * Task 15.9: profile update actions and loaders.
 * Validates: Requirements 20.1, 20.2, 20.4, 20.5, 20.6, 20.7, 20.8
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const updates: Array<{ table: string; patch: Row; filters: Array<[string, unknown]> }> = [];
const activity: Row[] = [];
let session: Record<string, unknown> | null = null;
let forceUpdateError: { code: string } | null = null;

vi.mock("@/lib/auth/session-context", () => ({ getSessionContext: async () => session }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "me@example.com" } } }) },
  }),
}));
vi.mock("@/lib/supabase/service", () => {
  const makeBuilder = (name: string) => {
    const preds: Array<(r: Row) => boolean> = [];
    const eqs: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.update = (p: Row) => ((patch = p), b);
    b.insert = (r: Row) => {
      if (name === "activity_log") activity.push(r);
      return Promise.resolve({ error: null });
    };
    b.eq = (c: string, v: unknown) => (preds.push((r) => r[c] === v), eqs.push([c, v]), b);
    b.neq = (c: string, v: unknown) => (preds.push((r) => r[c] !== v), b);
    b.maybeSingle = async () => {
      const found = (tables[name] ?? []).find((r) => preds.every((p) => p(r)));
      if (patch) {
        if (forceUpdateError) return { data: null, error: forceUpdateError };
        updates.push({ table: name, patch: { ...patch }, filters: eqs });
        if (!found) return { data: null, error: null };
        Object.assign(found, patch);
      }
      return { data: found ? { ...found } : null, error: null };
    };
    return b;
  };
  return { createServiceClient: () => ({ from: makeBuilder }) };
});

import { updateCustomerProfile, updateWasteManagerProfile } from "@/lib/actions/update-profile";
import { getCustomerProfile, getWasteManagerProfile } from "@/lib/profile/loaders";
import { MESSAGES } from "@/lib/constants/messages";

const CUSTOMER = { userId: "u1", role: "CUSTOMER", customerId: "c1", collectorId: null, collectorStatus: null };
const WM = { userId: "u1", role: "WASTE_MANAGER", customerId: null, collectorId: "w1", collectorStatus: null };

const fd = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) (Array.isArray(v) ? v : [v]).forEach((x) => f.append(k, x));
  return f;
};

const collector = (status: string): Row => ({
  id: "w1",
  status,
  auth_user_id: "auth-w1",
  business_name: "Old Biz",
  contact_person: "Ada",
  phone: "08011111111",
  business_address: "1 Road",
  service_areas: ["Ikere"],
  waste_types: ["General"],
  staff_count: 3,
  vehicle_count: 1,
  years_in_operation: 2,
  cac_number: "RC1",
  created_at: "2020-01-01",
});

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  updates.length = 0;
  activity.length = 0;
  forceUpdateError = null;
  session = null;
  tables.customers = [
    { id: "c1", full_name: "Me", phone: "08011111111", address: "A", lga: "Ikere", status: "Active", created_at: "x" },
    { id: "c2", full_name: "Other", phone: "08022222222", address: "B", lga: "Oye", status: "Active", created_at: "y" },
  ];
  tables.collectors = [collector("Pending"), { ...collector("Active"), id: "w2", business_name: "Other Biz" }];
});

describe("updateCustomerProfile", () => {
  it("updates own record only, scoped by session id, and logs without values", async () => {
    session = { ...CUSTOMER };
    const r = await updateCustomerProfile(fd({ full_name: "New Name", lga: "Oye" }));
    expect(r.success).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].filters).toEqual([["id", "c1"]]);
    expect(tables.customers[1].full_name).toBe("Other");
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ action_type: "profile_updated", actor_user_id: "u1", actor_role: "CUSTOMER" });
    expect(JSON.stringify(activity[0])).not.toContain("New Name");
    expect((activity[0].metadata as Row).changed_fields).toEqual(["full_name", "lga"]);
  });

  it("drops forbidden fields", async () => {
    session = { ...CUSTOMER };
    await updateCustomerProfile(
      fd({ full_name: "N", status: "Suspended", auth_user_id: "x", created_at: "z", role: "ADMIN", id: "c2", email: "a@b.co" })
    );
    expect(Object.keys(updates[0].patch)).toEqual(["full_name"]);
    expect(tables.customers[0].status).toBe("Active");
    expect(tables.customers[0].id).toBe("c1");
  });

  it("returns a generic phone message on pre-check collision", async () => {
    session = { ...CUSTOMER };
    const r = await updateCustomerProfile(fd({ phone: "0802 222 2222" }));
    expect(r.success).toBe(false);
    expect(r.fieldErrors?.phone).toBe(MESSAGES.PROFILE_PHONE_UNAVAILABLE);
    expect(JSON.stringify(r)).not.toMatch(/Other|c2|already/);
    expect(updates).toHaveLength(0);
    expect(activity).toHaveLength(0);
  });

  it("returns the same generic message on a 23505 race", async () => {
    session = { ...CUSTOMER };
    forceUpdateError = { code: "23505" };
    const r = await updateCustomerProfile(fd({ phone: "08033333333" }));
    expect(r.fieldErrors?.phone).toBe(MESSAGES.PROFILE_PHONE_UNAVAILABLE);
    expect(activity).toHaveLength(0);
  });

  it("returns validation errors as fieldErrors", async () => {
    session = { ...CUSTOMER };
    const r = await updateCustomerProfile(fd({ phone: "123", lga: "Nowhere", full_name: "" }));
    expect(r.success).toBe(false);
    expect(Object.keys(r.fieldErrors ?? {}).sort()).toEqual(["full_name", "lga", "phone"]);
    expect(updates).toHaveLength(0);
  });

  it("strips HTML from values", async () => {
    session = { ...CUSTOMER };
    await updateCustomerProfile(fd({ address: "<b>12</b> Road" }));
    expect(updates[0].patch.address).toBe("12 Road");
  });

  it("rejects unauthenticated, wrong role and roleless sessions", async () => {
    for (const s of [null, { ...WM }, { ...CUSTOMER, role: null, customerId: null }]) {
      session = s;
      const r = await updateCustomerProfile(fd({ full_name: "X" }));
      expect(r).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    }
    expect(updates).toHaveLength(0);
  });
});

describe("updateWasteManagerProfile", () => {
  it("ignores status, approval and link fields from a Pending manager", async () => {
    session = { ...WM };
    const r = await updateWasteManagerProfile(
      fd({ contact_person: "Bola", status: "Active", auth_user_id: "evil", created_at: "1999", role: "ADMIN", approved_at: "now" })
    );
    expect(r.success).toBe(true);
    expect(Object.keys(updates[0].patch)).toEqual(["contact_person"]);
    expect(updates[0].filters).toEqual([["id", "w1"]]);
    expect(tables.collectors[0].status).toBe("Pending");
    expect(tables.collectors[0].auth_user_id).toBe("auth-w1");
    expect(tables.collectors[0].created_at).toBe("2020-01-01");
    expect(tables.collectors[1].business_name).toBe("Other Biz");
  });

  it.each(["Verified", "Active"])("flags review-field changes on a %s collector and keeps status", async (status) => {
    tables.collectors[0] = collector(status);
    session = { ...WM };
    const r = await updateWasteManagerProfile(
      fd({ business_name: "Brand New Biz", service_areas: ["Ikere", "Oye"], contact_person: "Ada" })
    );
    expect(r.success).toBe(true);
    expect(updates[0].patch).not.toHaveProperty("status");
    expect(tables.collectors[0].status).toBe(status);
    const meta = activity[0].metadata as Row;
    expect(meta.admin_review_flag).toBe(true);
    expect(meta.review_flag).toBe(true);
    expect(meta.changed_fields).toEqual(["business_name", "service_areas"]);
    expect(JSON.stringify(activity[0])).not.toContain("Brand New Biz");
    expect(activity[0]).toMatchObject({ action_type: "profile_updated", actor_role: "WASTE_MANAGER" });
  });

  it("does not flag non-review fields on an Active collector", async () => {
    tables.collectors[0] = collector("Active");
    session = { ...WM };
    await updateWasteManagerProfile(fd({ staff_count: "9" }));
    expect((activity[0].metadata as Row).admin_review_flag).toBeUndefined();
    expect(updates[0].patch.staff_count).toBe(9);
  });

  it("does not flag review-field changes on a Pending collector", async () => {
    session = { ...WM };
    await updateWasteManagerProfile(fd({ business_name: "New", cac_number: "RC9" }));
    expect(activity).toHaveLength(1);
    expect((activity[0].metadata as Row).admin_review_flag).toBeUndefined();
    expect(tables.collectors[0].status).toBe("Pending");
  });

  it("does not flag when a review field is resubmitted unchanged", async () => {
    tables.collectors[0] = collector("Verified");
    session = { ...WM };
    await updateWasteManagerProfile(fd({ business_name: "Old Biz", service_areas: ["Ikere"], staff_count: "5" }));
    expect((activity[0].metadata as Row).changed_fields).toEqual(["staff_count"]);
    expect((activity[0].metadata as Row).admin_review_flag).toBeUndefined();
  });

  it("returns validation errors as fieldErrors", async () => {
    session = { ...WM };
    const r = await updateWasteManagerProfile(fd({ staff_count: "0", phone: "bad", cac_number: "x".repeat(21) }));
    expect(r.success).toBe(false);
    expect(Object.keys(r.fieldErrors ?? {}).sort()).toEqual(["cac_number", "phone", "staff_count"]);
    expect(updates).toHaveLength(0);
  });

  it("rejects unauthenticated and wrong role", async () => {
    for (const s of [null, { ...CUSTOMER }]) {
      session = s;
      const r = await updateWasteManagerProfile(fd({ contact_person: "X" }));
      expect(r).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    }
    expect(updates).toHaveLength(0);
  });
});

describe("profile loaders", () => {
  it("returns own customer profile with auth email only", async () => {
    session = { ...CUSTOMER };
    const p = await getCustomerProfile();
    expect(p).toEqual({ full_name: "Me", phone: "08011111111", address: "A", lga: "Ikere", account_email: "me@example.com" });
  });

  it("returns own manager profile with read-only status and no auth ids", async () => {
    session = { ...WM };
    const p = await getWasteManagerProfile();
    expect(p?.status).toBe("Pending");
    expect(p?.account_email).toBe("me@example.com");
    expect(p).not.toHaveProperty("auth_user_id");
    expect(p?.business_name).toBe("Old Biz");
  });

  it("throws for the wrong role", async () => {
    session = { ...CUSTOMER };
    await expect(getWasteManagerProfile()).rejects.toThrow();
  });
});
