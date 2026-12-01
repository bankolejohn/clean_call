import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const listAvailableRequests = vi.fn();
const acceptRequest = vi.fn();
const declineRequest = vi.fn();
const push = vi.fn();
const refresh = vi.fn();

vi.mock('@/lib/waste-manager/available-requests', () => ({
  listAvailableRequests: (p: number) => listAvailableRequests(p),
}));
vi.mock('@/lib/actions/accept-collection-request', () => ({
  acceptRequest: (id: string) => acceptRequest(id),
}));
vi.mock('@/lib/actions/decline-collection-request', () => ({
  declineRequest: (id: string) => declineRequest(id),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));

import AvailableRequestsPage from '@/app/waste-manager/available/page';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  request_number: 'CC-2025-0001',
  lga: 'Ikeja',
  waste_type: 'Household',
  estimated_quantity: 'About 3 bags',
  bin_bag_count: 3,
  preferred_pickup_date: '2025-02-01',
  preferred_pickup_time: 'Morning',
  additional_notes: 'Gate code 42',
  status: 'PENDING',
  created_at: '2025-01-01T10:00:00Z',
  // Must never be rendered even if present:
  customer_phone: '08012345678',
  customer_email: 'secret@example.com',
  ...over,
});

const result = (over: Record<string, unknown> = {}) => ({
  items: [item()],
  total: 1,
  page: 1,
  pageSize: 20,
  message: null,
  ...over,
});

async function renderPage(r: unknown, page?: string) {
  listAvailableRequests.mockResolvedValue(r);
  const ui = await AvailableRequestsPage({ searchParams: Promise.resolve({ page }) });
  return render(ui);
}

beforeEach(() => {
  [listAvailableRequests, acceptRequest, declineRequest, push, refresh].forEach((m) => m.mockReset());
});
afterEach(cleanup);

describe('Available Requests page', () => {
  it('renders safe fields only and passes the page number', async () => {
    await renderPage(result(), '2');
    expect(listAvailableRequests).toHaveBeenCalledWith(2);
    expect(screen.getByText('CC-2025-0001')).toBeTruthy();
    expect(screen.getByText('Household')).toBeTruthy();
    expect(screen.getByText('Ikeja')).toBeTruthy();
    expect(screen.getByText('About 3 bags')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Gate code 42')).toBeTruthy();
    expect(screen.getByText(/2025-02-01/)).toBeTruthy();
    const html = document.body.innerHTML;
    expect(html).not.toContain('08012345678');
    expect(html).not.toContain('secret@example.com');
  });

  it('accept calls the action with the id only and navigates to jobs', async () => {
    acceptRequest.mockResolvedValue({ success: true });
    await renderPage(result());
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/waste-manager/jobs'));
    expect(acceptRequest).toHaveBeenCalledWith('r1');
    expect(acceptRequest.mock.calls[0]).toHaveLength(1);
  });

  it('shows the server error inline and refreshes', async () => {
    acceptRequest.mockResolvedValue({ success: false, error: 'This request is no longer available.' });
    await renderPage(result());
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This request is no longer available.');
    expect(refresh).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('decline requires confirmation, then calls the action with the id only', async () => {
    declineRequest.mockResolvedValue({ success: true });
    await renderPage(result());
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(declineRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm decline' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(declineRequest).toHaveBeenCalledWith('r1');
    expect(declineRequest.mock.calls[0]).toHaveLength(1);
  });

  it('cancelling the decline confirmation does not call the action', async () => {
    await renderPage(result());
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
    expect(declineRequest).not.toHaveBeenCalled();
  });

  it('buttons have a 44px minimum height', async () => {
    await renderPage(result());
    for (const name of ['Accept', 'Decline']) {
      expect(screen.getByRole('button', { name }).className).toContain('min-h-11');
    }
  });

  it('not-approved state shows the message and profile link, no buttons', async () => {
    await renderPage(result({ items: [], total: 0, message: 'Your account is awaiting approval.' }));
    expect(screen.getByText('Your account is awaiting approval.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /profile/i }).getAttribute('href')).toBe('/waste-manager/profile');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('empty state', async () => {
    await renderPage(result({ items: [], total: 0 }));
    expect(screen.getByText('No requests match your service areas right now')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows pagination links when there are multiple pages', async () => {
    await renderPage(result({ total: 45, page: 2 }));
    expect(screen.getByRole('link', { name: 'Previous' }).getAttribute('href')).toBe('/waste-manager/available?page=1');
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/waste-manager/available?page=3');
  });
});
