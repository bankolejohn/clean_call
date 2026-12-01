import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';

const markNotificationRead = vi.fn();
const markAllNotificationsRead = vi.fn();
const updateCustomerProfile = vi.fn();
const requestEmailChange = vi.fn();
const refresh = vi.fn();

vi.mock('@/lib/actions/notifications', () => ({
  markNotificationRead: (id: string) => markNotificationRead(id),
  markAllNotificationsRead: () => markAllNotificationsRead(),
}));
vi.mock('@/lib/actions/update-profile', () => ({
  updateCustomerProfile: (fd: FormData) => updateCustomerProfile(fd),
}));
vi.mock('@/lib/actions/user-auth', () => ({
  requestEmailChange: (e: string) => requestEmailChange(e),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

import Link from 'next/link';
import { NotificationList } from '@/components/portal/notification-list';
import {
  MarkAllReadButton,
  MarkReadButton,
} from '@/components/customer/customer-notification-actions';
import { CustomerProfileForm } from '@/components/customer/customer-profile-form';
import type { Notification } from '@/types';

const mk = (over: Partial<Notification>): Notification => ({
  id: 'n1',
  recipient_user_id: 'u1',
  type: 'request_accepted',
  title: 'Request accepted',
  message: 'A collector accepted your request.',
  request_id: 'r1',
  read_at: null,
  created_at: new Date().toISOString(),
  ...over,
});

function List({ items }: { items: Notification[] }) {
  return (
    <NotificationList
      notifications={items}
      emptyMessage="You have no notifications yet."
      renderMarkRead={(n) => <MarkReadButton id={n.id} />}
      renderExtra={(n) =>
        n.request_id ? <Link href={`/customer/requests/${n.request_id}`}>View request</Link> : null
      }
    />
  );
}

const initial = { full_name: 'Ada Obi', phone: '08012345678', address: '12 Market Road', lga: 'Ado-Ekiti' };

beforeEach(() => {
  cleanup();
  [markNotificationRead, markAllNotificationsRead, updateCustomerProfile, requestEmailChange, refresh].forEach(
    (m) => m.mockReset()
  );
});

describe('customer notifications', () => {
  it('renders items, request link, and mark-as-read only for unread', () => {
    render(
      <List
        items={[
          mk({ id: 'n1' }),
          mk({ id: 'n2', title: 'Done', read_at: new Date().toISOString(), request_id: null }),
        ]}
      />
    );
    expect(screen.getByText('Request accepted')).toBeTruthy();
    expect(screen.getByText('Done')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Mark as read' })).toHaveLength(1);
    expect(screen.getAllByText('View request')).toHaveLength(1);
    expect(screen.getByText('View request').closest('a')?.getAttribute('href')).toBe('/customer/requests/r1');
  });

  it('mark as read calls the action with the id and refreshes', async () => {
    markNotificationRead.mockResolvedValue({ success: true });
    render(<List items={[mk({ id: 'abc' })]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('abc'));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('shows an error when mark as read fails', async () => {
    markNotificationRead.mockResolvedValue({ success: false, error: 'Notification not found.' });
    render(<MarkReadButton id="x" />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Notification not found.');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('mark all calls the action and refreshes', async () => {
    markAllNotificationsRead.mockResolvedValue({ success: true });
    render(<MarkAllReadButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(markAllNotificationsRead).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('shows the empty state', () => {
    render(<List items={[]} />);
    expect(screen.getByText('You have no notifications yet.')).toBeTruthy();
  });
});

describe('customer profile form', () => {
  it('submits only the whitelisted fields', async () => {
    updateCustomerProfile.mockResolvedValue({ success: true });
    render(<CustomerProfileForm initial={initial} accountEmail="ada@example.com" />);
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Ada Edited' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(updateCustomerProfile).toHaveBeenCalledTimes(1));
    const fd = updateCustomerProfile.mock.calls[0][0] as FormData;
    expect(Array.from(fd.keys()).sort()).toEqual(['address', 'full_name', 'lga', 'phone']);
    expect(fd.get('full_name')).toBe('Ada Edited');
    expect((await screen.findByRole('status')).textContent).toContain('updated');
  });

  it('displays field errors and root errors from the server', async () => {
    updateCustomerProfile.mockResolvedValueOnce({ success: false, fieldErrors: { phone: 'Phone unavailable' } });
    render(<CustomerProfileForm initial={initial} accountEmail="ada@example.com" />);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Phone unavailable');

    updateCustomerProfile.mockResolvedValueOnce({ success: false, error: 'Something went wrong' });
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Something went wrong'));
  });

  it('shows the account email read-only and has no status or role controls', () => {
    render(<CustomerProfileForm initial={initial} accountEmail="ada@example.com" />);
    const email = screen.getByLabelText('Account email') as HTMLInputElement;
    expect(email.value).toBe('ada@example.com');
    expect(email.readOnly).toBe(true);
    expect(screen.queryByLabelText(/status|role/i)).toBeNull();
    expect(screen.getByRole('link', { name: 'Change password' }).getAttribute('href')).toBe('/forgot-password');
  });

  it('change email shows the generic message', async () => {
    requestEmailChange.mockResolvedValue({ success: true, message: 'Check your inbox if valid.' });
    render(<CustomerProfileForm initial={initial} accountEmail="ada@example.com" />);
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    fireEvent.change(screen.getByLabelText('New email address'), { target: { value: 'new@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send confirmation' }));
    await waitFor(() => expect(requestEmailChange).toHaveBeenCalledWith('new@example.com'));
    expect((await screen.findByRole('status')).textContent).toBe('Check your inbox if valid.');
    expect(updateCustomerProfile).not.toHaveBeenCalled();
  });
});
