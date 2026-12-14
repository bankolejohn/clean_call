// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getUser = vi.fn();
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser } }),
}));

import { middleware, config } from '@/middleware';
import { decideRedirect, areaOf } from '@/lib/auth/route-protection';

type AuthState = 'anon' | 'admin' | 'customer' | 'waste_manager' | 'no_role';
const STATES: AuthState[] = ['anon', 'admin', 'customer', 'waste_manager', 'no_role'];
const PATHS = [
  '/admin',
  '/admin/dashboard',
  '/admin/login',
  '/customer',
  '/customer/requests',
  '/customer/login',
  '/waste-manager',
  '/waste-manager/jobs',
  '/waste-manager/login',
];

// Middleware sees only (authenticated, admin claim); non-admin roles are
// indistinguishable to it, which is exactly the documented split.
const flags = (s: AuthState) => ({ authenticated: s !== 'anon', isAdmin: s === 'admin' });

async function run(path: string, s: AuthState) {
  getUser.mockResolvedValue({
    data: { user: s === 'anon' ? null : { id: 'u1', app_metadata: s === 'admin' ? { role: 'admin' } : {} } },
  });
  const res = await middleware(new NextRequest(`http://localhost${path}?x=1`));
  const loc = res.headers.get('location');
  return { status: res.status, path: loc ? new URL(loc).pathname : null, loc };
}

beforeEach(() => getUser.mockReset());

describe('middleware matcher', () => {
  it('covers admin, customer and waste-manager only', () => {
    expect(config.matcher).toEqual(['/admin/:path*', '/customer/:path*', '/waste-manager/:path*']);
  });
});

describe('unauthenticated redirects', () => {
  it.each([
    ['/admin/dashboard', '/admin/login'],
    ['/admin', '/admin/login'],
    ['/customer/requests', '/login'],
    ['/waste-manager/jobs', '/login'],
  ])('%s -> %s', async (from, to) => {
    const r = await run(from, 'anon');
    expect(r.status).toBe(307);
    expect(r.path).toBe(to);
    expect(r.loc).not.toContain('x=1');
  });
});

describe('public login pages are never redirected', () => {
  it.each(['/admin/login', '/customer/login', '/waste-manager/login'])('%s', async (p) => {
    for (const s of STATES) {
      const r = await run(p, s);
      expect(r.path).toBeNull();
    }
  });
});

describe('authenticated redirects', () => {
  it('non-admin on /admin goes to /login (server guard picks the dashboard)', async () => {
    for (const s of ['customer', 'waste_manager', 'no_role'] as AuthState[]) {
      expect((await run('/admin/dashboard', s)).path).toBe('/login');
    }
  });
  it('admin passes /admin', async () => {
    expect((await run('/admin/dashboard', 'admin')).path).toBeNull();
  });
  it('admin on portals goes to the admin dashboard', async () => {
    expect((await run('/customer/requests', 'admin')).path).toBe('/admin/dashboard');
    expect((await run('/waste-manager', 'admin')).path).toBe('/admin/dashboard');
  });
  it('non-admin users pass portal paths (server layouts enforce the role)', async () => {
    expect((await run('/customer', 'customer')).path).toBeNull();
    expect((await run('/waste-manager/jobs', 'waste_manager')).path).toBeNull();
  });
  it('a forged non-"admin" claim does not grant admin', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u', app_metadata: { role: 'Admin' } } } });
    const res = await middleware(new NextRequest('http://localhost/admin/dashboard'));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });
});

describe('no redirect cycle (state x area exhaustive)', () => {
  it('following redirects terminates within 2 hops for every combination', () => {
    for (const s of STATES) {
      for (const p of PATHS) {
        let cur = p;
        const seen = new Set<string>();
        for (let hop = 0; hop < 5; hop++) {
          const next = decideRedirect({ pathname: cur, ...flags(s) });
          if (next === null) break;
          expect(seen.has(next)).toBe(false);
          seen.add(next);
          cur = next;
        }
        // Must have terminated at a non-redirecting path.
        expect(decideRedirect({ pathname: cur, ...flags(s) })).toBeNull();
        expect(seen.size).toBeLessThanOrEqual(2);
      }
    }
  });

  it('non-protected paths are never redirected', () => {
    for (const p of ['/', '/request-pickup', '/request/abc', '/register', '/login', '/administrator']) {
      expect(areaOf(p)).toBeNull();
      for (const s of STATES) expect(decideRedirect({ pathname: p, ...flags(s) })).toBeNull();
    }
  });
});
