/**
 * Integration tests for Waste Manager acceptance (Task 13.1).
 * Uses a small stateful in-memory fake of the service client that really applies
 * the WHERE predicates of the guarded UPDATEs, so guard behavior is exercised.
 *
 * Validates: Requirements 4.5, 13.1, 14.1-14.9, 14.11, 25.5
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
let ctx: Row | null = null;
let beforeUpdateHook: (() => void) | null = null;
let updates: Row[] = [];

function builder(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  let isInsert = false;
  const b: Record<string, unknown> = {};
  const run = () => {
    const rows = db[table] ?? [];
    if (isInsert) return { data: null, error: null };
    const matched = rows.filter((r) => filters.every((f) => f(r)));
    if (patch) {
      beforeUpdateHook?.();
      const live = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
      live.forEach((r) => Object.assign(r, patch));
      updates.push({ ...patch });
      return { data: live.map((r) => ({ ...r })), error: null };
    }
    return { data: matched.map((r) => ({ ...r })), error: null };
  };
  b.select = () => b;
  b.update = (p: Row) => ((patch = p), b);
  b.insert = (p: Row) => {
    (db[table] ??= []).push(p);
    isInsert = true;
    return b;
  };
  b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
  b.is = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
  b.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b);
  b.maybeSingle = async () => {
    const res = run();
    const arr = res.data as Row[] | null;
    return { data: arr?.[0] ?? null, error: null };
  };
  b.then = (resolve: (v: unknown) => unknown) => resolve(run());
  return b;
}

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ from: (t: string) => builder(t) }),
}));
vi.mock("@/lib/auth/guard", () => {
  class AuthError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    AuthError,
    requireRole: async () => {
      if (!ctx) throw new AuthError("UNAUTHENTICATED");
      if (ctx.role !== "WASTE_MANAGER") throw new AuthError("FORBIDDEN");
      return ctx;
    },
  };
});

const ME = "col-me";
const OTHER = "col-other";

function seed(req: Partial<Row> = {}, collector: Partial<Row> = {}) {
  db = {
    collection_requests: [
      {
        id: "req-1",
        request_number: "CC-1",
        collector_id: null,
        customer_id: "cust-1",
        status: "PENDING",
        lga: "Ado-Ekiti",
        waste_type: "HOUSEHOLD",
        ...req,
      },
    ],
    collectors: [
      { id: ME, status: "Active", service_areas: ["Ado-Ekiti"], waste_types: ["Household"], ...collector },
    ],
    collection_request_responses: [],
    activity_log: [],
  };
}

function session(status: string | null = "Active", extra: Row = {}) {
  ctx = {
    userId: "user-1",
    role: "WASTE_MANAGER",
    customerId: null,
    collectorId: ME,
    collectorStatus: status,
    ...extra,
  };
}

async function accept(id = "req-1") {
  const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
  return acceptRequest(id);
}

beforeEach(() => {
  updates = [];
  beforeUpdateHook = null;
  seed();
  session();
});

describe("acceptRequest: collector status gating", () => {
  it("accepts for an Active collector", async () => {
    const res = await accept();
    expect(res.success).toBe(true);
    expect(db.collection_requests[0]).toMatchObject({ status: "ACCEPTED", collector_id: ME });
  });

  it.each(["Pending", "Contacted", "Verified", "Inactive", "Suspended", "Rejected"])(
    "rejects a %s collector with the approval message and no write",
    async (status) => {
      session(status);
      const res = await accept();
      expect(res).toEqual({ success: false, error: MESSAGES.WASTE_MANAGER_NOT_APPROVED });
      expect(updates).toHaveLength(0);
      expect(db.collection_requests[0].status).toBe("PENDING");
    },
  );

  it("rejects a non-Waste-Manager session", async () => {
    ctx = { userId: "u", role: "CUSTOMER", collectorId: null, collectorStatus: null };
    const res = await accept();
    expect(res.success).toBe(false);
    expect(updates).toHaveLength(0);
  });
});

describe("acceptRequest: open-pool path", () => {
  it("sets collector_id, ACCEPTED, assigned_at and accepted_at; records activity with actor", async () => {
    const res = await accept();
    expect(res).toEqual({ success: true, request_number: "CC-1" });
    const row = db.collection_requests[0];
    expect(row.assigned_at).toBeTruthy();
    expect(row.accepted_at).toBe(row.assigned_at);
    const log = db.activity_log[0] as Row;
    expect(log).toMatchObject({
      action_type: "request_accepted_by_waste_manager",
      actor_user_id: "user-1",
      actor_role: "WASTE_MANAGER",
      metadata: {
        request_id: "req-1",
        request_number: "CC-1",
        collector_id: ME,
        customer_id: "cust-1",
        previous_status: "PENDING",
        new_status: "ACCEPTED",
      },
    });
  });

  it("works from UNDER_REVIEW", async () => {
    seed({ status: "UNDER_REVIEW" });
    expect((await accept()).success).toBe(true);
  });

  it.each([
    ["LGA outside service areas", { lga: "Ikere" }, {}],
    ["incompatible waste type", { waste_type: "MEDICAL" }, { waste_types: ["Household"] }],
  ])("rejects an ineligible request: %s", async (_n, req, col) => {
    seed(req as Row, col as Row);
    const res = await accept();
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(updates).toHaveLength(0);
  });

  it("rejects a request this collector declined", async () => {
    db.collection_request_responses.push({ request_id: "req-1", collector_id: ME, decision: "DECLINED" });
    const res = await accept();
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(updates).toHaveLength(0);
  });

  it("ignores another collector's decline", async () => {
    db.collection_request_responses.push({ request_id: "req-1", collector_id: OTHER, decision: "DECLINED" });
    expect((await accept()).success).toBe(true);
  });

  it("returns 'no longer available' when the row is taken between read and guarded update (zero rows)", async () => {
    beforeUpdateHook = () => {
      Object.assign(db.collection_requests[0], { collector_id: OTHER, status: "ACCEPTED" });
    };
    const res = await accept();
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(db.collection_requests[0].collector_id).toBe(OTHER);
    expect(db.activity_log).toHaveLength(0);
  });

  it.each(["ACCEPTED", "EN_ROUTE", "COMPLETED", "CANCELLED"])(
    "rejects an open-pool request already in %s by another collector",
    async (status) => {
      seed({ status, collector_id: OTHER });
      const res = await accept();
      expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    },
  );

  it("returns 'no longer available' for a missing request", async () => {
    expect(await accept("nope")).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
  });

  it("ignores a forged collector_id passed as extra input; the session id is used", async () => {
    const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
    const forged = acceptRequest as unknown as (id: string, extra: unknown) => Promise<{ success: boolean }>;
    const res = await forged("req-1", { collector_id: OTHER });
    expect(res.success).toBe(true);
    expect(db.collection_requests[0].collector_id).toBe(ME);
  });
});

describe("acceptRequest: ASSIGNED path", () => {
  it("accepts a request assigned to this collector without touching collector_id/assigned_at", async () => {
    seed({ status: "ASSIGNED", collector_id: ME, assigned_at: "2026-01-01T00:00:00Z" });
    const res = await accept();
    expect(res.success).toBe(true);
    const row = db.collection_requests[0];
    expect(row).toMatchObject({ status: "ACCEPTED", collector_id: ME, assigned_at: "2026-01-01T00:00:00Z" });
    expect(row.accepted_at).toBeTruthy();
    expect((db.activity_log[0] as Row).metadata).toMatchObject({ previous_status: "ASSIGNED" });
  });

  it("does not require service-area eligibility for an assigned request", async () => {
    seed({ status: "ASSIGNED", collector_id: ME, lga: "Ikere" });
    expect((await accept()).success).toBe(true);
  });

  it("returns the permission message when ASSIGNED to a different collector, with no write", async () => {
    seed({ status: "ASSIGNED", collector_id: OTHER });
    const res = await accept();
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    expect(updates).toHaveLength(0);
    expect(db.collection_requests[0].collector_id).toBe(OTHER);
  });

  it("returns 'no longer available' when the assigned row changes before the guarded update", async () => {
    seed({ status: "ASSIGNED", collector_id: ME });
    beforeUpdateHook = () => {
      Object.assign(db.collection_requests[0], { status: "CANCELLED" });
    };
    expect(await accept()).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(db.collection_requests[0].status).toBe("CANCELLED");
  });
});
