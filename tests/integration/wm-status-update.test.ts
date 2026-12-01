/**
 * Integration tests for Waste Manager EN_ROUTE / COMPLETED updates (Task 13.5).
 * Stateful in-memory fake of the service client that applies WHERE predicates.
 *
 * Validates: Requirements 14, 17.1-17.5, 17.7, 25.5, 31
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
    if (isInsert) return { data: null, error: null };
    if (patch) {
      beforeUpdateHook?.();
      const live = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
      live.forEach((r) => Object.assign(r, patch));
      updates.push({ ...patch });
      return { data: live.map((r) => ({ ...r })), error: null };
    }
    const matched = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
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
  b.maybeSingle = async () => {
    const arr = run().data as Row[] | null;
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
const ALL = ["PENDING", "UNDER_REVIEW", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "COMPLETED", "CANCELLED", "DISPUTED"];

function seed(req: Partial<Row> = {}) {
  db = {
    collection_requests: [
      { id: "req-1", request_number: "CC-1", collector_id: ME, customer_id: "cust-1", status: "ACCEPTED", ...req },
    ],
    activity_log: [],
  };
}
function session(status: string | null = "Active", extra: Row = {}) {
  ctx = { userId: "user-1", role: "WASTE_MANAGER", customerId: null, collectorId: ME, collectorStatus: status, ...extra };
}
async function actions() {
  return import("@/lib/actions/update-job-status");
}
const unchanged = (status: string) => {
  expect(updates).toHaveLength(0);
  expect(db.collection_requests[0].status).toBe(status);
  expect(db.activity_log).toHaveLength(0);
};

beforeEach(() => {
  updates = [];
  beforeUpdateHook = null;
  seed();
  session();
});

describe("markEnRoute / markCompleted: valid transitions", () => {
  it("ACCEPTED -> EN_ROUTE sets en_route_at and logs the actor", async () => {
    const { markEnRoute } = await actions();
    const res = await markEnRoute("req-1");
    expect(res).toEqual({ success: true, request_number: "CC-1" });
    const row = db.collection_requests[0];
    expect(row.status).toBe("EN_ROUTE");
    expect(typeof row.en_route_at).toBe("string");
    expect(row.completed_at).toBeUndefined();
    expect(db.activity_log[0]).toMatchObject({
      action_type: "request_en_route",
      actor_user_id: "user-1",
      actor_role: "WASTE_MANAGER",
      metadata: {
        request_id: "req-1",
        request_number: "CC-1",
        collector_id: ME,
        customer_id: "cust-1",
        previous_status: "ACCEPTED",
        new_status: "EN_ROUTE",
      },
    });
  });

  it("EN_ROUTE -> COMPLETED sets completed_at and logs the actor", async () => {
    seed({ status: "EN_ROUTE" });
    const { markCompleted } = await actions();
    const res = await markCompleted("req-1");
    expect(res.success).toBe(true);
    const row = db.collection_requests[0];
    expect(row.status).toBe("COMPLETED");
    expect(typeof row.completed_at).toBe("string");
    expect(db.activity_log[0]).toMatchObject({
      action_type: "request_completed",
      actor_user_id: "user-1",
      actor_role: "WASTE_MANAGER",
      metadata: { previous_status: "EN_ROUTE", new_status: "COMPLETED" },
    });
  });
});

describe("markEnRoute / markCompleted: rejected transitions", () => {
  it.each(ALL.filter((s) => s !== "ACCEPTED"))("markEnRoute from %s is rejected with no write", async (status) => {
    seed({ status });
    const { markEnRoute } = await actions();
    const res = await markEnRoute("req-1");
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UPDATE_FAILED });
    unchanged(status);
  });

  it.each(ALL.filter((s) => s !== "EN_ROUTE"))("markCompleted from %s is rejected with no write", async (status) => {
    seed({ status });
    const { markCompleted } = await actions();
    const res = await markCompleted("req-1");
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UPDATE_FAILED });
    unchanged(status);
  });

  it("repeating a completed transition (self) is rejected", async () => {
    seed({ status: "EN_ROUTE" });
    const { markEnRoute } = await actions();
    expect((await markEnRoute("req-1")).success).toBe(false);
    unchanged("EN_ROUTE");
  });
});

describe("ownership and access", () => {
  it("another collector's job, an unassigned request and a nonexistent id are rejected identically", async () => {
    const { markEnRoute } = await actions();
    seed({ collector_id: OTHER });
    const foreign = await markEnRoute("req-1");
    unchanged("ACCEPTED");
    seed({ collector_id: null });
    const unassigned = await markEnRoute("req-1");
    unchanged("ACCEPTED");
    seed();
    const missing = await markEnRoute("does-not-exist");
    unchanged("ACCEPTED");
    expect(foreign).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(unassigned).toEqual(foreign);
    expect(missing).toEqual(foreign);
  });

  it.each(["Pending", "Contacted", "Verified", "Inactive", "Suspended", "Rejected", null])(
    "a %s collector is rejected with the approval message",
    async (status) => {
      session(status);
      const { markEnRoute, markCompleted } = await actions();
      expect(await markEnRoute("req-1")).toEqual({ success: false, error: MESSAGES.WASTE_MANAGER_NOT_APPROVED });
      expect(await markCompleted("req-1")).toEqual({ success: false, error: MESSAGES.WASTE_MANAGER_NOT_APPROVED });
      unchanged("ACCEPTED");
    },
  );

  it("unauthenticated and wrong-role callers are rejected with no write", async () => {
    const { markEnRoute } = await actions();
    ctx = null;
    expect(await markEnRoute("req-1")).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    session("Active", { role: "CUSTOMER" });
    expect(await markEnRoute("req-1")).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    session("Active", { role: "ADMIN" });
    expect(await markEnRoute("req-1")).toEqual({ success: false, error: MESSAGES.REQUEST_FORBIDDEN });
    unchanged("ACCEPTED");
  });

  it("ignores a forged collector id passed as extra arguments", async () => {
    seed({ collector_id: OTHER });
    const { markEnRoute } = await actions();
    const fn = markEnRoute as unknown as (...a: unknown[]) => Promise<{ success: boolean }>;
    expect((await fn("req-1", OTHER, { collectorId: OTHER })).success).toBe(false);
    unchanged("ACCEPTED");
  });
});

describe("stale previous status", () => {
  it("zero-row guarded UPDATE returns 'no longer available' and logs nothing", async () => {
    const { markEnRoute } = await actions();
    beforeUpdateHook = () => {
      db.collection_requests[0].status = "CANCELLED";
    };
    const res = await markEnRoute("req-1");
    expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    expect(db.collection_requests[0].status).toBe("CANCELLED");
    expect(db.collection_requests[0].en_route_at).toBeUndefined();
    expect(db.activity_log).toHaveLength(0);
  });

  it("reassignment between read and write is not overwritten", async () => {
    const { markEnRoute } = await actions();
    beforeUpdateHook = () => {
      db.collection_requests[0].collector_id = OTHER;
    };
    expect((await markEnRoute("req-1")).success).toBe(false);
    expect(db.collection_requests[0].status).toBe("ACCEPTED");
  });
});
