/**
 * Task 12.1 / 12.5: shared request creation.
 * Validates: Requirements 7.3, 7.5, 8.1, 8.2, 8.3, 8.6, 32.8
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const inserts: Array<[string, Record<string, unknown>]> = [];

vi.mock("@/lib/supabase/service", () => {
  const makeBuilder = (table: string) => {
    const b: Record<string, unknown> = {};
    b.insert = vi.fn((row: Record<string, unknown>) => {
      inserts.push([table, row]);
      return b;
    });
    b.select = vi.fn(() => b);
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
    full_name: "Ade Johnson",
    phone: "08012345678",
    email: "ade@example.com",
    pickup_address: "15 Fajuyi Road",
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
const reqInserts = () => inserts.filter(([t]) => t === "collection_requests").map(([, r]) => r);
const actInserts = () => inserts.filter(([t]) => t === "activity_log").map(([, r]) => r);

beforeEach(() => {
  inserts.length = 0;
});

describe("guest createCollectionRequest (unchanged behavior)", () => {
  it("stores customer_id null, PENDING, and logs request_created without actor columns", async () => {
    const { createCollectionRequest } = await import("@/lib/actions/create-collection-request");
    const result = await createCollectionRequest(form());
    expect(result).toEqual({
      success: true,
      request_number: "CR-20990115-1234",
      tracking_token: "tok",
    });
    const row = reqInserts()[0];
    expect(row.customer_id).toBeNull();
    expect(row.status).toBe("PENDING");
    const act = actInserts()[0];
    expect(act.action_type).toBe("request_created");
    expect(act.metadata).toEqual({ request_id: "req-1", request_number: "CR-20990115-1234" });
    expect("actor_user_id" in act).toBe(false);
    expect("actor_role" in act).toBe(false);
  });

  it("ignores a forged customer_id/status in FormData", async () => {
    const { createCollectionRequest } = await import("@/lib/actions/create-collection-request");
    await createCollectionRequest(
      form({ customer_id: "attacker-victim-id", status: "COMPLETED", collector_id: "x" })
    );
    const row = reqInserts()[0];
    expect(row.customer_id).toBeNull();
    expect(row.status).toBe("PENDING");
    expect(row.collector_id).toBeUndefined();
  });

  it("returns the same fieldErrors for an invalid phone and inserts nothing", async () => {
    const { createCollectionRequest } = await import("@/lib/actions/create-collection-request");
    const result = await createCollectionRequest(form({ phone: "12345" }));
    expect(result.success).toBe(false);
    expect(result.fieldErrors?.phone).toBeDefined();
    expect(inserts).toHaveLength(0);
  });
});

describe("createRequestRecord (shared)", () => {
  it("sets customer_id only from its argument, even if input carries a customer_id", async () => {
    const { createRequestRecord, readRequestFormFields } = await import(
      "@/lib/requests/create-request"
    );
    const raw = { ...readRequestFormFields(form({ customer_id: "forged" })), customer_id: "forged" };
    await createRequestRecord(raw, { customerId: "cust-123" });
    expect(reqInserts()[0].customer_id).toBe("cust-123");
  });

  it("writes actor columns and custom action type only when provided", async () => {
    const { createRequestRecord, readRequestFormFields } = await import(
      "@/lib/requests/create-request"
    );
    await createRequestRecord(readRequestFormFields(form()), {
      customerId: "cust-123",
      actor: { actorUserId: "user-1", actorRole: "CUSTOMER" },
      activityAction: "request_created_by_customer",
    });
    const act = actInserts()[0];
    expect(act.action_type).toBe("request_created_by_customer");
    expect(act.actor_user_id).toBe("user-1");
    expect(act.actor_role).toBe("CUSTOMER");
  });
});
