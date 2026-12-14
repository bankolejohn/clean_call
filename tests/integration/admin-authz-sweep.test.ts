// @vitest-environment node
/**
 * Task 9.9: 401/403 sweep over every /api/admin/* route handler.
 *
 * Routes are discovered by walking src/app/api/admin at test time, so routes
 * added later (e.g. the claim-code routes of Tasks 15.5/15.11) are covered
 * automatically. The suite fails if a route.ts exports a handler that the sweep
 * does not exercise.
 *
 * Validates: Requirements 33.6, 21.7, 21.8, 25.2, 25.3
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({
  cookies: vi.fn(() => Promise.resolve({ getAll: vi.fn(() => []), set: vi.fn() })),
}));

const getUser = vi.fn();
let linkRow: Record<string, unknown> | null = null;
let collectorRow: Record<string, unknown> | null = null;

interface FromCall {
  client: 'server' | 'service';
  table: string;
  methods: string[];
}
const fromCalls: FromCall[] = [];
const rpcCalls: string[] = [];

function makeBuilder(client: 'server' | 'service', table: string) {
  const call: FromCall = { client, table, methods: [] };
  fromCalls.push(call);
  const terminal = async () => ({
    data: client === 'service' && table === 'account_links' ? linkRow : client === 'service' && table === 'collectors' ? collectorRow : null,
    error: null,
  });
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'then') return undefined;
        return (...args: unknown[]) => {
          void args;
          call.methods.push(prop);
          if (prop === 'maybeSingle' || prop === 'single') return terminal();
          return builder;
        };
      },
    }
  );
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser },
    from: (table: string) => makeBuilder('server', table),
    rpc: (name: string) => {
      rpcCalls.push(`server:${name}`);
      return makeBuilder('server', `rpc:${name}`);
    },
  }),
}));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (table: string) => makeBuilder('service', table),
    rpc: (name: string) => {
      rpcCalls.push(`service:${name}`);
      return makeBuilder('service', `rpc:${name}`);
    },
  }),
}));

// ---------------------------------------------------------------------------
// Route discovery
// ---------------------------------------------------------------------------
const ADMIN_API_DIR = path.resolve(__dirname, '../../src/app/api/admin');
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
// Next.js route segment config exports that are not handlers.
const NON_HANDLER_EXPORTS = new Set([
  'dynamic', 'dynamicParams', 'revalidate', 'fetchCache', 'runtime', 'preferredRegion', 'maxDuration', 'generateStaticParams',
]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && /^route\.(ts|tsx|js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

const routeFiles = walk(ADMIN_API_DIR);
const rel = (f: string) => path.relative(ADMIN_API_DIR, f).split(path.sep).join('/');
const hasDynamicParam = (f: string) => /\[[^\]]+\]/.test(rel(f));

type Handler = (req: NextRequest, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;
interface Target {
  file: string;
  route: string;
  method: string;
  handler: Handler;
}

const targets: Target[] = [];
const uncovered: string[] = [];
const emptyRoutes: string[] = [];

// Top-level await: modules are imported after the mocks above are registered.
for (const file of routeFiles) {
  const mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
  let found = 0;
  for (const name of Object.keys(mod)) {
    if (name === 'default' || NON_HANDLER_EXPORTS.has(name)) continue;
    if ((HTTP_METHODS as readonly string[]).includes(name) && typeof mod[name] === 'function') {
      targets.push({ file, route: rel(file), method: name, handler: mod[name] as Handler });
      found++;
    } else {
      uncovered.push(`${rel(file)}: ${name}`);
    }
  }
  if (found === 0) emptyRoutes.push(rel(file));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function call(t: Target, forged: boolean): Promise<Response> {
  const url = 'http://localhost/api/admin/x' + (t.method === 'GET' ? '?role=admin' : '');
  const headers: Record<string, string> = forged
    ? { 'x-user-role': 'admin', 'x-role': 'admin', 'content-type': 'application/json' }
    : { 'content-type': 'application/json' };
  const init: { method: string; headers: Record<string, string>; body?: string } = { method: t.method, headers };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(t.method)) {
    init.body = JSON.stringify(forged ? { role: 'admin', app_metadata: { role: 'admin' }, is_admin: true } : {});
  }
  const req = new NextRequest(url, init);
  return hasDynamicParam(t.file) ? t.handler(req, { params: Promise.resolve({ id: 'x' }) }) : t.handler(req);
}

const MUTATING = ['insert', 'update', 'delete', 'upsert'];

/** Only the getSessionContext lookups may touch the DB for a denied request. */
function assertNoBusinessAccess(role: 'none' | 'customer' | 'waste_manager') {
  const allowed = (c: FromCall) =>
    c.client === 'service' &&
    ((c.table === 'account_links') || (role === 'waste_manager' && c.table === 'collectors')) &&
    c.methods.every((m) => ['select', 'eq', 'maybeSingle'].includes(m));
  const offending = fromCalls.filter((c) => !allowed(c));
  expect(offending, `business-table access: ${JSON.stringify(offending)}`).toEqual([]);
  expect(fromCalls.flatMap((c) => c.methods).filter((m) => MUTATING.includes(m))).toEqual([]);
  expect(rpcCalls).toEqual([]);
}

const USER_ID = 'user-1';
const setUser = (u: Record<string, unknown>) => getUser.mockResolvedValue({ data: { user: { id: USER_ID, app_metadata: {}, ...u } }, error: null });

beforeEach(() => {
  vi.clearAllMocks();
  fromCalls.length = 0;
  rpcCalls.length = 0;
  linkRow = null;
  collectorRow = null;
});

// ---------------------------------------------------------------------------
// Sweep
// ---------------------------------------------------------------------------
describe('admin authz sweep: discovery', () => {
  it('finds admin API routes', () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });
  it('every route.ts exports at least one HTTP handler', () => {
    expect(emptyRoutes).toEqual([]);
  });
  it('every export of every route.ts is a covered HTTP handler', () => {
    expect(uncovered).toEqual([]);
  });
});

describe.each(targets.map((t) => [`${t.method} /api/admin/${t.route.replace(/\/?route\.\w+$/, '')}`, t] as const))(
  '%s',
  (_name, t) => {
    it('(a) no session -> 401, no data or write calls', async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: null });
      const res = await call(t, false);
      expect(res.status).toBe(401);
      expect(fromCalls).toEqual([]);
      expect(rpcCalls).toEqual([]);
    });

    it('(a) auth error from getUser -> 401', async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });
      const res = await call(t, false);
      expect(res.status).toBe(401);
      expect(fromCalls).toEqual([]);
    });

    it('(b) CUSTOMER -> 403', async () => {
      setUser({});
      linkRow = { role: 'CUSTOMER', customer_id: 'c-1', collector_id: null };
      const res = await call(t, false);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('customer');
    });

    it('(c) WASTE_MANAGER -> 403', async () => {
      setUser({});
      linkRow = { role: 'WASTE_MANAGER', customer_id: null, collector_id: 'w-1' };
      collectorRow = { status: 'Active' };
      const res = await call(t, false);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('waste_manager');
    });

    it('(d) user with no role -> 403', async () => {
      setUser({});
      linkRow = null;
      const res = await call(t, false);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('none');
    });

    it('(e) user_metadata.role=admin without app_metadata claim -> 403', async () => {
      setUser({ user_metadata: { role: 'admin' } });
      linkRow = null;
      const res = await call(t, false);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('none');
    });

    it('(f) forged admin body/headers/query do not change a 401', async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: null });
      const res = await call(t, true);
      expect(res.status).toBe(401);
      expect(fromCalls).toEqual([]);
    });

    it('(f) forged admin body/headers/query do not change a 403 (customer)', async () => {
      setUser({ user_metadata: { role: 'admin' } });
      linkRow = { role: 'CUSTOMER', customer_id: 'c-1', collector_id: null };
      const res = await call(t, true);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('customer');
    });

    it('(f) forged admin payload does not change a 403 (waste manager)', async () => {
      setUser({ user_metadata: { role: 'admin' } });
      linkRow = { role: 'WASTE_MANAGER', customer_id: null, collector_id: 'w-1' };
      collectorRow = { status: 'Active' };
      const res = await call(t, true);
      expect(res.status).toBe(403);
      assertNoBusinessAccess('waste_manager');
    });
  }
);
