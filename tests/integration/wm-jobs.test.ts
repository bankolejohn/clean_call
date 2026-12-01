// @vitest-environment node
/**
 * Task 13.4: Waste Manager My Jobs loaders and /api/waste-manager routes.
 * Validates: Requirements 12.2, 12.3, 16.1, 16.2, 16.3, 16.4, 25.4
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  cookies: vi.fn(() => Promise.resolve({ getAll: vi.fn(() => []), set: vi.fn() })),
}));

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const selects: Array<{ table: string; columns: string }> = [];
let authUser: { id: string; app_metadata?: Record<string, unknown> } | null = null;

function makeBuilder(table: string) {
  let rows = [...(tables[table] ?? [])];
  let cols = '*';
  let wantCount = false;
  let from = 0;
  let to: number | null = null;
  let lim: number | null = null;
  const b: Record<string, unknown> = {};
  const run = () => {
    const total = rows.length;
    let out = rows;
    if (to !== null) out = out.slice(from, to + 1);
    if (lim !== null) out = out.slice(0, lim);
    return { data: out, count: wantCount ? total : null, error: null };
  };
  b.select = (c: string, opts?: { count?: string }) => {
    cols = c;
    wantCount = !!opts?.count;
    selects.push({ table, columns: c });
    return b;
  };
  b.eq = (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), b);
  b.in = (k: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(r[k]))), b);
  b.order = (k: string, o: { ascending: boolean }) => {
    rows = [...rows].sort((x, y) => String(x[k]).localeCompare(String(y[k])) * (o.ascending ? 1 : -1));
    return b;
  };
  b.range = (f: number, t: number) => ((from = f), (to = t), b);
  b.limit = (n: number) => ((lim = n), b);
  b.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  b.then = (res: (v: unknown) => unknown) => {
    // Emulate column projection: only explicitly listed columns are returned.
    const r = run();
    if (cols !== '*') {
      const keep = cols.split(',').map((c) => c.trim());
      r.data = r.data.map((row) => Object.fromEntries(keep.filter((k) => k in row).map((k) => [k, row[k]])));
    }
    return Promise.resolve(r).then(res);
  };
  return b;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: authUser }, error: null }) } }),
}));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({ from: (t: string) => makeBuilder(t) }) }));

vi.mock('@/lib/waste-manager/available-requests', () => ({
  listAvailableRequests: async () => ({ items: [], total: 3, page: 1, pageSize: 20, message: null }),
}));

const COLL = 'd0000000-0000-4000-8000-000000000001';
const OTHER = 'd0000000-0000-4000-8000-000000000002';
const rid = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function req(n: number, collector_id: string | null, status: string, extra: Row = {}): Row {
  return {
    id: rid(n),
    request_number: `CR-${n}`,
    full_name: `Cust ${n}`,
    phone: `080000000${n}`,
    pickup_address: 'addr',
    lga: 'Ado-Ekiti',
    waste_type: 'RECYCLABLE',
    estimated_quantity: '3 bags',
    bin_bag_count: null,
    preferred_pickup_date: '2099-01-10',
    preferred_pickup_time: 'Morning',
    additional_notes: null,
    status,
    collector_id,
    customer_id: 'cust-secret-id',
    email: 'secret@mail.test',
    internal_notes: 'SECRET-NOTE',
    tracking_token: 'SECRET-TOKEN',
    created_at: `2099-01-0${n}T00:00:00Z`,
    assigned_at: null,
    accepted_at: null,
    en_route_at: null,
    completed_at: null,
    cancelled_at: null,
    ...extra,
  };
}
function loginAs(kind: 'customer' | 'manager' | 'admin' | 'anon') {
  tables.account_links = [];
  authUser = kind === 'anon' ? null : { id: 'u1' };
  if (kind === 'customer') tables.account_links = [{ auth_user_id: 'u1', role: 'CUSTOMER', customer_id: 'c1', collector_id: null }];
  if (kind === 'manager') tables.account_links = [{ auth_user_id: 'u1', role: 'WASTE_MANAGER', customer_id: null, collector_id: COLL }];
  if (kind === 'admin') authUser = { id: 'u1', app_metadata: { role: 'ADMIN' } };
}
beforeEach(() => {
  selects.length = 0;
  tables.collection_requests = [
    req(1, COLL, 'ASSIGNED', { assigned_at: '2099-02-01T00:00:00Z' }),
    req(2, COLL, 'ACCEPTED', { accepted_at: '2099-02-02T00:00:00Z' }),
    req(3, COLL, 'EN_ROUTE', { en_route_at: '2099-02-03T00:00:00Z' }),
    req(4, COLL, 'COMPLETED', { completed_at: '2099-02-04T00:00:00Z' }),
    req(5, COLL, 'CANCELLED', { cancelled_at: '2099-02-05T00:00:00Z' }),
    req(6, OTHER, 'ACCEPTED'),
    req(7, null, 'PENDING'),
  ];
  loginAs('manager');
});

const json = (v: unknown) => JSON.stringify(v);
const ctxParams = (id: string) => ({ params: Promise.resolve({ id }) });
const listReq = (qs = '') => new NextRequest(`http://localhost/api/waste-manager/jobs${qs}`);

describe('listMyJobs', () => {
  it.each([
    ['Accepted', ['CR-2', 'CR-1']],
    ['Active', ['CR-3']],
    ['Completed', ['CR-4']],
    ['Cancelled', ['CR-5']],
  ])('%s view returns only own jobs in that bucket', async (view, expected) => {
    const { listMyJobs } = await import('@/lib/waste-manager/jobs');
    const page = await listMyJobs(view, 1);
    expect(page.items.map((i) => i.request_number)).toEqual(expected);
    expect(page.total).toBe(expected.length);
  });

  it('never includes foreign or unassigned requests in any view', async () => {
    const { listMyJobs, JOB_VIEWS } = await import('@/lib/waste-manager/jobs');
    for (const v of JOB_VIEWS) {
      const names = (await listMyJobs(v)).items.map((i) => i.request_number);
      expect(names).not.toContain('CR-6');
      expect(names).not.toContain('CR-7');
    }
  });

  it('exposes customer name/phone only for ACCEPTED, EN_ROUTE, COMPLETED', async () => {
    const { listMyJobs, JOB_VIEWS } = await import('@/lib/waste-manager/jobs');
    const all = (await Promise.all(JOB_VIEWS.map((v) => listMyJobs(v)))).flatMap((p) => p.items);
    const by = Object.fromEntries(all.map((i) => [i.request_number, i]));
    for (const n of ['CR-2', 'CR-3', 'CR-4']) {
      expect(by[n].full_name).toBe(`Cust ${n.slice(3)}`);
      expect(by[n].phone).toBeTruthy();
    }
    for (const n of ['CR-1', 'CR-5']) {
      expect(by[n].full_name).toBeNull();
      expect(by[n].phone).toBeNull();
    }
  });

  it('never outputs internal_notes, tracking_token or customer identifiers, and uses explicit columns', async () => {
    const { listMyJobs, getMyJobDetail } = await import('@/lib/waste-manager/jobs');
    const out = json([await listMyJobs('Accepted'), await getMyJobDetail(rid(2))]);
    for (const k of ['internal_notes', 'tracking_token', 'customer_id', 'collector_id', 'email']) {
      expect(out).not.toContain(`"${k}"`);
    }
    expect(out).not.toContain('SECRET');
    for (const s of selects.filter((x) => x.table === 'collection_requests')) {
      expect(s.columns).not.toBe('*');
      expect(s.columns).not.toMatch(/internal_notes|tracking_token|customer_id|email/);
    }
  });

  it('paginates', async () => {
    const { listJobsForCollector } = await import('@/lib/waste-manager/jobs');
    for (let n = 10; n < 22; n++) tables.collection_requests.push(req(1, COLL, 'ACCEPTED', { id: rid(n), request_number: `X-${n}`, created_at: `2098-01-${n}T00:00:00Z` }));
    const p2 = await listJobsForCollector(COLL, 'Accepted', 2);
    expect(p2.total).toBe(14);
    expect(p2.items).toHaveLength(4);
  });

  it('reads history for a non-Active collector (no status gate on reads)', async () => {
    tables.account_links = [{ auth_user_id: 'u1', role: 'WASTE_MANAGER', customer_id: null, collector_id: COLL }];
    tables.collectors = [{ id: COLL, status: 'SUSPENDED' }];
    const { listMyJobs } = await import('@/lib/waste-manager/jobs');
    expect((await listMyJobs('Completed')).items).toHaveLength(1);
  });
});

describe('getMyJobDetail and GET /api/waste-manager/jobs/[id]', () => {
  it('returns own job', async () => {
    const { getMyJobDetail } = await import('@/lib/waste-manager/jobs');
    expect((await getMyJobDetail(rid(3)))?.request_number).toBe('CR-3');
  });

  it('foreign, unassigned, nonexistent and malformed ids return null', async () => {
    const { getMyJobDetail } = await import('@/lib/waste-manager/jobs');
    for (const id of [rid(6), rid(7), rid(99), "x' or 1=1"]) expect(await getMyJobDetail(id)).toBeNull();
  });

  it('route returns an identical 404 for foreign, unassigned and nonexistent ids', async () => {
    const { GET } = await import('@/app/api/waste-manager/jobs/[id]/route');
    const bodies: string[] = [];
    for (const id of [rid(6), rid(7), rid(99)]) {
      const res = await GET(listReq(), ctxParams(id));
      expect(res.status).toBe(404);
      bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect((await GET(listReq(), ctxParams(rid(2)))).status).toBe(200);
  });
});

describe('getWasteManagerDashboard', () => {
  it('counts only this collector\'s jobs and recent activity', async () => {
    const { getWasteManagerDashboard } = await import('@/lib/waste-manager/jobs');
    const d = await getWasteManagerDashboard();
    expect(d.eligibleCount).toBe(3);
    expect(d.activeJobs).toBe(1);
    expect(d.completedJobs).toBe(1);
    expect(d.recentActivity.map((e) => e.request_number)).toEqual(['CR-5', 'CR-4', 'CR-3', 'CR-2', 'CR-1']);
    const out = json(d);
    expect(out).not.toContain('CR-6');
    expect(out).not.toContain('SECRET');
    expect(out).not.toMatch(/earning|payment|commission|payout/i);
  });
});

describe('401/403 on /api/waste-manager routes', () => {
  async function calls() {
    const list = (await import('@/app/api/waste-manager/jobs/route')).GET;
    const detail = (await import('@/app/api/waste-manager/jobs/[id]/route')).GET;
    const dash = (await import('@/app/api/waste-manager/dashboard/route')).GET;
    return [() => list(listReq()), () => detail(listReq(), ctxParams(rid(2))), () => dash()];
  }
  it('returns 401 without a session', async () => {
    loginAs('anon');
    for (const c of await calls()) expect((await c()).status).toBe(401);
  });
  it.each(['customer', 'admin'] as const)('returns 403 for a %s', async (kind) => {
    loginAs(kind);
    for (const c of await calls()) expect((await c()).status).toBe(403);
  });
  it('list route honours view and page for the session collector', async () => {
    const { GET } = await import('@/app/api/waste-manager/jobs/route');
    const body = await (await GET(listReq('?view=Active&page=1'))).json();
    expect(body.items.map((i: { request_number: string }) => i.request_number)).toEqual(['CR-3']);
  });
});
