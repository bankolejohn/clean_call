/**
 * Task 14.4: in-app notifications (service, wiring, list / mark-as-read).
 * Stateful in-memory fake of the service client; no database.
 *
 * Validates: Requirements 19.3, 19.4, 19.5, 19.6, 19.7, 19.10, 19.11
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
let session: Row | null = null;
let notificationInsertMode: "ok" | "error" | "throw" = "ok";
let idSeq = 0;

function makeBuilder(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  let inserted: Row[] | null = null;
  let head = false;
  let from = 0;
  let to = Infinity;
  const b: Record<string, unknown> = {};
  const matched = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (inserted) {
      if (table === "notifications" && notificationInsertMode === "error") {
        return { data: null, error: { code: "XX000", message: "boom" }, count: null };
      }
      if (table === "notifications" && notificationInsertMode === "throw") throw new Error("network down");
      const out: Row[] = [];
      for (const row of inserted) {
        const full: Row = { id: `id-${++idSeq}`, created_at: new Date(1000 + idSeq).toISOString(), ...row };
        if (table === "notifications" && !("read_at" in full)) full.read_at = null;
        (db[table] ??= []).push(full);
        out.push({ ...full });
      }
      return { data: out, error: null, count: null };
    }
    if (patch) {
      const live = matched();
      live.forEach((r) => Object.assign(r, patch));
      return { data: live.map((r) => ({ ...r })), error: null, count: live.length };
    }
    const rows = matched();
    return {
      data: head ? null : rows.slice(from, to + 1).map((r) => ({ ...r })),
      error: null,
      count: rows.length,
    };
  };
  b.select = (_c?: string, opts?: { head?: boolean }) => {
    head = !!opts?.head;
    return b;
  };
  b.insert = (r: Row | Row[]) => ((inserted = Array.isArray(r) ? r : [r]), b);
  b.update = (p: Row) => ((patch = p), b);
  b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
  b.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b);
  b.in = (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b);
  b.contains = (c: string, vs: unknown[]) =>
    (filters.push((r) => Array.isArray(r[c]) && vs.every((v) => (r[c] as unknown[]).includes(v))), b);
  b.order = (c: string, o?: { ascending?: boolean }) => {
    const dir = o?.ascending === false ? -1 : 1;
    (db[table] ??= []).sort((x, y) => (String(x[c]) < String(y[c]) ? -dir : String(x[c]) > String(y[c]) ? dir : 0));
    return b;
  };
  b.range = (f: number, t: number) => ((from = f), (to = t), b);
  b.limit = (n: number) => ((from = 0), (to = n - 1), b);
  b.maybeSingle = async () => {
    const r = run();
    return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error };
  };
  b.single = async () => {
    const r = run();
    return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error };
  };
  b.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
    try {
      return resolve(run());
    } catch (e) {
      return reject ? reject(e) : Promise.reject(e);
    }
  };
  return b;
}

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ from: (t: string) => makeBuilder(t) }),
}));
vi.mock("@/lib/auth/session-context", () => ({
  getSessionContext: async () => session,
}));

const CUST_USER = "00000000-0000-4000-8000-0000000000c1";
const CUST_USER_2 = "00000000-0000-4000-8000-0000000000c2";
const WM_USER = "00000000-0000-4000-8000-0000000000d1";
const REQ = "10000000-0000-4000-8000-000000000001";

const notes = () => db.notifications ?? [];

function seedBase(req: Row = {}) {
  idSeq = 0;
  notificationInsertMode = "ok";
  db = {
    collection_requests: [
      {
        id: REQ,
        request_number: "CR-1",
        status: "ACCEPTED",
        customer_id: "cust-1",
        collector_id: "col-1",
        tracking_token: "SECRET-TRACKING-TOKEN",
        internal_notes: "SECRET-INTERNAL-NOTE",
        lga: "Ado-Ekiti",
        waste_type: "RECYCLABLE",
        ...req,
      },
    ],
    account_links: [
      { auth_user_id: CUST_USER, role: "CUSTOMER", customer_id: "cust-1", collector_id: null },
      { auth_user_id: WM_USER, role: "WASTE_MANAGER", customer_id: null, collector_id: "col-1" },
    ],
    collectors: [],
    notifications: [],
    activity_log: [],
    collection_request_responses: [],
  };
}
const asCustomer = () =>
  (session = { userId: CUST_USER, role: "CUSTOMER", customerId: "cust-1", collectorId: null, collectorStatus: null });
const asWm = () =>
  (session = { userId: WM_USER, role: "WASTE_MANAGER", customerId: null, collectorId: "col-1", collectorStatus: "Active" });
const asAdmin = () =>
  (session = { userId: "admin-1", role: "ADMIN", customerId: null, collectorId: null, collectorStatus: null });

function wmCollector(i: number, over: Row = {}) {
  const id = `wm-col-${i}`;
  db.collectors.push({
    id,
    status: "Active",
    service_areas: ["Ado-Ekiti"],
    waste_types: ["Recyclable"],
    ...over,
  });
  db.account_links.push({
    auth_user_id: `wm-user-${i}`,
    role: "WASTE_MANAGER",
    customer_id: null,
    collector_id: id,
  });
}

function form(): FormData {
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
  };
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  seedBase();
  asWm();
});

describe("transition notifications reach the right recipient with the right type", () => {
  it("accept (assigned) notifies the customer: request_accepted", async () => {
    seedBase({ status: "ASSIGNED" });
    const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
    expect((await acceptRequest(REQ)).success).toBe(true);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({
      recipient_user_id: CUST_USER,
      type: "request_accepted",
      request_id: REQ,
      read_at: null,
    });
  });

  it("en route and completed notify the customer with their own types", async () => {
    const { markEnRoute, markCompleted } = await import("@/lib/actions/update-job-status");
    expect((await markEnRoute(REQ)).success).toBe(true);
    expect((await markCompleted(REQ)).success).toBe(true);
    expect(notes().map((n) => [n.recipient_user_id, n.type])).toEqual([
      [CUST_USER, "request_en_route"],
      [CUST_USER, "request_completed"],
    ]);
  });

  it("customer cancel of an assigned request notifies the Waste Manager: request_cancelled", async () => {
    seedBase({ status: "ASSIGNED" });
    asCustomer();
    const { cancelCustomerRequest } = await import("@/lib/actions/cancel-customer-request");
    expect((await cancelCustomerRequest(REQ)).success).toBe(true);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ recipient_user_id: WM_USER, type: "request_cancelled", request_id: REQ });
  });

  it("customer cancel of an unassigned request notifies no one", async () => {
    seedBase({ status: "PENDING", collector_id: null });
    asCustomer();
    const { cancelCustomerRequest } = await import("@/lib/actions/cancel-customer-request");
    expect((await cancelCustomerRequest(REQ)).success).toBe(true);
    expect(notes()).toHaveLength(0);
  });

  it("guest token cancel notifies the assigned WM and keeps the guest result unchanged", async () => {
    seedBase({ status: "ASSIGNED", customer_id: null });
    const { cancelCollectionRequest } = await import("@/lib/actions/cancel-collection-request");
    const res = await cancelCollectionRequest("SECRET-TRACKING-TOKEN");
    expect(res).toEqual({ success: true, request_number: "CR-1" });
    expect(notes().map((n) => [n.recipient_user_id, n.type])).toEqual([[WM_USER, "request_cancelled"]]);
  });

  it("admin status route notifies the WM (intervention) and the customer (cancel); response unchanged", async () => {
    seedBase({ status: "ASSIGNED" });
    asAdmin();
    const { PATCH } = await import("@/app/api/admin/requests/[id]/status/route");
    const res = await PATCH(
      new NextRequest("http://localhost/api/admin/requests/x/status", {
        method: "PATCH",
        body: JSON.stringify({ status: "CANCELLED" }),
      }),
      { params: Promise.resolve({ id: REQ }) }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("CANCELLED");
    expect(notes().map((n) => [n.recipient_user_id, n.type]).sort()).toEqual(
      [
        [CUST_USER, "request_cancelled"],
        [WM_USER, "request_cancelled"],
      ].sort()
    );
  });

  it("admin assign route notifies the assigned WM", async () => {
    const COL = "00000000-0000-4000-8000-0000000000aa";
    seedBase({ status: "PENDING", collector_id: null });
    db.collectors.push({ id: COL, status: "Active", service_areas: [], waste_types: [] });
    db.account_links.push({ auth_user_id: "wm-assigned", role: "WASTE_MANAGER", customer_id: null, collector_id: COL });
    asAdmin();
    const { POST } = await import("@/app/api/admin/requests/[id]/assign/route");
    const res = await POST(
      new NextRequest("http://localhost/api/admin/requests/x/assign", {
        method: "POST",
        body: JSON.stringify({ collector_id: COL }),
      }),
      { params: Promise.resolve({ id: REQ }) }
    );
    expect(res.status).toBe(200);
    expect(notes().map((n) => [n.recipient_user_id, n.type])).toEqual([["wm-assigned", "request_accepted"]]);
  });
});

describe("guest requests produce no customer notification", () => {
  it("customer_id NULL: en route and completed notify nobody", async () => {
    seedBase({ customer_id: null, status: "ACCEPTED" });
    const { markEnRoute, markCompleted } = await import("@/lib/actions/update-job-status");
    await markEnRoute(REQ);
    await markCompleted(REQ);
    expect(notes()).toHaveLength(0);
  });

  it("accept of a guest request notifies nobody", async () => {
    seedBase({ status: "ASSIGNED", customer_id: null });
    const { acceptRequest } = await import("@/lib/actions/accept-collection-request");
    expect((await acceptRequest(REQ)).success).toBe(true);
    expect(notes()).toHaveLength(0);
  });
});

describe("new eligible request fan-out", () => {
  async function create() {
    const { createCollectionRequest } = await import("@/lib/actions/create-collection-request");
    return createCollectionRequest(form());
  }

  it("notifies only eligible Active, linked Waste Managers (new_eligible_request)", async () => {
    db.collection_requests = [];
    wmCollector(1);
    wmCollector(2, { status: "Pending" });
    wmCollector(3, { service_areas: ["Ikere"] });
    wmCollector(4, { waste_types: ["Medical"] });
    const res = await create();
    expect(res.success).toBe(true);
    expect(notes().map((n) => [n.recipient_user_id, n.type])).toEqual([["wm-user-1", "new_eligible_request"]]);
    expect(notes()[0].request_id).toBe(db.collection_requests[0].id);
  });

  it("sends at exactly 50 eligible recipients", async () => {
    db.collection_requests = [];
    for (let i = 1; i <= 50; i++) wmCollector(i);
    expect((await create()).success).toBe(true);
    expect(notes()).toHaveLength(50);
  });

  it("skips the fan-out entirely at 51 eligible recipients, creation still succeeds", async () => {
    db.collection_requests = [];
    for (let i = 1; i <= 51; i++) wmCollector(i);
    expect((await create()).success).toBe(true);
    expect(notes()).toHaveLength(0);
  });

  it("guest creation still succeeds with zero eligible collectors and keeps its response shape", async () => {
    db.collection_requests = [];
    const res = await create();
    expect(Object.keys(res).sort()).toEqual(["request_number", "success", "tracking_token"]);
    expect(notes()).toHaveLength(0);
  });
});

describe("best-effort behavior", () => {
  it.each(["error", "throw"] as const)("a failing notification insert (%s) does not fail the transition", async (mode) => {
    notificationInsertMode = mode;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { markEnRoute } = await import("@/lib/actions/update-job-status");
    const res = await markEnRoute(REQ);
    expect(res).toEqual({ success: true, request_number: "CR-1" });
    expect(db.collection_requests[0].status).toBe("EN_ROUTE");
    expect(notes()).toHaveLength(0);
    expect(errSpy).toHaveBeenCalled();
    const logged = JSON.stringify(errSpy.mock.calls);
    expect(logged).not.toContain("SECRET");
    errSpy.mockRestore();
  });

  it("a failing insert does not fail guest request creation", async () => {
    notificationInsertMode = "throw";
    db.collection_requests = [];
    wmCollector(1);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { createCollectionRequest } = await import("@/lib/actions/create-collection-request");
    expect((await createCollectionRequest(form())).success).toBe(true);
    vi.restoreAllMocks();
  });
});

describe("no secrets in notification text", () => {
  it("title and message never contain tracking tokens, internal notes or addresses", async () => {
    const { markEnRoute, markCompleted } = await import("@/lib/actions/update-job-status");
    await markEnRoute(REQ);
    await markCompleted(REQ);
    seedBase({ status: "ASSIGNED", customer_id: null });
    const { cancelCollectionRequest } = await import("@/lib/actions/cancel-collection-request");
    await cancelCollectionRequest("SECRET-TRACKING-TOKEN");
    expect(notes().length).toBeGreaterThan(0);
    for (const n of notes()) {
      const text = `${n.title} ${n.message}`;
      expect(text).not.toMatch(/SECRET|tracking|claim|internal/i);
    }
  });
});

describe("list and mark-as-read are scoped to the session user", () => {
  const OWN = "20000000-0000-4000-8000-000000000001";
  const OWN_2 = "20000000-0000-4000-8000-000000000002";
  const FOREIGN = "20000000-0000-4000-8000-000000000003";
  const MISSING = "20000000-0000-4000-8000-0000000000ff";

  function seedNotes() {
    const n = (id: string, user: string, at: number): Row => ({
      id,
      recipient_user_id: user,
      type: "request_accepted",
      title: "t",
      message: "m",
      request_id: null,
      read_at: null,
      created_at: new Date(at).toISOString(),
    });
    db.notifications = [n(OWN, CUST_USER, 1), n(OWN_2, CUST_USER, 2), n(FOREIGN, CUST_USER_2, 3)];
  }
  const read = async (id: string) => {
    const { POST } = await import("@/app/api/notifications/[id]/read/route");
    return POST(new NextRequest(`http://localhost/api/notifications/${id}/read`, { method: "POST" }), {
      params: Promise.resolve({ id }),
    });
  };

  it("GET lists only own notifications, newest first, with unread count", async () => {
    seedNotes();
    asCustomer();
    const { GET } = await import("@/app/api/notifications/route");
    const body = await (await GET(new NextRequest("http://localhost/api/notifications"))).json();
    expect(body.items.map((i: Row) => i.id)).toEqual([OWN_2, OWN]);
    expect(body.unread).toBe(2);
    expect(body.total).toBe(2);
  });

  it("marking own notification read sets only read_at", async () => {
    seedNotes();
    asCustomer();
    const before = { ...db.notifications[0] };
    const res = await read(OWN);
    expect(res.status).toBe(200);
    const after = db.notifications[0];
    expect(typeof after.read_at).toBe("string");
    expect({ ...after, read_at: null }).toEqual({ ...before, read_at: null });
    // other rows untouched
    expect(db.notifications[1].read_at).toBeNull();
    expect(db.notifications[2].read_at).toBeNull();
  });

  it("a foreign id and a missing id return the identical 404 and change nothing", async () => {
    seedNotes();
    asCustomer();
    const foreign = await read(FOREIGN);
    const missing = await read(MISSING);
    const malformed = await read("not-a-uuid");
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(malformed.status).toBe(404);
    const fb = await foreign.json();
    expect(fb).toEqual(await missing.json());
    expect(fb).toEqual(await malformed.json());
    expect(db.notifications[2].read_at).toBeNull();
  });

  it("works for a Waste Manager, and rejects unauthenticated (401) and admin (403)", async () => {
    seedNotes();
    const { GET } = await import("@/app/api/notifications/route");
    asWm();
    expect((await GET(new NextRequest("http://localhost/api/notifications"))).status).toBe(200);
    session = null;
    expect((await GET(new NextRequest("http://localhost/api/notifications"))).status).toBe(401);
    expect((await read(OWN)).status).toBe(401);
    asAdmin();
    expect((await GET(new NextRequest("http://localhost/api/notifications"))).status).toBe(403);
    expect((await read(OWN)).status).toBe(403);
  });

  it("markAllRead affects only the session user's notifications", async () => {
    seedNotes();
    asCustomer();
    const { markAllNotificationsRead } = await import("@/lib/actions/notifications");
    expect((await markAllNotificationsRead()).success).toBe(true);
    expect(db.notifications.map((n) => n.read_at !== null)).toEqual([true, true, false]);
  });

  it("customer dashboard exposes recent notifications for the session user only", async () => {
    seedNotes();
    const { getDashboardForCustomer } = await import("@/lib/customer/queries");
    const d = await getDashboardForCustomer("cust-1", CUST_USER);
    expect(d.recentNotifications.map((n) => n.id).sort()).toEqual([OWN, OWN_2].sort());
  });
});
