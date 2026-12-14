/**
 * Task 12.3 / 12.6: Customer ownership and cancellation.
 * Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.5, 25.4, 33.3
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, unknown>;
let table: Row[] = [];
const updates: Row[] = [];
const activity: Row[] = [];
let session: Record<string, unknown> | null = null;

vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: async () => session,
}));

vi.mock("@/lib/supabase/service", () => {
  const makeBuilder = (name: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    const b: Record<string, unknown> = {};
    b.select = vi.fn(() => b);
    b.update = vi.fn((p: Row) => {
      patch = p;
      return b;
    });
    b.insert = vi.fn((r: Row) => {
      if (name === "activity_log") activity.push(r);
      return Promise.resolve({ error: null });
    });
    b.eq = vi.fn((col: string, val: unknown) => {
      filters.push((r) => r[col] === val);
      return b;
    });
    b.in = vi.fn((col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]));
      return b;
    });
    b.maybeSingle = vi.fn(() => {
      const found = table.find((r) => filters.every((f) => f(r)));
      if (patch) {
        if (!found) return Promise.resolve({ data: null, error: null });
        updates.push({ ...patch });
        Object.assign(found, patch);
      }
      return Promise.resolve({ data: found ? { ...found } : null, error: null });
    });
    return b;
  };
  return { createServiceClient: () => ({ from: makeBuilder }) };
});

import { cancelCustomerRequest } from "@/lib/actions/cancel-customer-request";
import { MESSAGES } from "@/lib/constants/messages";

const CUSTOMER = {
  userId: "user-1",
  role: "CUSTOMER",
  customerId: "cust-1",
  collectorId: null,
  collectorStatus: null,
};

const mk = (id: string, status: string, over: Row = {}): Row => ({
  id,
  request_number: `CR-${id}`,
  status,
  customer_id: "cust-1",
  collector_id: null,
  ...over,
});

beforeEach(() => {
  table = [];
  updates.length = 0;
  activity.length = 0;
  session = { ...CUSTOMER };
});

describe("cancelCustomerRequest", () => {
  it.each(["PENDING", "UNDER_REVIEW", "ASSIGNED", "ACCEPTED"])(
    "cancels an own %s request",
    async (status) => {
      table = [mk("r1", status, status === "PENDING" ? {} : { collector_id: "col-1" })];
      const res = await cancelCustomerRequest("r1");
      expect(res).toEqual({ success: true, request_number: "CR-r1" });
      expect(table[0].status).toBe("CANCELLED");
      expect(updates[0].status).toBe("CANCELLED");
      expect(typeof updates[0].cancelled_at).toBe("string");
    }
  );

  it.each(["EN_ROUTE", "COMPLETED", "CANCELLED", "DISPUTED"])(
    "rejects %s with the exact message and no update",
    async (status) => {
      table = [mk("r1", status)];
      const res = await cancelCustomerRequest("r1");
      expect(res).toEqual({ success: false, error: "This request can no longer be cancelled." });
      expect(res.error).toBe(MESSAGES.REQUEST_NOT_CANCELLABLE);
      expect(updates).toHaveLength(0);
      expect(table[0].status).toBe(status);
      expect(activity).toHaveLength(0);
    }
  );

  it("another customer's, a guest, and a missing request look identical", async () => {
    table = [
      mk("other", "PENDING", { customer_id: "cust-2" }),
      mk("guest", "PENDING", { customer_id: null }),
    ];
    const results = await Promise.all(
      ["other", "guest", "missing"].map((id) => cancelCustomerRequest(id))
    );
    expect(results[0]).toEqual(results[2]);
    expect(results[1]).toEqual(results[2]);
    expect(results[2]).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(updates).toHaveLength(0);
    expect(table.map((r) => r.status)).toEqual(["PENDING", "PENDING"]);
    expect(activity).toHaveLength(0);
  });

  it("rejects unauthenticated and wrong-role callers without touching data", async () => {
    table = [mk("r1", "PENDING")];
    session = null;
    expect((await cancelCustomerRequest("r1")).success).toBe(false);
    for (const role of ["WASTE_MANAGER", "ADMIN", null]) {
      session = { ...CUSTOMER, role, customerId: null };
      const res = await cancelCustomerRequest("r1");
      expect(res.success).toBe(false);
    }
    expect(updates).toHaveLength(0);
    expect(table[0].status).toBe("PENDING");
  });

  it("logs the actor, ids, and previous/new status without secrets", async () => {
    table = [mk("r1", "ASSIGNED", { collector_id: "col-1", tracking_token: "SECRET" })];
    await cancelCustomerRequest("r1");
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      action_type: "request_cancelled_by_customer",
      actor_user_id: "user-1",
      actor_role: "CUSTOMER",
      metadata: {
        request_id: "r1",
        request_number: "CR-r1",
        customer_id: "cust-1",
        collector_id: "col-1",
        previous_status: "ASSIGNED",
        new_status: "CANCELLED",
      },
    });
    expect(JSON.stringify(activity[0])).not.toContain("SECRET");
  });

  it("ignores a forged customer id: ownership comes from the session only", async () => {
    table = [mk("other", "PENDING", { customer_id: "cust-2" })];
    // Extra arguments (forged owner) are ignored by the action signature.
    const res = await (cancelCustomerRequest as unknown as (...a: unknown[]) => Promise<{ success: boolean }>)(
      "other",
      "cust-2"
    );
    expect(res.success).toBe(false);
    expect(table[0].status).toBe("PENDING");
  });
});
