import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const listMyNotifications = vi.fn();
const getWasteManagerProfile = vi.fn();
const markNotificationRead = vi.fn();
const markAllNotificationsRead = vi.fn();
const updateWasteManagerProfile = vi.fn();
const requestEmailChange = vi.fn();
const refresh = vi.fn();

vi.mock('@/lib/notifications/queries', () => ({
  listMyNotifications: (p: number) => listMyNotifications(p),
}));
vi.mock('@/lib/profile/loaders', () => ({
  getWasteManagerProfile: () => getWasteManagerProfile(),
}));
vi.mock('@/lib/actions/notifications', () => ({
  markNotificationRead: (id: string) => markNotificationRead(id),
  markAllNotificationsRead: () => markAllNotificationsRead(),
}));
vi.mock('@/lib/actions/update-profile', () => ({
  updateWasteManagerProfile: (fd: FormData) => updateWasteManagerProfile(fd),
}));
vi.mock('@/lib/actions/user-auth', () => ({
  requestEmailChange: (e: string) => requestEmailChange(e),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

import NotificationsPage from '@/app/waste-manager/notifications/page';
import ProfilePage from '@/app/waste-manager/profile/page';

const note = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  recipient_user_id: 'u1',
  type: 'new_eligible_request',
  title: 'New request nearby',
  message: 'A request matches your area',
  request_id: null,
  read_at: null,
  created_at: '2025-01-01T10:00:00Z',
  ...over,
});

const page = (over: Record<string, unknown> = {}) => ({
  items: [note()],
  total: 1,
  unread: 1,
  page: 1,
  pageSize: 20,
  ...over,
});

async function renderNotifications(r: unknown, p?: string) {
  listMyNotifications.mockResolvedValue(r);
  return render(await NotificationsPage({ searchParams: Promise.resolve({ page: p }) }));
}

const profile = (over: Record<string, unknown> = {}) => ({
  business_name: 'Green Co',
  contact_person: 'Ade',
  phone: '08012345678',
  business_address: '1 Market Road',
  service_areas: ['Ado-Ekiti'],
  waste_types: ['General Waste'],
  staff_count: 5,
  vehicle_count: 2,
  years_in_operation: 3,
  cac_number: 'RC123',
  status: 'Active',
  account_email: 'wm@example.com',
  ...over,
});

async function renderProfile(over: Record<string, unknown> = {}) {
  getWasteManagerProfile.mockResolvedValue(profile(over));
  return render(await ProfilePage());
}

beforeEach(() => {
  [
    listMyNotifications,
    getWasteManagerProfile,
    markNotificationRead,
    markAllNotificationsRead,
    updateWasteManagerProfile,
    requestEmailChange,
    refresh,
  ].forEach((m) => m.mockReset());
});
afterEach(cleanup);

describe('Waste Manager notifications page', () => {
  it('lists notifications, marks one read, then refreshes', async () => {
    markNotificationRead.mockResolvedValue({ success: true });
    await renderNotifications(page(), '2');
    expect(listMyNotifications).toHaveBeenCalledWith(2);
    expect(screen.getByText('New request nearby')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(markNotificationRead).toHaveBeenCalledWith(note().id);
  });

  it('marks all read and shows a server error', async () => {
    markAllNotificationsRead.mockResolvedValue({ success: false, error: 'Nope' });
    await renderNotifications(page());
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Nope'));
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows the empty state and omits read-only controls for read items', async () => {
    await renderNotifications(page({ items: [], total: 0, unread: 0 }));
    expect(screen.getByText('You have no notifications yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull();
  });

  it('links to the job when request_id is present and paginates', async () => {
    await renderNotifications(
      page({ items: [note({ request_id: 'req-9', read_at: '2025-01-02T00:00:00Z' })], total: 45, unread: 0 }),
    );
    expect(screen.getByRole('link', { name: 'View job' }).getAttribute('href')).toBe('/waste-manager/jobs/req-9');
    expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/waste-manager/notifications?page=2');
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
  });
});

describe('Waste Manager profile page', () => {
  it('shows status read-only with no status input, and email read-only', async () => {
    const { container } = await renderProfile({ status: 'Pending' });
    expect(screen.getByTestId('status-badge').textContent).toBe('Pending');
    expect(container.querySelector('[name="status"], #status, input[name*="status" i]')).toBeNull();
    expect(screen.getByTestId('account-email').textContent).toBe('wm@example.com');
    expect(screen.getByRole('button', { name: 'Change email' })).toBeTruthy();
    expect(screen.queryByTestId('review-note')).toBeNull();
  });

  it('shows the admin review note for Verified and Active only', async () => {
    await renderProfile({ status: 'Verified' });
    expect(screen.getByTestId('review-note')).toBeTruthy();
    cleanup();
    await renderProfile({ status: 'Active' });
    expect(screen.getByTestId('review-note')).toBeTruthy();
  });

  it('submits only the ten whitelisted fields', async () => {
    updateWasteManagerProfile.mockResolvedValue({ success: true });
    await renderProfile();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateWasteManagerProfile).toHaveBeenCalled());
    const fd = updateWasteManagerProfile.mock.calls[0][0] as FormData;
    expect(Array.from(new Set(fd.keys())).sort()).toEqual(
      [
        'business_address',
        'business_name',
        'cac_number',
        'contact_person',
        'phone',
        'service_areas',
        'staff_count',
        'vehicle_count',
        'waste_types',
        'years_in_operation',
      ].sort(),
    );
    expect(fd.getAll('service_areas')).toEqual(['Ado-Ekiti']);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('updated'));
  });

  it('shows server field errors and general errors', async () => {
    updateWasteManagerProfile.mockResolvedValue({ success: false, fieldErrors: { phone: 'Bad phone' } });
    await renderProfile();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText(/Bad phone/)).toBeTruthy());
  });

  it('shows a general server error', async () => {
    updateWasteManagerProfile.mockResolvedValue({ success: false, error: 'Server broke' });
    await renderProfile();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByText('Server broke')).toBeTruthy());
  });

  it('requests an email change', async () => {
    requestEmailChange.mockResolvedValue({ success: true, message: 'Check your inbox' });
    await renderProfile();
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    fireEvent.change(screen.getByLabelText('New email address'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
    await waitFor(() => expect(screen.getByText('Check your inbox')).toBeTruthy());
    expect(requestEmailChange).toHaveBeenCalledWith('new@example.com');
  });
});
