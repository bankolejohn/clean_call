// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getUser = vi.fn();
const linkResult = vi.fn();
const collectorResult = vi.fn();
const fromCalls: Array<{ table: string; eqs: Array<[string, unknown]> }> = [];

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser } }),
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      const call = { table, eqs: [] as Array<[string, unknown]> };
      fromCalls.push(call);
      const builder = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          call.eqs.push([col, val]);
          return builder;
        },
        maybeSingle: async () => (table === 'account_links' ? linkResult() : collectorResult()),
      };
      return builder;
    },
  }),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import { getSessionContext } from '@/lib/auth/session-context';
import {
  AuthError,
  requireRole,
  guardApi,
  authErrorResponse,
  notFoundResponse,
  unauthorizedResponse,
  forbiddenResponse,
  notFoundOrForbidden,
} from '@/lib/auth/guard';

const USER = 'user-1';
const asUser = (extra: Record<string, unknown> = {}) =>
  getUser.mockResolvedValue({ data: { user: { id: USER, app_metadata: {}, ...extra } }, error: null });

beforeEach(() => {
  vi.clearAllMocks();
  fromCalls.length = 0;
  linkResult.mockResolvedValue({ data: null, error: null });
  collectorResult.mockResolvedValue({ data: null, error: null });
});

describe('getSessionContext', () => {
  it('returns null with no session', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await getSessionContext()).toBeNull();
  });

  it('returns null for an invalid session', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid JWT' } });
    expect(await getSessionContext()).toBeNull();
  });

  it('derives ADMIN from app_metadata without a link lookup', async () => {
    asUser({ app_metadata: { role: 'admin' } });
    expect(await getSessionContext()).toEqual({
      userId: USER, role: 'ADMIN', customerId: null, collectorId: null, collectorStatus: null,
    });
    expect(fromCalls).toHaveLength(0);
  });

  it('ignores user_metadata.role', async () => {
    asUser({ user_metadata: { role: 'admin' } });
    const ctx = await getSessionContext();
    expect(ctx?.role).toBeNull();
  });

  it('ignores a non-exact admin claim', async () => {
    asUser({ app_metadata: { role: 'Admin' } });
    expect((await getSessionContext())?.role).toBeNull();
  });

  it('returns CUSTOMER from the link, scoped by the verified user id', async () => {
    asUser();
    linkResult.mockResolvedValue({
      data: { role: 'CUSTOMER', customer_id: 'cust-1', collector_id: null }, error: null,
    });
    expect(await getSessionContext()).toEqual({
      userId: USER, role: 'CUSTOMER', customerId: 'cust-1', collectorId: null, collectorStatus: null,
    });
    expect(fromCalls[0]).toEqual({ table: 'account_links', eqs: [['auth_user_id', USER]] });
  });

  it('returns WASTE_MANAGER with collectorStatus', async () => {
    asUser();
    linkResult.mockResolvedValue({
      data: { role: 'WASTE_MANAGER', customer_id: null, collector_id: 'col-1' }, error: null,
    });
    collectorResult.mockResolvedValue({ data: { status: 'Active' }, error: null });
    expect(await getSessionContext()).toEqual({
      userId: USER, role: 'WASTE_MANAGER', customerId: null, collectorId: 'col-1', collectorStatus: 'Active',
    });
    expect(fromCalls[1]).toEqual({ table: 'collectors', eqs: [['id', 'col-1']] });
  });

  it('returns role null when there is no link', async () => {
    asUser();
    expect(await getSessionContext()).toEqual({
      userId: USER, role: null, customerId: null, collectorId: null, collectorStatus: null,
    });
  });

  it('returns role null when the link lookup errors', async () => {
    asUser();
    linkResult.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect((await getSessionContext())?.role).toBeNull();
  });

  it('ignores customer_id/collector_id forged in user_metadata', async () => {
    asUser({ user_metadata: { customer_id: 'evil', collector_id: 'evil', role: 'CUSTOMER' } });
    const ctx = await getSessionContext();
    expect(ctx).toMatchObject({ role: null, customerId: null, collectorId: null });
  });
});

describe('requireRole / guardApi', () => {
  it('throws UNAUTHENTICATED without a session -> 401', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireRole('ADMIN')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    const r = await guardApi('ADMIN');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(401);
      expect(await r.response.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('throws FORBIDDEN for the wrong role -> 403', async () => {
    asUser();
    linkResult.mockResolvedValue({
      data: { role: 'CUSTOMER', customer_id: 'c', collector_id: null }, error: null,
    });
    await expect(requireRole('ADMIN')).rejects.toBeInstanceOf(AuthError);
    const r = await guardApi('WASTE_MANAGER');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(403);
      expect(await r.response.json()).toEqual({ error: 'Forbidden' });
    }
  });

  it('denies a session with no determinable role on every role', async () => {
    asUser();
    for (const role of ['ADMIN', 'CUSTOMER', 'WASTE_MANAGER'] as const) {
      await expect(requireRole(role)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('admits ADMIN only via app_metadata, not user_metadata', async () => {
    asUser({ user_metadata: { role: 'admin' } });
    await expect(requireRole('ADMIN')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    asUser({ app_metadata: { role: 'admin' } });
    await expect(requireRole('ADMIN')).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('accepts any of several allowed roles', async () => {
    asUser();
    linkResult.mockResolvedValue({
      data: { role: 'CUSTOMER', customer_id: 'c', collector_id: null }, error: null,
    });
    const r = await guardApi('ADMIN', 'CUSTOMER');
    expect(r.ok && r.ctx.customerId).toBe('c');
  });

  it('ignores forged role/customer_id in body and headers', async () => {
    asUser();
    linkResult.mockResolvedValue({
      data: { role: 'CUSTOMER', customer_id: 'real', collector_id: null }, error: null,
    });
    // The guard takes no request input; forged values cannot influence it.
    void new Request('http://x/api', {
      method: 'POST',
      headers: { 'x-role': 'ADMIN', 'x-customer-id': 'evil' },
      body: JSON.stringify({ role: 'ADMIN', customer_id: 'evil', collector_id: 'evil' }),
    });
    const ctx = await requireRole('CUSTOMER');
    expect(ctx.customerId).toBe('real');
    await expect(requireRole('ADMIN')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('response helpers', () => {
  it('maps AuthError codes and ignores other errors', async () => {
    expect(authErrorResponse(new AuthError('UNAUTHENTICATED'))?.status).toBe(401);
    expect(authErrorResponse(new AuthError('FORBIDDEN'))?.status).toBe(403);
    expect(authErrorResponse(new Error('x'))).toBeNull();
  });

  it('401/403 bodies are exact', async () => {
    expect(await unauthorizedResponse().json()).toEqual({ error: 'Unauthorized' });
    expect(await forbiddenResponse().json()).toEqual({ error: 'Forbidden' });
  });

  it('404 is identical for missing and not-owned resources', async () => {
    const a = notFoundResponse();
    const b = notFoundResponse();
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(await a.text()).toBe(await b.text());
  });

  it('notFoundOrForbidden triggers the framework 404', () => {
    expect(() => notFoundOrForbidden()).toThrow('NEXT_NOT_FOUND');
  });
});
