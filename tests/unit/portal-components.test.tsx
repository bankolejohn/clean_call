import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { StatusBadge, STATUS_LABELS } from '@/components/portal/status-badge';
import { RequestCard } from '@/components/portal/request-card';
import { RequestTimeline } from '@/components/portal/request-timeline';
import { NotificationList } from '@/components/portal/notification-list';
import { REQUEST_STATUSES } from '@/lib/constants/request-status';
import type { CustomerRequestView, EligibleRequestView, Notification } from '@/types';

afterEach(cleanup);

const customer: CustomerRequestView = {
  id: 'r1',
  request_number: 'CC-2025-0001',
  pickup_address: '12 Marina Rd',
  lga: 'Ikeja',
  waste_type: 'Household' as CustomerRequestView['waste_type'],
  estimated_quantity: '2 bags',
  bin_bag_count: 2,
  preferred_pickup_date: '2025-02-01',
  preferred_pickup_time: 'Morning',
  additional_notes: null,
  status: 'ASSIGNED',
  created_at: '2025-01-01T10:00:00Z',
  reviewed_at: '2025-01-02T10:00:00Z',
  assigned_at: '2025-01-03T10:00:00Z',
  accepted_at: null,
  en_route_at: null,
  completed_at: null,
  cancelled_at: null,
};

describe('StatusBadge', () => {
  it('renders a distinct accessible label for every status incl. DISPUTED', () => {
    const seen = new Set<string>();
    for (const s of REQUEST_STATUSES) {
      const { unmount } = render(<StatusBadge status={s} />);
      const text = screen.getByText(STATUS_LABELS[s]).closest('[data-status]')!.textContent!;
      expect(text).toContain(`Status: ${STATUS_LABELS[s]}`);
      seen.add(STATUS_LABELS[s]);
      unmount();
    }
    expect(seen.size).toBe(REQUEST_STATUSES.length);
    expect(STATUS_LABELS.DISPUTED).toBe('Disputed');
  });
});

describe('RequestCard', () => {
  it('renders provided fields and the Waste Manager name', () => {
    render(<RequestCard request={customer} assignedWasteManagerName="Eco Ltd" actions={<button>Cancel</button>} />);
    expect(screen.getByText('CC-2025-0001')).toBeTruthy();
    expect(screen.getByText('Household')).toBeTruthy();
    expect(screen.getByText('12 Marina Rd, Ikeja')).toBeTruthy();
    expect(screen.getByText('2025-02-01 · Morning')).toBeTruthy();
    expect(screen.getByText('Eco Ltd')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('omits fields that are not provided (eligible view has no address, no manager)', () => {
    const eligible: EligibleRequestView = {
      id: 'r2',
      request_number: 'CC-2025-0002',
      lga: 'Yaba',
      waste_type: 'Household' as EligibleRequestView['waste_type'],
      estimated_quantity: '1',
      bin_bag_count: null,
      preferred_pickup_date: '2025-02-02',
      preferred_pickup_time: 'Evening',
      additional_notes: null,
      status: 'ASSIGNED',
      created_at: '2025-01-01T10:00:00Z',
    };
    render(<RequestCard request={eligible} />);
    expect(screen.getByText('Yaba')).toBeTruthy();
    expect(screen.queryByText('Waste Manager')).toBeNull();
    expect(screen.queryByText(/Marina/)).toBeNull();
  });

  it('never renders internal_notes or tracking_token even if present', () => {
    const leaky = { ...customer, internal_notes: 'SECRET-NOTE', tracking_token: 'SECRET-TOKEN', additional_notes: 'EXTRA' };
    const { container } = render(<RequestCard request={leaky} />);
    expect(container.textContent).not.toContain('SECRET-NOTE');
    expect(container.textContent).not.toContain('SECRET-TOKEN');
    expect(container.textContent).not.toContain('EXTRA');
  });
});

describe('RequestTimeline', () => {
  it('marks reached steps done, the next step current, the rest upcoming', () => {
    render(
      <RequestTimeline
        status="ASSIGNED"
        timestamps={{ created_at: customer.created_at, reviewed_at: customer.reviewed_at, assigned_at: customer.assigned_at }}
      />,
    );
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('data-state'))).toEqual([
      'done', 'done', 'current', 'upcoming', 'upcoming', 'upcoming',
    ]);
    expect(items[2].getAttribute('aria-current')).toBe('step');
  });

  it('appends a Cancelled step and shows neutral Disputed', () => {
    const { unmount } = render(<RequestTimeline status="CANCELLED" timestamps={{ created_at: customer.created_at, cancelled_at: '2025-01-05T10:00:00Z' }} />);
    expect(screen.getByText(/^Cancelled/)).toBeTruthy();
    unmount();
    render(<RequestTimeline status="DISPUTED" timestamps={{ created_at: customer.created_at }} />);
    expect(screen.getByText(/^Disputed/)).toBeTruthy();
  });
});

describe('NotificationList', () => {
  const base: Notification = {
    id: 'n1',
    recipient_user_id: 'u1',
    type: 'REQUEST_ASSIGNED' as Notification['type'],
    title: 'Unread one',
    message: 'msg1',
    request_id: null,
    read_at: null,
    created_at: '2025-01-01T09:00:00Z',
  };
  const read: Notification = { ...base, id: 'n2', title: 'Read one', read_at: '2025-01-01T09:30:00Z' };

  it('styles read/unread and offers mark-read only for unread items', () => {
    render(
      <NotificationList
        notifications={[base, read]}
        now={new Date('2025-01-01T11:00:00Z')}
        renderMarkRead={(n) => <button>Mark read {n.id}</button>}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0].getAttribute('data-read')).toBe('false');
    expect(items[1].getAttribute('data-read')).toBe('true');
    expect(within(items[0]).getByText('Unread')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark read n1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark read n2' })).toBeNull();
    expect(screen.getAllByText('2 hr ago').length).toBe(2);
  });

  it('shows an empty message', () => {
    render(<NotificationList notifications={[]} />);
    expect(screen.getByText('You have no notifications.')).toBeTruthy();
  });
});
