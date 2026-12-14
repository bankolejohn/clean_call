import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';

const getSessionContext = vi.fn();
const loginUser = vi.fn();
let enabled = true;

vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));
vi.mock('@/lib/config/self-service', () => ({ isSelfServiceEnabled: () => enabled }));
vi.mock('@/lib/actions/user-auth', () => ({ loginUser: (fd: FormData) => loginUser(fd) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));

import LoginPage from '@/app/login/page';

const ctx = (role: string | null) => ({ userId: 'u', role, customerId: null, collectorId: null, collectorStatus: null });
const hrefs = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));

beforeEach(() => {
  cleanup();
  getSessionContext.mockReset().mockResolvedValue(null);
  loginUser.mockReset();
  enabled = true;
});

describe('/login page', () => {
  it('renders the form and all links when enabled', async () => {
    render(await LoginPage());
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(hrefs()).toEqual(
      expect.arrayContaining(['/forgot-password', '/register/account', '/claim', '/', '/admin/login'])
    );
  });

  it('shows one generic error returned by the action', async () => {
    loginUser.mockResolvedValue({ success: false, error: 'Invalid credentials. Please try again.' });
    render(await LoginPage());
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever1' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Invalid credentials'));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('hides the form and shows a note when the switch is off', async () => {
    enabled = false;
    render(await LoginPage());
    expect(screen.getByText(/not available yet/i)).toBeTruthy();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(hrefs()).toContain('/admin/login');
    expect(hrefs()).not.toContain('/register/account');
  });

  it.each([
    ['ADMIN', '/admin/dashboard'],
    ['CUSTOMER', '/customer/dashboard'],
    ['WASTE_MANAGER', '/waste-manager/dashboard'],
  ])('redirects a signed-in %s to its home', async (role, to) => {
    getSessionContext.mockResolvedValue(ctx(role));
    await expect(LoginPage()).rejects.toThrow(`REDIRECT:${to}`);
  });

  it('does not redirect a portal user while the switch is off', async () => {
    enabled = false;
    getSessionContext.mockResolvedValue(ctx('CUSTOMER'));
    await expect(LoginPage()).resolves.toBeTruthy();
  });

  it('shows a claim note instead of redirecting a signed-in user with no role', async () => {
    getSessionContext.mockResolvedValue(ctx(null));
    render(await LoginPage());
    expect(screen.getByText(/not linked yet/i)).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
  });
});
