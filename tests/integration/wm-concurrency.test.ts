/**
 * Concurrency tests for guarded acceptance (Task 13.7, layer A).
 * A stateful in-memory fake of the service client applies each guarded UPDATE's
 * WHERE predicate and write synchronously (atomically, like a single SQL
 * statement), while the surrounding reads and awaits interleave under
 * Promise.all. Each concurrent call carries its own session via AsyncLocalStorage.
 *
 * Validates: Requirements 14.3, 33.5
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { MESSAGES } from "@/lib/constants/messages";

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
const sessions = new AsyncLocalStorage<Row | null>();

function builder(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  let isInsert = false;
  const b: Record<string, unknown> = {};
  const run = () => {
    if (isInsert) return { data: null, error: null };
    // Filter + write happen in one synchronous step: the atomic guarded UPDATE.
    const live = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    if (patch) live.forEach((r) => Object.assign(r, patch));
    return { data: live.map((r) => ({ ...r })), error: null };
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
  // Yield once before executing so concurrent callers interleave their reads.
  b.maybeSingle = async () => {
    await Promise.resolve();
    const arr = run().data as Row[];
    return { data: arr[0] ?? null, error: null };
  };
  b.then = (resolve: (v: unknown) => unknown) => Promise.resolve().then(run).then(resolve);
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
  const requireRole = async (...roles: string[]) => {
    const ctx = sessions.getStore();
    if (!ctx) throw new AuthError("UNAUTHENTICATED");
    if (!roles.includes(ctx.role as string)) throw new AuthError("FORBIDDEN");
    return ctx;
  };
  return {
    AuthError,
    requireRole,
    guardApi: async (...roles: string[]) => {
      try {
        return { ok: true, ctx: await requireRole(...roles) };
      } catch {
        return { ok: false, response: new Response(null, { status: 403 }) };
      }
    },
  };
});

const REQ = "req-1";
const wmCtx = (n: number): Row => ({
  userId: `user-${n}`,
  role: "WASTE_MANAGER",
  customerId: null,
  collectorId: `col-${n}`,
  collectorStatus: "Active",
});
const customerCtx: Row = {
  userId: "user-cust",
  role: "CUSTOMER",
  customerId: "cust-1",
  collectorId: null,
  collectorStatus: null,
};
const adminCtx: Row = { userId: "user-admin", role: "ADMIN", customerId: null, collectorId: null, collectorStatus: null };

function seed(n: number, req: Partial<Row> = {}) {
  db = {
    collection_requests: [
      {
        id: REQ,
        request_number: "CC-1",
        collector_id: null,
        customer_id: "cust-1",
        status: "PENDING",
        lga: "Ado-Ekiti",
        waste_type: "HOUSEHOLD",
        ...req,
      },
    ],
    collectors: Array.from({ length: n }, (_, i) => ({
      id: `col-${i + 1}`,
      status: "Active",
      service_areas: ["Ado-Ekiti"],
      waste_types: ["Household"],
    })),
    collection_request_responses: [],
    activity_log: [],
  };
}

const row = () => db.collection_requests[0];
const accepts = async (...ctxs: Row[]) => {
  const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
  return Promise.all(ctxs.map((c) => sessions.run(c, () => acceptRequest(REQ))));
};
const successes = (rs: Array<{ success: boolean }>) => rs.filter((r) => r.success);
const failures = (rs: Array<{ success: boolean; error?: string }>) => rs.filter((r) => !r.success);

beforeEach(() => seed(10));

describe("concurrent acceptRequest on one open request", () => {
  it("two different Active Waste Managers: exactly one wins", async () => {
    const rs = await accepts(wmCtx(1), wmCtx(2));
    expect(successes(rs)).toHaveLength(1);
    expect(failures(rs)).toEqual([{ success: false, error: MESSAGES.REQUEST_UNAVAILABLE }]);
    expect(row()).toMatchObject({ status: "ACCEPTED" });
    expect(["col-1", "col-2"]).toContain(row().collector_id);
    expect(db.activity_log).toHaveLength(1);
  });

  it("ten Waste Managers: exactly one wins, nine get 'no longer available'", async () => {
    const rs = await accepts(...Array.from({ length: 10 }, (_, i) => wmCtx(i + 1)));
    expect(successes(rs)).toHaveLength(1);
    const lost = failures(rs) as Array<{ error: string }>;
    expect(lost).toHaveLength(9);
    expect(lost.every((f) => f.error === "This request is no longer available.")).toBe(true);
    expect(row().status).toBe("ACCEPTED");
    expect(typeof row().collector_id).toBe("string");
    // Exactly one activity entry, and it names the winner.
    expect(db.activity_log).toHaveLength(1);
    expect((db.activity_log[0].metadata as Row).collector_id).toBe(row().collector_id);
  });

  it("holds across repeated rounds", async () => {
    for (let round = 0; round < 20; round++) {
      seed(10);
      const rs = await accepts(...Array.from({ length: 10 }, (_, i) => wmCtx(i + 1)));
      expect(successes(rs)).toHaveLength(1);
      expect(failures(rs)).toHaveLength(9);
    }
  });

  it("works from UNDER_REVIEW as well", async () => {
    seed(10, { status: "UNDER_REVIEW" });
    const rs = await accepts(...Array.from({ length: 5 }, (_, i) => wmCtx(i + 1)));
    expect(successes(rs)).toHaveLength(1);
    expect(failures(rs)).toHaveLength(4);
  });

  it("two concurrent accepts by the SAME collector are safe: one wins, one write, one owner", async () => {
    const rs = await accepts(wmCtx(1), wmCtx(1));
    expect(successes(rs)).toHaveLength(1);
    expect(failures(rs)).toEqual([{ success: false, error: MESSAGES.REQUEST_UNAVAILABLE }]);
    expect(row()).toMatchObject({ status: "ACCEPTED", collector_id: "col-1" });
    expect(db.activity_log).toHaveLength(1);
  });

  it("concurrent accepts of the ASSIGNED request by its collector: exactly one wins", async () => {
    seed(3, { status: "ASSIGNED", collector_id: "col-1" });
    const rs = await accepts(wmCtx(1), wmCtx(1), wmCtx(1));
    expect(successes(rs)).toHaveLength(1);
    expect(failures(rs)).toHaveLength(2);
    expect(row()).toMatchObject({ status: "ACCEPTED", collector_id: "col-1" });
    expect(db.activity_log).toHaveLength(1);
  });
});

describe("open-pool accept vs admin assign", () => {
  async function adminAssign(collectorId: string) {
    const { POST } = await import("@/app/api/admin/requests/[id]/assign/route");
    const req = new NextRequest(`http://localhost/api/admin/requests/${REQ}/assign`, {
      method: "POST",
      body: JSON.stringify({ collector_id: collectorId }),
    });
    return sessions.run(adminCtx, () => POST(req, { params: Promise.resolve({ id: REQ }) }));
  }
  const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  function seedUuid(n: number) {
    seed(0);
    db.collectors = Array.from({ length: n }, (_, i) => ({
      id: UUID(i + 1),
      status: "Active",
      service_areas: ["Ado-Ekiti"],
      waste_types: ["Household"],
    }));
  }
  const wmUuid = (n: number): Row => ({ ...wmCtx(n), collectorId: UUID(n) });

  it.each([0, 1])("exactly one wins and there is no double assignment (admin first=%i)", async (adminFirst) => {
    for (let round = 0; round < 10; round++) {
      seedUuid(2);
      const calls: Array<Promise<{ kind: "admin" | "wm"; ok: boolean }>> = [];
      const adminCall = async () => {
        const res = await adminAssign(UUID(1));
        return { kind: "admin" as const, ok: res.status === 200 };
      };
      const wmCall = async () => {
        const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
        const res = await sessions.run(wmUuid(2), () => acceptRequest(REQ));
        return { kind: "wm" as const, ok: res.success };
      };
      if (adminFirst) calls.push(adminCall(), wmCall());
      else calls.push(wmCall(), adminCall());
      const results = await Promise.all(calls);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const winner = results.find((r) => r.ok)!;
      if (winner.kind === "admin") {
        expect(row()).toMatchObject({ status: "ASSIGNED", collector_id: UUID(1) });
      } else {
        expect(row()).toMatchObject({ status: "ACCEPTED", collector_id: UUID(2) });
      }
    }
  });

  it("admin assign loses to an already-accepted request with the assign 400 message", async () => {
    seedUuid(2);
    await sessions.run(wmUuid(2), async () => {
      const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
      expect((await acceptRequest(REQ)).success).toBe(true);
    });
    const res = await adminAssign(UUID(1));
    expect(res.status).toBe(400);
    expect(row().collector_id).toBe(UUID(2));
  });
});

describe("Waste Manager EN_ROUTE vs customer cancel", () => {
  it.each(["cancelFirst", "enRouteFirst"])("exactly one wins, final status is consistent (%s)", async (order) => {
    for (let round = 0; round < 10; round++) {
      seed(1, { status: "ACCEPTED", collector_id: "col-1" });
      const { markEnRoute } = await import("@/lib/actions/update-job-status");
      const { cancelCustomerRequest } = await import("@/lib/actions/cancel-customer-request");
      const doEnRoute = () => sessions.run(wmCtx(1), () => markEnRoute(REQ));
      const doCancel = () => sessions.run(customerCtx, () => cancelCustomerRequest(REQ));
      const [a, b] =
        order === "cancelFirst"
          ? await Promise.all([doCancel(), doEnRoute()]).then(([c, e]) => [e, c])
          : await Promise.all([doEnRoute(), doCancel()]);
      const [enRoute, cancel] = [a, b];
      expect([enRoute.success, cancel.success].filter(Boolean)).toHaveLength(1);
      if (enRoute.success) {
        expect(row().status).toBe("EN_ROUTE");
        expect(row().cancelled_at).toBeUndefined();
        expect(cancel).toEqual({ success: false, error: MESSAGES.REQUEST_NOT_CANCELLABLE });
      } else {
        expect(row().status).toBe("CANCELLED");
        expect(row().en_route_at).toBeUndefined();
        expect(enRoute).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
      }
      expect(row().collector_id).toBe("col-1");
      expect(db.activity_log).toHaveLength(1);
    }
  });
});
