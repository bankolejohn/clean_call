import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';

const getSessionContext = vi.fn();
const requestPasswordRecovery = vi.fn();
const updatePassword = vi.fn();
const push = vi.fn();
let enabled = true;

vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));
vi.mock('@/lib/config/self-service', () => ({ isSelfServiceEnabled: () => enabled }));
vi.mock('@/lib/actions/user-auth', () => ({
  requestPasswordRecovery: (e: string) => requestPasswordRecovery(e),
  updatePassword: (p: string) => updatePassword(p),
  logoutUser: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import ForgotPasswordPage from '@/app/forgot-password/page';
import ResetPasswordPage from '@/app/reset-password/page';
import NoRolePage from '@/app/account/no-role/page';
import { RECOVERY_CONFIRMATION_MESSAGE } from '@/components/auth/recovery-forms';

const hrefs = () => screen.getAllByRole('link').map((a) => a.getAttribute('href'));

beforeEach(() => {
  cleanup();
  enabled = true;
  push.mockReset();
  requestPasswordRecovery.mockReset().mockResolvedValue({ success: true });
  updatePassword.mockReset();
  getSessionContext.mockReset().mockResolvedValue({ userId: 'u', role: 'CUSTOMER' });
});

describe('/forgot-password', () => {
  it.each(['known@example.com', 'nobody@example.com'])('shows the same message for %s', async (email) => {
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(RECOVERY_CONFIRMATION_MESSAGE));
    expect(requestPasswordRecovery).toHaveBeenCalledWith(email);
  });

  it('shows the same message even if the action throws', async () => {
    requestPasswordRecovery.mockRejectedValue(new Error('boom'));
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(RECOVERY_CONFIRMATION_MESSAGE));
  });

  it('has back links and a not-available note when the switch is off', () => {
    enabled = false;
    render(<ForgotPasswordPage />);
    expect(screen.getByText(/not available yet/i)).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(hrefs()).toEqual(expect.arrayContaining(['/login', '/']));
  });
});

describe('/reset-password', () => {
  it('rejects mismatched passwords without calling the action', async () => {
    render(await ResetPasswordPage());
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'password124' } });
    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));
    await waitFor(() => expect(screen.getByText('Passwords do not match')).toBeTruthy());
    expect(updatePassword).not.toHaveBeenCalled();
  });

  it('redirects to the returned role home on success', async () => {
    updatePassword.mockResolvedValue({ success: true, redirectTo: '/customer/dashboard' });
    render(await ResetPasswordPage());
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /set new password/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/customer/dashboard'));
  });

  it('shows the invalid/expired state without a session', async () => {
    getSessionContext.mockResolvedValue(null);
    render(await ResetPasswordPage());
    expect(screen.getByText(/invalid or has expired/i)).toBeTruthy();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(hrefs()).toContain('/forgot-password');
  });
});

describe('/account/no-role', () => {
  it('links to registration and claim and offers logout', () => {
    enabled = false;
    render(<NoRolePage />);
    expect(hrefs()).toEqual(expect.arrayContaining(['/register/account', '/claim', '/']));
    expect(screen.getByRole('button', { name: /log out/i })).toBeTruthy();
  });
});
