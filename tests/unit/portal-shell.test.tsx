import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/customer/requests/abc' }));

import { PortalShell } from '@/components/portal/portal-shell';
import { CUSTOMER_NAV, WASTE_MANAGER_NAV } from '@/components/portal/nav-config';

afterEach(cleanup);
const logout = vi.fn();

describe('PortalShell', () => {
  it.each([
    ['CUSTOMER', CUSTOMER_NAV, 'Customer'],
    ['WASTE_MANAGER', WASTE_MANAGER_NAV, 'Waste Manager'],
  ] as const)('renders nav for %s', (role, items, label) => {
    render(<PortalShell role={role} logoutAction={logout}>x</PortalShell>);
    expect(screen.getByText(label)).toBeTruthy();
    const top = screen.getByRole('navigation', { name: 'Primary' , hidden: true });
    for (const item of items) {
      const link = within(top).getByText(item.label, { exact: false }).closest('a');
      expect(link?.getAttribute('href')).toBe(item.href);
    }
    expect(items).toHaveLength(5);
  });

  it('uses the specified routes', () => {
    expect(CUSTOMER_NAV.map((i) => i.href)).toEqual([
      '/customer/dashboard', '/customer/request-pickup', '/customer/requests',
      '/customer/notifications', '/customer/profile',
    ]);
    expect(WASTE_MANAGER_NAV.map((i) => i.href)).toEqual([
      '/waste-manager/dashboard', '/waste-manager/available', '/waste-manager/jobs',
      '/waste-manager/notifications', '/waste-manager/profile',
    ]);
  });

  it('marks the active link with aria-current, including nested paths', () => {
    render(<PortalShell role="CUSTOMER" logoutAction={logout}>x</PortalShell>);
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(current.length).toBe(2); // top + bottom nav
    current.forEach((el) => expect(el.getAttribute('href')).toBe('/customer/requests'));
  });

  it('renders a logout form with a submit button', () => {
    const { container } = render(<PortalShell role="CUSTOMER" logoutAction={logout}>x</PortalShell>);
    const form = container.querySelector('header form');
    expect(form).toBeTruthy();
    expect(form?.querySelector('button[type="submit"]')?.textContent).toContain('Logout');
  });

  it('shows the unread count badge, caps at 99+, hides at 0', () => {
    const { rerender } = render(<PortalShell role="CUSTOMER" unreadCount={3} logoutAction={logout}>x</PortalShell>);
    expect(screen.getAllByTestId('unread-badge')[0].textContent).toBe('3');
    rerender(<PortalShell role="CUSTOMER" unreadCount={150} logoutAction={logout}>x</PortalShell>);
    expect(screen.getAllByTestId('unread-badge')[0].textContent).toBe('99+');
    rerender(<PortalShell role="CUSTOMER" unreadCount={0} logoutAction={logout}>x</PortalShell>);
    expect(screen.queryByTestId('unread-badge')).toBeNull();
  });

  it('has landmarks, touch targets and no fixed-width overflow classes', () => {
    const { container } = render(<PortalShell role="WASTE_MANAGER" logoutAction={logout}>body</PortalShell>);
    expect(container.querySelector('header')).toBeTruthy();
    expect(container.querySelector('main')?.textContent).toBe('body');
    expect(container.querySelectorAll('nav').length).toBe(2);
    container.querySelectorAll('a, button').forEach((el) => {
      expect(el.className).toMatch(/min-h-11/);
    });
    const html = container.innerHTML;
    expect(html).toContain('overflow-x-hidden');
    expect(html).not.toMatch(/\bw-\[\d+px\]|\bmin-w-\[\d+px\]|\bw-screen\b/);
  });
});
