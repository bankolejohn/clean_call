// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const getWasteManagerDashboard = vi.fn();
const getSessionContext = vi.fn();
vi.mock('@/lib/waste-manager/jobs', () => ({ getWasteManagerDashboard: () => getWasteManagerDashboard() }));
vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));

import WasteManagerDashboardPage from '@/app/waste-manager/dashboard/page';

const base = { eligibleCount: 7, activeJobs: 3, completedJobs: 12, recentActivity: [], notifications: [] };
async function render(status: string | null = 'Active', data: unknown = base) {
  getSessionContext.mockResolvedValue({ userId: 'u', role: 'WASTE_MANAGER', collectorId: 'c', customerId: null, collectorStatus: status });
  if (data instanceof Error) getWasteManagerDashboard.mockRejectedValue(data);
  else getWasteManagerDashboard.mockResolvedValue(data);
  return renderToStaticMarkup(await WasteManagerDashboardPage());
}

beforeEach(() => {
  getWasteManagerDashboard.mockReset();
  getSessionContext.mockReset();
});

describe('Waste Manager dashboard', () => {
  it('shows counts and links', async () => {
    const html = await render();
    expect(html).toContain('>7<');
    expect(html).toContain('>3<');
    expect(html).toContain('>12<');
    expect(html).toContain('href="/waste-manager/available"');
    expect(html).toContain('href="/waste-manager/jobs?view=Active"');
    expect(html).toContain('href="/waste-manager/notifications"');
    expect(html).toContain('View all');
    expect(html).not.toContain('pending-approval-note');
  });

  it('shows empty states', async () => {
    const html = await render();
    expect(html).toContain('No recent activity yet.');
    expect(html).toContain('You have no notifications yet.');
  });

  it('renders recent activity and notifications', async () => {
    const html = await render('Active', {
      ...base,
      recentActivity: [{ request_id: 'r1', request_number: 'CC-0001', status: 'COMPLETED', at: '2025-01-01T00:00:00Z' }],
      notifications: [{ id: 'n1', title: 'Job assigned', message: 'Check it', read_at: null, created_at: '2025-01-01T00:00:00Z' }],
    });
    expect(html).toContain('CC-0001');
    expect(html).toContain('Completed');
    expect(html).toContain('Job assigned');
  });

  it('shows the pending-approval explanation for non-Active collectors', async () => {
    const html = await render('Pending', { ...base, eligibleCount: 0, activeJobs: 0, completedJobs: 0 });
    expect(html).toContain('pending-approval-note');
    expect(html).toContain('once your account is approved');
    expect(html).toContain('>0<');
  });

  it('shows a friendly error state when loading fails', async () => {
    const html = await render('Active', new Error('boom'));
    expect(html).toContain('could not load your dashboard');
    expect(html).not.toContain('boom');
  });

  it('never mentions earnings or payments', async () => {
    const html = await render();
    expect(html).not.toMatch(/earning|payment|commission|payout|₦|revenue/i);
  });
});
