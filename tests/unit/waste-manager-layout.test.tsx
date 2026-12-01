// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PROVIDER_STATUSES } from '@/lib/constants/provider-status';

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

import WasteManagerLayout from '@/app/waste-manager/layout';
import { PortalShell, ApprovalBanner, approvalBannerFor } from '@/components/portal';

const ctx = (role: string | null, collectorStatus: string | null = null) => ({
  userId: 'u1',
  role,
  customerId: null,
  collectorId: role === 'WASTE_MANAGER' ? 'c1' : null,
  collectorStatus,
});

type El = { type: unknown; props: Record<string, unknown> & { children: [{ type: unknown; props: { status: unknown } }, unknown] } };

beforeEach(() => {
  getSessionContext.mockReset();
  countUnreadForUser.mockReset();
  countUnreadForUser.mockResolvedValue(0);
});

describe('WasteManagerLayout redirects', () => {
  it.each([
    [null, '/login'],
    [ctx('ADMIN'), '/admin/dashboard'],
    [ctx('CUSTOMER'), '/customer/dashboard'],
    [ctx(null), '/account/no-role'],
  ])('redirects %j to %s', async (c, to) => {
    getSessionContext.mockResolvedValue(c);
    await expect(WasteManagerLayout({ children: 'x' })).rejects.toThrow(`REDIRECT:${to}`);
  });
});

describe('WasteManagerLayout for WASTE_MANAGER', () => {
  it('renders PortalShell with unread count and the banner', async () => {
    getSessionContext.mockResolvedValue(ctx('WASTE_MANAGER', 'Pending'));
    countUnreadForUser.mockResolvedValue(4);
    const el = (await WasteManagerLayout({ children: 'kids' })) as unknown as El;
    expect(el.type).toBe(PortalShell);
    expect(el.props.role).toBe('WASTE_MANAGER');
    expect(el.props.unreadCount).toBe(4);
    expect(typeof el.props.logoutAction).toBe('function');
    const [banner, kids] = el.props.children;
    expect(banner.type).toBe(ApprovalBanner);
    expect(banner.props.status).toBe('Pending');
    expect(kids).toBe('kids');
  });

  it('tolerates unread count failure with 0', async () => {
    getSessionContext.mockResolvedValue(ctx('WASTE_MANAGER', 'Active'));
    countUnreadForUser.mockRejectedValue(new Error('db'));
    const el = (await WasteManagerLayout({ children: 'k' })) as unknown as El;
    expect(el.props.unreadCount).toBe(0);
  });
});

describe('approvalBannerFor', () => {
  it('shows nothing for Active', () => {
    expect(approvalBannerFor('Active')).toBeNull();
  });
  it.each(['Pending', 'Contacted', 'Verified', 'Inactive'] as const)('awaiting approval for %s', (s) => {
    const b = approvalBannerFor(s);
    expect(b?.message).toContain('Your account is awaiting approval. You can update your profile, but you cannot accept collection requests yet');
  });
  it.each(['Suspended', 'Rejected'] as const)('unavailable message for %s', (s) => {
    const b = approvalBannerFor(s);
    expect(b?.tone).toBe('danger');
    expect(b?.message).toContain('All request operations are unavailable');
  });
  it('covers every provider status', () => {
    for (const s of PROVIDER_STATUSES) expect(approvalBannerFor(s) === null).toBe(s === 'Active');
  });
});
