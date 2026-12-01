import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { ReactElement } from 'react';

const listCustomerRequests = vi.fn();
const getCustomerRequestDetail = vi.fn();
const cancelCustomerRequest = vi.fn();
const refresh = vi.fn();

vi.mock('@/lib/customer/queries', async () => {
  const actual = await vi.importActual<typeof import('@/lib/customer/queries')>('@/lib/customer/queries').catch(() => null);
  return {
    CUSTOMER_VIEWS: ['All', 'Pending', 'Active', 'Completed', 'Cancelled'],
    listCustomerRequests: (v: string, p: number) => listCustomerRequests(v, p),
    getCustomerRequestDetail: (id: string) => getCustomerRequestDetail(id),
    ...(actual ? {} : {}),
  };
});
vi.mock('@/lib/actions/cancel-customer-request', () => ({
  cancelCustomerRequest: (id: string) => cancelCustomerRequest(id),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
  useRouter: () => ({ refresh }),
}));

import ListPage from '@/app/customer/requests/page';
import DetailPage from '@/app/customer/requests/[id]/page';
import { CancelRequestButton } from '@/components/customer/cancel-request-button';

const base = {
  id: 'r1',
  request_number: 'CC-0001',
  pickup_address: '1 Main St',
  lga: 'Ikeja',
  waste_type: 'Household',
  estimated_quantity: 'Medium',
  bin_bag_count: 3,
  preferred_pickup_date: '2030-01-05',
  preferred_pickup_time: 'Morning',
  additional_notes: 'Gate code 42',
  status: 'PENDING',
  created_at: '2030-01-01T10:00:00Z',
  reviewed_at: null,
  assigned_at: null,
  accepted_at: null,
  en_route_at: null,
  completed_at: null,
  cancelled_at: null,
  waste_manager_business_name: null,
  timeline: [],
  internal_notes: 'SECRET-NOTE',
  tracking_token: 'SECRET-TOKEN',
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function renderList(sp: Record<string, string> = {}) {
  const el = (await ListPage({ searchParams: Promise.resolve(sp) })) as ReactElement;
  return render(el);
}

describe('My Requests page', () => {
  it('renders view tabs and passes view/page to the loader', async () => {
    listCustomerRequests.mockResolvedValue({ items: [], total: 0, page: 2, pageSize: 10, view: 'Active' });
    await renderList({ view: 'Active', page: '2' });
    expect(listCustomerRequests).toHaveBeenCalledWith('Active', 2);
    for (const v of ['All', 'Pending', 'Active', 'Completed', 'Cancelled']) {
      expect(screen.getByRole('link', { name: v })).toBeTruthy();
    }
    expect(screen.getByRole('link', { name: 'Active' }).getAttribute('aria-current')).toBe('page');
  });

  it('falls back to All for an unknown view', async () => {
    listCustomerRequests.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10, view: 'All' });
    await renderList({ view: 'bogus' });
    expect(listCustomerRequests).toHaveBeenCalledWith('All', 1);
  });

  it('renders cards with the Waste Manager name and pagination', async () => {
    listCustomerRequests.mockResolvedValue({
      items: [{ ...base, status: 'ASSIGNED', waste_manager_business_name: 'GreenCo' }],
      total: 25,
      page: 1,
      pageSize: 10,
      view: 'All',
    });
    await renderList();
    expect(screen.getAllByTestId('request-card')).toHaveLength(1);
    expect(screen.getByText('GreenCo')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/customer/requests?page=2');
    expect(screen.queryByRole('link', { name: 'Previous' })).toBeNull();
  });

  it('shows an empty state and the created notice', async () => {
    listCustomerRequests.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10, view: 'Pending' });
    await renderList({ view: 'Pending', created: '1' });
    expect(screen.getByText('You have no pending requests.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('created');
  });
});

async function renderDetail(status: string, extra: Record<string, unknown> = {}) {
  getCustomerRequestDetail.mockResolvedValue({ ...base, status, ...extra });
  const el = (await DetailPage({ params: Promise.resolve({ id: 'r1' }) })) as ReactElement;
  return render(el);
}

describe('Request detail page', () => {
  it('renders fields and never internal ones', async () => {
    const { container } = await renderDetail('COMPLETED', {
      waste_manager_business_name: 'GreenCo',
      completed_at: '2030-01-06T10:00:00Z',
    });
    for (const t of ['CC-0001', 'Household', 'Gate code 42', 'GreenCo', '1 Main St, Ikeja']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    expect(screen.getByText('Completed', { selector: 'dt' })).toBeTruthy();
    expect(screen.getByLabelText('Request status timeline')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to My Requests' })).toBeTruthy();
    expect(container.innerHTML).not.toContain('SECRET-NOTE');
    expect(container.innerHTML).not.toContain('SECRET-TOKEN');
  });

  it.each(['PENDING', 'UNDER_REVIEW', 'ASSIGNED', 'ACCEPTED'])('shows Cancel for %s', async (s) => {
    await renderDetail(s);
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy();
  });

  it.each(['EN_ROUTE', 'COMPLETED', 'CANCELLED', 'DISPUTED'])('hides Cancel for %s', async (s) => {
    await renderDetail(s);
    expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();
  });

  it('calls notFound for a missing request', async () => {
    getCustomerRequestDetail.mockResolvedValue(null);
    await expect(DetailPage({ params: Promise.resolve({ id: 'x' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('CancelRequestButton', () => {
  it('requires confirmation, then cancels and refreshes', async () => {
    cancelCustomerRequest.mockResolvedValue({ success: true });
    render(<CancelRequestButton requestId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(cancelCustomerRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, cancel request' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(cancelCustomerRequest).toHaveBeenCalledWith('r1');
  });

  it('can back out of the confirmation', () => {
    render(<CancelRequestButton requestId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep request' }));
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeTruthy();
    expect(cancelCustomerRequest).not.toHaveBeenCalled();
  });

  it('shows the server message on failure and does not refresh', async () => {
    cancelCustomerRequest.mockResolvedValue({ success: false, error: 'This request can no longer be cancelled.' });
    render(<CancelRequestButton requestId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, cancel request' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('no longer be cancelled'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
