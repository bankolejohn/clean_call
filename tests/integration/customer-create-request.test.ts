/**
 * Task 12.2: authenticated create action and pre-fill loader.
 * Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.6
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";

const ops: Array<{ table: string; op: string; row?: Record<string, unknown>; eq?: unknown[] }> = [];
let session: Record<string, unknown> | null = null;

vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: vi.fn(async () => session),
}));

vi.mock("@/lib/supabase/service", () => {
  const makeBuilder = (table: string) => {
    const rec: { table: string; op: string; row?: Record<string, unknown>; eq?: unknown[] } = {
      table,
      op: "select",
    };
    ops.push(rec);
    const b: Record<string, unknown> = {};
    b.insert = vi.fn((row: Record<string, unknown>) => {
      rec.op = "insert";
      rec.row = row;
      return b;
    });
    b.update = vi.fn(() => {
      rec.op = "update";
      return b;
    });
    b.select = vi.fn(() => b);
    b.eq = vi.fn((...args: unknown[]) => {
      rec.eq = args;
      return b;
    });
    b.maybeSingle = vi.fn(() =>
      Promise.resolve({
        data: {
          full_name: "Profile Name",
          phone: "08011112222",
          email: null,
          lga: "Ikere",
          address: "1 Profile St",
          category: "Household",
        },
        error: null,
      })
    );
    b.single = vi.fn(() =>
      Promise.resolve({
        data: { id: "req-1", request_number: "CR-20990115-1234", tracking_token: "tok" },
        error: null,
      })
    );
    b.then = (f: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(f);
    return b;
  };
  return { createServiceClient: () => ({ from: makeBuilder }) };
});

function form(extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  const fields: Record<string, string> = {
    full_name: "Edited Name",
    phone: "08012345678",
    email: "ade@example.com",
    pickup_address: "Edited Address",
    lga: "Ado-Ekiti",
    waste_type: "RECYCLABLE",
    estimated_quantity: "3 bags",
    preferred_pickup_date: "2099-01-15",
    preferred_pickup_time: "Morning",
    ...extra,
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const rows = (table: string) => ops.filter((o) => o.table === table && o.op === "insert").map((o) => o.row!);

beforeEach(() => {
  ops.length = 0;
  session = null;
});

describe("createCustomerRequest", () => {
  it("uses the session customerId, ignores forged customer_id, logs customer actor", async () => {
    session = {
      userId: "user-1",
      role: "CUSTOMER",
      customerId: "cust-session",
      collectorId: null,
      collectorStatus: null,
    };
    const { createCustomerRequest } = await import("@/lib/actions/create-customer-request");
    const result = await createCustomerRequest(form({ customer_id: "cust-forged" }));
    expect(result).toEqual({
      success: true,
      request_number: "CR-20990115-1234",
      tracking_token: "tok",
    });
    const req = rows("collection_requests")[0];
    expect(req.customer_id).toBe("cust-session");
    expect(req.status).toBe("PENDING");
    // request-specific edits stored on the request
    expect(req.full_name).toBe("Edited Name");
    expect(req.pickup_address).toBe("Edited Address");
    const act = rows("activity_log")[0];
    expect(act.action_type).toBe("request_created_by_customer");
    expect(act.actor_user_id).toBe("user-1");
    expect(act.actor_role).toBe("CUSTOMER");
    // profile unchanged: no write of any kind against customers
    expect(ops.filter((o) => o.table === "customers")).toHaveLength(0);
  });

  it("rejects unauthenticated callers without writing", async () => {
    session = null;
    const { createCustomerRequest } = await import("@/lib/actions/create-customer-request");
    const result = await createCustomerRequest(form());
    expect(result).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    expect(ops).toHaveLength(0);
  });

  it.each(["WASTE_MANAGER", "ADMIN", null])("rejects role %s without writing", async (role) => {
    session = { userId: "u", role, customerId: null, collectorId: "c", collectorStatus: "APPROVED" };
    const { createCustomerRequest } = await import("@/lib/actions/create-customer-request");
    const result = await createCustomerRequest(form({ customer_id: "cust-forged" }));
    expect(result).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    expect(ops).toHaveLength(0);
  });
});

describe("getCustomerPrefill", () => {
  it("reads only the session customer's whitelisted fields", async () => {
    session = {
      userId: "user-1",
      role: "CUSTOMER",
      customerId: "cust-session",
      collectorId: null,
      collectorStatus: null,
    };
    const { getCustomerPrefill } = await import("@/lib/customer/prefill");
    const prefill = await getCustomerPrefill();
    expect(prefill).toEqual({
      full_name: "Profile Name",
      phone: "08011112222",
      email: "",
      lga: "Ikere",
      pickup_address: "1 Profile St",
    });
    const read = ops.find((o) => o.table === "customers")!;
    expect(read.eq).toEqual(["id", "cust-session"]);
  });

  it("throws for non-customer sessions", async () => {
    session = null;
    const { getCustomerPrefill } = await import("@/lib/customer/prefill");
    await expect(getCustomerPrefill()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
