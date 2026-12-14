// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getSessionContext = vi.fn();
const countUnreadForUser = vi.fn();
vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));
vi.mock('@/lib/notifications/queries', () => ({ countUnreadForUser: (id: string) => countUnreadForUser(id) }));
vi.mock('@/lib/actions/user-auth', () => ({ logoutUser: async () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));

import CustomerLayout from '@/app/customer/layout';

const ctx = (role: string | null) => ({ userId: 'u1', role, customerId: null, collectorId: null, collectorStatus: null });

beforeEach(() => {
  getSessionContext.mockReset();
  countUnreadForUser.mockReset();
});

describe('CustomerLayout', () => {
  it.each([
    [null, '/login'],
    [ctx('ADMIN'), '/admin/dashboard'],
    [ctx('WASTE_MANAGER'), '/waste-manager/dashboard'],
    [ctx(null), '/account/no-role'],
  ])('redirects %j to %s', async (c, to) => {
    getSessionContext.mockResolvedValue(c);
    await expect(CustomerLayout({ children: 'x' })).rejects.toThrow(`REDIRECT:${to}`);
  });

  it('renders PortalShell for CUSTOMER with the unread count', async () => {
    getSessionContext.mockResolvedValue(ctx('CUSTOMER'));
    countUnreadForUser.mockResolvedValue(4);
    const el = (await CustomerLayout({ children: 'kids' })) as { props: Record<string, unknown> };
    expect(el.props.role).toBe('CUSTOMER');
    expect(el.props.unreadCount).toBe(4);
    expect(el.props.children).toBe('kids');
    expect(typeof el.props.logoutAction).toBe('function');
    expect(countUnreadForUser).toHaveBeenCalledWith('u1');
  });

  it('falls back to 0 when the unread count fails', async () => {
    getSessionContext.mockResolvedValue(ctx('CUSTOMER'));
    countUnreadForUser.mockRejectedValue(new Error('db'));
    const el = (await CustomerLayout({ children: 'k' })) as { props: Record<string, unknown> };
    expect(el.props.unreadCount).toBe(0);
  });
});
