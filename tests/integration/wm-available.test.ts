/**
 * Task 13.3: Waste Manager Available Requests.
 * Validates: Requirements 13, 25.6, 31
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MESSAGES } from "@/lib/constants/messages";

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
const selects: Array<{ table: string; cols: string }> = [];
let session: Row | null = null;

vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: async () => session,
}));

vi.mock("@/lib/supabase/service", () => {
  const from = (table: string) => {
    const preds: Array<(r: Row) => boolean> = [];
    let lim = Infinity;
    let cols = "";
    const b: Record<string, unknown> = {};
    b.select = (c: string) => ((cols = c), selects.push({ table, cols: c }), b);
    b.eq = (k: string, v: unknown) => (preds.push((r) => r[k] === v), b);
    b.is = (k: string, v: unknown) => (preds.push((r) => r[k] === v), b);
    b.in = (k: string, v: unknown[]) => (preds.push((r) => v.includes(r[k])), b);
    b.order = () => b;
    b.limit = (n: number) => ((lim = n), b);
    const rows = () => {
      const keep = cols.split(",").map((c) => c.trim());
      return (db[table] ?? [])
        .filter((r) => preds.every((p) => p(r)))
        .slice(0, lim)
        .map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => keep.includes(k))));
    };
    b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
    b.then = (f: (v: unknown) => unknown) =>
      Promise.resolve({ data: rows(), error: null }).then(f);
    return b;
  };
  return { createServiceClient: () => ({ from }) };
});

const mkReq = (id: string, over: Row = {}): Row => ({
  id,
  request_number: `CR-${id}`,
  lga: "Ado-Ekiti",
  waste_type: "RECYCLABLE",
  estimated_quantity: "1 bag",
  bin_bag_count: 1,
  preferred_pickup_date: "2030-01-01",
  preferred_pickup_time: "morning",
  additional_notes: null,
  status: "PENDING",
  created_at: "2030-01-01T00:00:00Z",
  collector_id: null,
  internal_notes: "secret",
  tracking_token: "tok",
  customer_id: "cust",
  full_name: "Jane",
  phone: "080",
  email: "j@x.com",
  pickup_address: "1 Road",
  ...over,
});
const wm = (over: Row = {}): Row => ({
  userId: "u1",
  role: "WASTE_MANAGER",
  customerId: null,
  collectorId: "col-1",
  collectorStatus: "Active",
  ...over,
});

async function list(page = 1) {
  const m = await import("@/lib/waste-manager/available-requests");
  return m.listAvailableRequests(page);
}

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  selects.length = 0;
  db.collectors = [
    { id: "col-1", status: "Active", service_areas: ["Ado-Ekiti"], waste_types: ["RECYCLABLE"] },
  ];
  db.collection_requests = [
    mkReq("ok"),
    mkReq("lga", { lga: "Ikere" }),
    mkReq("wt", { waste_type: "MEDICAL" }),
    mkReq("declined"),
    mkReq("assigned", { collector_id: "other", status: "ASSIGNED" }),
    mkReq("accepted", { status: "ACCEPTED" }),
  ];
  db.collection_request_responses = [
    { request_id: "declined", collector_id: "col-1", decision: "DECLINED" },
  ];
  session = wm();
});

describe("listAvailableRequests", () => {
  it("returns only eligible rows", async () => {
    const r = await list();
    expect(r.items.map((i) => i.id)).toEqual(["ok"]);
    expect(r.total).toBe(1);
    expect(r.message).toBeNull();
  });

  it("returns empty plus approval message for an unapproved collector", async () => {
    session = wm({ collectorStatus: "Pending" });
    const r = await list();
    expect(r.items).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.message).toBe(MESSAGES.WASTE_MANAGER_NOT_APPROVED);
    expect(selects.some((s) => s.table === "collection_requests")).toBe(false);
  });

  it("never outputs or selects privileged columns", async () => {
    const r = await list();
    const keys = Object.keys(r.items[0]);
    for (const k of ["internal_notes", "tracking_token", "customer_id", "full_name", "phone", "email", "pickup_address", "collector_id"]) {
      expect(keys).not.toContain(k);
    }
    const sel = selects.find((s) => s.table === "collection_requests")!;
    const cols = sel.cols.split(",").map((c) => c.trim());
    expect(cols).toEqual([
      "id", "request_number", "lga", "waste_type", "estimated_quantity", "bin_bag_count",
      "preferred_pickup_date", "preferred_pickup_time", "additional_notes", "status", "created_at",
    ]);
  });

  it("paginates", async () => {
    db.collection_requests = Array.from({ length: 25 }, (_, i) => mkReq(`r${i}`));
    const p2 = await list(2);
    expect(p2.total).toBe(25);
    expect(p2.items).toHaveLength(5);
  });
});

describe("getAvailableRequestById", () => {
  it("returns eligible request and null for ineligible", async () => {
    const { getAvailableRequestById } = await import("@/lib/waste-manager/available-requests");
    expect((await getAvailableRequestById("ok"))?.id).toBe("ok");
    expect(await getAvailableRequestById("declined")).toBeNull();
    expect(await getAvailableRequestById("lga")).toBeNull();
  });
});

describe("GET /api/waste-manager/requests/available", () => {
  const call = async () => {
    const { GET } = await import("@/app/api/waste-manager/requests/available/route");
    return GET(new Request("http://x/api/waste-manager/requests/available"));
  };
  it("401 without session", async () => {
    session = null;
    expect((await call()).status).toBe(401);
  });
  it("403 for other roles", async () => {
    session = { userId: "u", role: "CUSTOMER", customerId: "c", collectorId: null, collectorStatus: null };
    expect((await call()).status).toBe(403);
  });
  it("200 for waste manager", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).items).toHaveLength(1);
  });
});
