import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const getCustomerDashboard = vi.fn();
let failLoad = false;
vi.mock('@/lib/customer/queries', () => ({
  getCustomerDashboard: async () => {
    if (failLoad) throw new Error('secret db failure');
    return getCustomerDashboard();
  },
}));

import CustomerDashboardPage from '@/app/customer/dashboard/page';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  request_number: 'CC-0001',
  status: 'ASSIGNED',
  waste_type: 'Household',
  lga: 'Ikeja',
  pickup_address: '1 Main St',
  waste_manager_business_name: 'GreenCo',
  ...over,
});
const empty = {
  activeCount: 0,
  pendingCount: 0,
  currentCollection: null,
  nextCollection: null,
  recentlyCompleted: [],
  recentNotifications: [],
};
async function show() {
  render(await CustomerDashboardPage());
}

beforeEach(() => {
  failLoad = false;
  getCustomerDashboard.mockReset();
});

describe('CustomerDashboardPage', () => {
  it('shows counts, collection, completed, notifications and the CTA', async () => {
    getCustomerDashboard.mockResolvedValue({
      ...empty,
      activeCount: 3,
      pendingCount: 2,
      nextCollection: item(),
      recentlyCompleted: [item({ id: 'r2', request_number: 'CC-0002', status: 'COMPLETED' })],
      recentNotifications: [
        { id: 'n1', title: 'Pickup scheduled', message: 'msg', read_at: null, created_at: new Date().toISOString() },
      ],
    });
    await show();
    expect(screen.getByTestId('active-count').textContent).toBe('3');
    expect(screen.getByTestId('pending-count').textContent).toBe('2');
    expect(screen.getByText('CC-0001')).toBeTruthy();
    expect(screen.getAllByText('GreenCo').length).toBeGreaterThan(0);
    expect(screen.getByText('CC-0002')).toBeTruthy();
    expect(screen.getByText('Pickup scheduled')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View all' }).getAttribute('href')).toBe('/customer/notifications');
    expect(screen.getByRole('link', { name: 'Request Waste Pickup' }).getAttribute('href')).toBe(
      '/customer/request-pickup',
    );
  });

  it('prefers the current collection over the next', async () => {
    getCustomerDashboard.mockResolvedValue({
      ...empty,
      currentCollection: item({ request_number: 'CUR-1', status: 'EN_ROUTE' }),
      nextCollection: item({ id: 'x', request_number: 'NXT-1' }),
    });
    await show();
    expect(screen.getByText('CUR-1')).toBeTruthy();
    expect(screen.queryByText('NXT-1')).toBeNull();
  });

  it('renders empty states for a new user', async () => {
    getCustomerDashboard.mockResolvedValue(empty);
    await show();
    expect(screen.getByText(/No upcoming collection yet/)).toBeTruthy();
    expect(screen.getByText(/No completed pickups yet/)).toBeTruthy();
    expect(screen.getByText(/no notifications yet/)).toBeTruthy();
    expect(screen.getByTestId('active-count').textContent).toBe('0');
  });

  it('shows a friendly error without leaking details', async () => {
    failLoad = true;
    await show();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/couldn't load your dashboard/);
    expect(document.body.textContent).not.toMatch(/secret db failure/);
    expect(screen.getByRole('link', { name: 'Request Waste Pickup' })).toBeTruthy();
  });
});
