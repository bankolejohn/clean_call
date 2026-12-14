/**
 * Task 13.2: Waste Manager decline.
 * Validates: Requirements 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 15.8
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
const writes: Array<{ table: string; op: string }> = [];
let session: Row | null = null;

vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: async () => session,
}));

vi.mock("@/lib/supabase/service", () => {
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let op = "select";
    let payload: Row | null = null;
    let opts: Row = {};
    const matches = () =>
      (db[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = (k: string, v: unknown) => (filters.push([k, v]), b);
    b.insert = (row: Row) => ((op = "insert"), (payload = row), b);
    b.upsert = (row: Row, o: Row) => ((op = "upsert"), (payload = row), (opts = o), b);
    b.update = () => ((op = "update"), b);
    b.delete = () => ((op = "delete"), b);
    const run = () => {
      if (op !== "select") writes.push({ table, op });
      if (op === "insert" || op === "upsert") {
        const t = (db[table] ??= []);
        if (op === "upsert" && table === "collection_request_responses") {
          const dup = t.some(
            (r) => r.request_id === payload!.request_id && r.collector_id === payload!.collector_id
          );
          if (dup && opts.ignoreDuplicates) return { data: [], error: null };
        }
        const row = { id: `id-${t.length + 1}`, ...payload };
        t.push(row);
        return { data: [row], error: null };
      }
      return { data: matches(), error: null };
    };
    b.maybeSingle = async () => ({ data: matches()[0] ?? null, error: null });
    b.then = (f: (v: unknown) => unknown) => Promise.resolve(run()).then(f);
    return b;
  };
  return { createServiceClient: () => ({ from }) };
});

const COLLECTOR = {
  id: "col-1",
  status: "Active",
  service_areas: ["Ado-Ekiti"],
  waste_types: ["RECYCLABLE"],
};
const mkReq = (over: Row = {}): Row => ({
  id: "req-1",
  request_number: "CR-1",
  status: "PENDING",
  collector_id: null,
  lga: "Ado-Ekiti",
  waste_type: "RECYCLABLE",
  internal_notes: "keep",
  ...over,
});
const wm = (over: Row = {}): Row => ({
  userId: "user-1",
  role: "WASTE_MANAGER",
  customerId: null,
  collectorId: "col-1",
  collectorStatus: "Active",
  ...over,
});
const responses = () => db.collection_request_responses ?? [];
const activity = () => db.activity_log ?? [];

async function decline(id = "req-1") {
  const { declineRequest } = await import("@/lib/actions/decline-collection-request");
  return declineRequest(id);
}

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  db.collectors = [{ ...COLLECTOR }];
  db.collection_requests = [mkReq()];
  writes.length = 0;
  session = wm();
});

describe("declineRequest", () => {
  it("rejects non-Waste-Manager and unauthenticated callers", async () => {
    session = { ...wm(), role: "CUSTOMER", collectorId: null };
    expect((await decline()).success).toBe(false);
    session = null;
    expect((await decline()).success).toBe(false);
    expect(responses()).toHaveLength(0);
  });

  it("rejects a Pending (unapproved) Waste Manager with the approval message", async () => {
    session = wm({ collectorStatus: "Pending" });
    expect(await decline()).toEqual({
      success: false,
      error: MESSAGES.WASTE_MANAGER_NOT_APPROVED,
    });
    expect(responses()).toHaveLength(0);
  });

  it("rejects an ineligible request (wrong LGA, wrong status, owned by another)", async () => {
    for (const over of [
      { lga: "Ikere" },
      { status: "COMPLETED" },
      { collector_id: "col-2", status: "ACCEPTED" },
    ]) {
      db.collection_requests = [mkReq(over)];
      const res = await decline();
      expect(res).toEqual({ success: false, error: MESSAGES.REQUEST_UNAVAILABLE });
    }
    expect(responses()).toHaveLength(0);
  });

  it("rejects an unknown request id", async () => {
    expect((await decline("nope")).success).toBe(false);
    expect(responses()).toHaveLength(0);
  });

  it("rejects ASSIGNED with the contact-admin message", async () => {
    db.collection_requests = [mkReq({ status: "ASSIGNED", collector_id: "col-1" })];
    expect(await decline()).toEqual({ success: false, error: MESSAGES.CONTACT_ADMIN_REQUEST });
    expect(responses()).toHaveLength(0);
  });

  it("records the decline, logs with actor, and never touches collection_requests", async () => {
    const before = JSON.stringify(db.collection_requests);
    expect(await decline()).toEqual({ success: true });
    expect(responses()).toEqual([
      expect.objectContaining({ request_id: "req-1", collector_id: "col-1", decision: "DECLINED" }),
    ]);
    expect(JSON.stringify(db.collection_requests)).toBe(before);
    expect(writes.some((w) => w.table === "collection_requests")).toBe(false);
    expect(activity()).toHaveLength(1);
    expect(activity()[0]).toMatchObject({
      action_type: "request_declined_by_waste_manager",
      actor_user_id: "user-1",
      actor_role: "WASTE_MANAGER",
      metadata: { request_id: "req-1", request_number: "CR-1", collector_id: "col-1" },
    });
  });

  it("is idempotent: a second decline succeeds without a duplicate row or log", async () => {
    expect((await decline()).success).toBe(true);
    expect((await decline()).success).toBe(true);
    expect(responses()).toHaveLength(1);
    expect(activity()).toHaveLength(1);
  });

  it("uses the session collector_id; a forged argument cannot change it", async () => {
    const { declineRequest } = await import("@/lib/actions/decline-collection-request");
    await (declineRequest as unknown as (...a: unknown[]) => Promise<unknown>)("req-1", "col-attacker");
    expect(responses()).toHaveLength(1);
    expect(responses()[0].collector_id).toBe("col-1");
  });

  it("getDeclinedRequestIds returns only this collector's declines", async () => {
    db.collection_request_responses = [
      { request_id: "req-1", collector_id: "col-1", decision: "DECLINED" },
      { request_id: "req-2", collector_id: "col-2", decision: "DECLINED" },
    ];
    const { getDeclinedRequestIds } = await import("@/lib/requests/declined-requests");
    expect([...(await getDeclinedRequestIds("col-1"))]).toEqual(["req-1"]);
  });
});
