// @vitest-environment node
/**
 * Task 12.4: Customer read loaders and /api/customer routes.
 * Validates: Requirements 6.2, 6.3, 9.1, 9.2, 9.3, 9.4, 9.5, 10.1, 10.2, 10.3, 10.4, 25.4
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

const ME = 'c0000000-0000-4000-8000-000000000001';
const OTHER = 'c0000000-0000-4000-8000-000000000002';
const COLL = 'd0000000-0000-4000-8000-000000000001';
const rid = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function req(n: number, customer_id: string | null, status: string, extra: Row = {}): Row {
  return {
    id: rid(n),
    request_number: `CR-${n}`,
    pickup_address: 'addr',
    lga: 'Ado-Ekiti',
    waste_type: 'RECYCLABLE',
    estimated_quantity: '3 bags',
    bin_bag_count: null,
    preferred_pickup_date: `2099-01-${String(10 + n).padStart(2, '0')}`,
    preferred_pickup_time: 'Morning',
    additional_notes: null,
    status,
    collector_id: null,
    customer_id,
    internal_notes: 'SECRET-NOTE',
    tracking_token: 'SECRET-TOKEN',
    created_at: `2099-01-0${n}T00:00:00Z`,
    reviewed_at: null,
    assigned_at: null,
    accepted_at: null,
    en_route_at: null,
    completed_at: null,
    cancelled_at: null,
    ...extra,
  };
}

function loginAs(kind: 'customer' | 'manager' | 'admin' | 'norole' | 'anon') {
  tables.account_links = [];
  authUser = kind === 'anon' ? null : { id: 'u1' };
  if (kind === 'customer') tables.account_links = [{ auth_user_id: 'u1', role: 'CUSTOMER', customer_id: ME, collector_id: null }];
  if (kind === 'manager') {
    tables.account_links = [{ auth_user_id: 'u1', role: 'WASTE_MANAGER', customer_id: null, collector_id: COLL }];
  }
  if (kind === 'admin') authUser = { id: 'u1', app_metadata: { role: 'ADMIN' } };
}

beforeEach(() => {
  selects.length = 0;
  tables.collectors = [{ id: COLL, business_name: 'GreenCo', phone: '0800', email: 'x@y.z', status: 'ACTIVE' }];
  tables.collection_requests = [
    req(1, ME, 'PENDING'),
    req(2, ME, 'UNDER_REVIEW'),
    req(3, ME, 'ASSIGNED', { collector_id: COLL, assigned_at: '2099-01-03T00:00:00Z' }),
    req(4, ME, 'EN_ROUTE', { collector_id: COLL }),
    req(5, ME, 'COMPLETED', { collector_id: COLL, completed_at: '2099-01-05T00:00:00Z' }),
    req(6, ME, 'CANCELLED', { collector_id: COLL }),
    req(7, ME, 'DISPUTED'),
    req(8, OTHER, 'PENDING'),
    req(9, null, 'PENDING'),
  ];
  loginAs('customer');
});

const FORBIDDEN_KEYS = ['internal_notes', 'tracking_token', 'collector_id', 'customer_id', 'phone', 'email', 'full_name'];
const json = (v: unknown) => JSON.stringify(v);

describe('listCustomerRequests', () => {
  it('returns only own rows, newest first, never guest or foreign', async () => {
    const { listCustomerRequests } = await import('@/lib/customer/queries');
    const page = await listCustomerRequests('All', 1);
    expect(page.items.map((i) => i.request_number)).toEqual(['CR-7', 'CR-6', 'CR-5', 'CR-4', 'CR-3', 'CR-2', 'CR-1']);
    expect(page.total).toBe(7);
    expect(page.items.map((i) => i.request_number)).not.toContain('CR-8');
    expect(page.items.map((i) => i.request_number)).not.toContain('CR-9');
  });

  it.each([
    ['Pending', ['CR-2', 'CR-1']],
    ['Active', ['CR-4', 'CR-3']],
    ['Completed', ['CR-5']],
    ['Cancelled', ['CR-6']],
  ])('%s view filters by bucket (DISPUTED only in All)', async (view, expected) => {
    const { listCustomerRequests } = await import('@/lib/customer/queries');
    expect((await listCustomerRequests(view, 1)).items.map((i) => i.request_number)).toEqual(expected);
  });

  it('paginates', async () => {
    const { listRequestsForCustomer } = await import('@/lib/customer/queries');
    for (let n = 10; n < 20; n++) tables.collection_requests.push(req(1, ME, 'PENDING', { id: rid(n), request_number: `X-${n}`, created_at: `2098-01-${n}T00:00:00Z` }));
    const p2 = await listRequestsForCustomer(ME, 'All', 2);
    expect(p2.total).toBe(17);
    expect(p2.items).toHaveLength(7);
    expect(p2.page).toBe(2);
  });

  it('shows Waste Manager business name only for ASSIGNED/ACCEPTED/EN_ROUTE/COMPLETED', async () => {
    const { listCustomerRequests } = await import('@/lib/customer/queries');
    const byNum = Object.fromEntries((await listCustomerRequests('All')).items.map((i) => [i.request_number, i]));
    expect(byNum['CR-3'].waste_manager_business_name).toBe('GreenCo');
    expect(byNum['CR-4'].waste_manager_business_name).toBe('GreenCo');
    expect(byNum['CR-5'].waste_manager_business_name).toBe('GreenCo');
    expect(byNum['CR-6'].waste_manager_business_name).toBeNull();
    expect(byNum['CR-1'].waste_manager_business_name).toBeNull();
  });

  it('never outputs privileged keys/values and uses explicit columns', async () => {
    const { listCustomerRequests } = await import('@/lib/customer/queries');
    const out = json(await listCustomerRequests('All'));
    for (const k of FORBIDDEN_KEYS) expect(out).not.toContain(`"${k}"`);
    expect(out).not.toContain('SECRET');
    expect(out).not.toContain('0800');
    for (const s of selects.filter((x) => x.table === 'collection_requests')) {
      expect(s.columns).not.toBe('*');
      expect(s.columns).not.toMatch(/internal_notes|tracking_token/);
    }
  });
});

describe('getCustomerRequestDetail', () => {
  it('returns own request with timeline and no privileged data', async () => {
    const { getCustomerRequestDetail } = await import('@/lib/customer/queries');
    const d = await getCustomerRequestDetail(rid(5));
    expect(d?.request_number).toBe('CR-5');
    expect(d?.waste_manager_business_name).toBe('GreenCo');
    expect(d?.timeline.map((t) => t.status)).toEqual(['PENDING', 'COMPLETED']);
    const out = json(d);
    for (const k of FORBIDDEN_KEYS) expect(out).not.toContain(`"${k}"`);
    expect(out).not.toContain('SECRET');
  });

  it('foreign, guest, nonexistent and malformed ids all return null', async () => {
    const { getCustomerRequestDetail } = await import('@/lib/customer/queries');
    expect(await getCustomerRequestDetail(rid(8))).toBeNull();
    expect(await getCustomerRequestDetail(rid(9))).toBeNull();
    expect(await getCustomerRequestDetail(rid(99))).toBeNull();
    expect(await getCustomerRequestDetail("x' or 1=1")).toBeNull();
  });
});

describe('getCustomerDashboard', () => {
  it('computes counts, current/next collection and recent completed from own requests', async () => {
    const { getCustomerDashboard } = await import('@/lib/customer/queries');
    const d = await getCustomerDashboard();
    expect(d.pendingCount).toBe(2);
    expect(d.activeCount).toBe(2);
    expect(d.currentCollection?.request_number).toBe('CR-4');
    expect(d.nextCollection?.request_number).toBe('CR-3');
    expect(d.recentlyCompleted.map((r) => r.request_number)).toEqual(['CR-5']);
    expect(d.recentNotifications).toEqual([]);
    expect(json(d)).not.toContain('SECRET');
  });
});

describe('role enforcement on loaders', () => {
  it('rejects non-customers', async () => {
    const { listCustomerRequests } = await import('@/lib/customer/queries');
    loginAs('manager');
    await expect(listCustomerRequests()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    loginAs('anon');
    await expect(listCustomerRequests()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('/api/customer routes', () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const mk = (p: string) => new NextRequest(`http://localhost${p}`);

  it('return 401 unauthenticated and 403 for wrong/no role', async () => {
    const list = await import('@/app/api/customer/requests/route');
    const detail = await import('@/app/api/customer/requests/[id]/route');
    const dash = await import('@/app/api/customer/dashboard/route');
    for (const [kind, status] of [['anon', 401], ['manager', 403], ['admin', 403], ['norole', 403]] as const) {
      loginAs(kind);
      expect((await list.GET(mk('/api/customer/requests'))).status).toBe(status);
      expect((await detail.GET(mk('/x'), ctx(rid(1)))).status).toBe(status);
      expect((await dash.GET()).status).toBe(status);
    }
  });

  it('list route honours view and page', async () => {
    const list = await import('@/app/api/customer/requests/route');
    const res = await list.GET(mk('/api/customer/requests?view=Completed&page=1'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items.map((i: Row) => i.request_number)).toEqual(['CR-5']);
  });

  it('detail returns identical 404 for foreign, guest and nonexistent', async () => {
    const detail = await import('@/app/api/customer/requests/[id]/route');
    const bodies = [];
    for (const n of [8, 9, 99]) {
      const res = await detail.GET(mk('/x'), ctx(rid(n)));
      expect(res.status).toBe(404);
      bodies.push(await res.json());
    }
    expect(bodies[0]).toEqual(bodies[1]);
    expect(bodies[1]).toEqual(bodies[2]);
    const ok = await detail.GET(mk('/x'), ctx(rid(3)));
    expect(ok.status).toBe(200);
  });
});
