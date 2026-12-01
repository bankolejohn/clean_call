import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const listMyJobs = vi.fn();
const getMyJobDetail = vi.fn();
const getSessionContext = vi.fn();
const acceptRequest = vi.fn();
const markEnRoute = vi.fn();
const markCompleted = vi.fn();
const refresh = vi.fn();
const notFound = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

vi.mock('@/lib/waste-manager/jobs', () => ({
  JOB_VIEWS: ['Accepted', 'Active', 'Completed', 'Cancelled'],
  listMyJobs: (v: string, p: number) => listMyJobs(v, p),
  getMyJobDetail: (id: string) => getMyJobDetail(id),
}));
vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));
vi.mock('@/lib/actions/accept-collection-request', () => ({ acceptRequest: (id: string) => acceptRequest(id) }));
vi.mock('@/lib/actions/update-job-status', () => ({
  markEnRoute: (id: string) => markEnRoute(id),
  markCompleted: (id: string) => markCompleted(id),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  notFound: () => notFound(),
}));

import MyJobsPage from '@/app/waste-manager/jobs/page';
import JobDetailPage from '@/app/waste-manager/jobs/[id]/page';

const job = (over: Record<string, unknown> = {}) => ({
  id: 'j1',
  request_number: 'CC-2025-0001',
  full_name: 'Ada Obi',
  phone: '08012345678',
  pickup_address: '12 Allen Ave',
  lga: 'Ikeja',
  waste_type: 'Household',
  estimated_quantity: 'About 3 bags',
  bin_bag_count: 3,
  preferred_pickup_date: '2025-02-01',
  preferred_pickup_time: 'Morning',
  additional_notes: 'Gate code 42',
  status: 'ACCEPTED',
  assigned_at: null,
  accepted_at: '2025-01-02T10:00:00Z',
  en_route_at: null,
  completed_at: null,
  cancelled_at: null,
  // Must never render:
  internal_notes: 'SECRET-NOTE',
  tracking_token: 'SECRET-TOKEN',
  ...over,
});

const page = (items: unknown[], view = 'Accepted') => ({ items, total: items.length, page: 1, pageSize: 10, view });

async function renderList(items: unknown[], view?: string) {
  listMyJobs.mockResolvedValue(page(items, view ?? 'Accepted'));
  render(await MyJobsPage({ searchParams: Promise.resolve({ view }) }));
}

async function renderDetail(j: unknown) {
  getMyJobDetail.mockResolvedValue(j);
  render(await JobDetailPage({ params: Promise.resolve({ id: 'j1' }) }));
}

beforeEach(() => {
  [listMyJobs, getMyJobDetail, getSessionContext, acceptRequest, markEnRoute, markCompleted, refresh, notFound].forEach(
    (m) => m.mockClear(),
  );
  getSessionContext.mockResolvedValue({ role: 'WASTE_MANAGER', collectorStatus: 'Active' });
});
afterEach(cleanup);

describe('My Jobs list', () => {
  it('renders tabs and passes the view', async () => {
    await renderList([job()], 'Active');
    expect(listMyJobs).toHaveBeenCalledWith('Active', 1);
    for (const t of ['Accepted', 'Active', 'Completed', 'Cancelled']) {
      expect(screen.getByRole('link', { name: t }).getAttribute('href')).toBe(`/waste-manager/jobs?view=${t}`);
    }
    expect(screen.getByRole('link', { name: 'Active' }).getAttribute('aria-current')).toBe('page');
  });

  it('falls back to Accepted for an unknown view', async () => {
    await renderList([], 'bogus');
    expect(listMyJobs).toHaveBeenCalledWith('Accepted', 1);
  });

  it('renders card fields and a tel link, never internal fields', async () => {
    await renderList([job()]);
    expect(screen.getByText('CC-2025-0001')).toBeTruthy();
    expect(screen.getByText('Household')).toBeTruthy();
    expect(screen.getByText(/12 Allen Ave, Ikeja/)).toBeTruthy();
    expect(screen.getByText(/2025-02-01/)).toBeTruthy();
    expect(screen.getByText('About 3 bags')).toBeTruthy();
    expect(screen.getByText('Gate code 42')).toBeTruthy();
    expect(screen.getByText('Ada Obi')).toBeTruthy();
    expect(screen.getByRole('link', { name: '08012345678' }).getAttribute('href')).toBe('tel:08012345678');
    expect(document.body.innerHTML).not.toMatch(/SECRET/);
  });

  it('shows no contact when the view provides none', async () => {
    await renderList([job({ status: 'ASSIGNED', full_name: null, phone: null })]);
    expect(screen.queryByText('Ada Obi')).toBeNull();
    expect(document.body.innerHTML).not.toContain('tel:');
    expect(screen.getByRole('button', { name: 'Accept job' })).toBeTruthy();
  });

  it('shows an empty message', async () => {
    await renderList([], 'Completed');
    expect(screen.getByText(/No completed jobs/)).toBeTruthy();
  });
});

describe('Job detail and actions', () => {
  it('calls notFound when the job is missing', async () => {
    getMyJobDetail.mockResolvedValue(null);
    await expect(JobDetailPage({ params: Promise.resolve({ id: 'x' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
  });

  it('shows details and timeline', async () => {
    await renderDetail(job());
    expect(screen.getByText('Ada Obi')).toBeTruthy();
    expect(screen.getByLabelText('Request status timeline')).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/SECRET/);
  });

  it('ACCEPTED shows I am on my way and refreshes on success', async () => {
    markEnRoute.mockResolvedValue({ success: true });
    await renderDetail(job());
    fireEvent.click(screen.getByRole('button', { name: "I'm on my way" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(markEnRoute).toHaveBeenCalledWith('j1');
  });

  it('displays the exact server message on failure', async () => {
    markEnRoute.mockResolvedValue({ success: false, error: 'This request is no longer available.' });
    await renderDetail(job());
    fireEvent.click(screen.getByRole('button', { name: "I'm on my way" }));
    expect((await screen.findByRole('alert')).textContent).toBe('This request is no longer available.');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('EN_ROUTE requires confirmation before completing', async () => {
    markCompleted.mockResolvedValue({ success: true });
    await renderDetail(job({ status: 'EN_ROUTE' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as completed' }));
    expect(markCompleted).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark completed' }));
    await waitFor(() => expect(markCompleted).toHaveBeenCalledWith('j1'));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('ASSIGNED shows Accept job calling acceptRequest', async () => {
    acceptRequest.mockResolvedValue({ success: true });
    await renderDetail(job({ status: 'ASSIGNED', full_name: null, phone: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Accept job' }));
    await waitFor(() => expect(acceptRequest).toHaveBeenCalledWith('j1'));
  });

  it.each(['COMPLETED', 'CANCELLED', 'DISPUTED'])('%s has no buttons', async (status) => {
    await renderDetail(job({ status }));
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('hides actions and shows the approval message for non-Active collectors', async () => {
    getSessionContext.mockResolvedValue({ role: 'WASTE_MANAGER', collectorStatus: 'Pending' });
    await renderDetail(job());
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText(/must be approved/)).toBeTruthy();
    expect(screen.getByText('CC-2025-0001')).toBeTruthy();
  });
});
