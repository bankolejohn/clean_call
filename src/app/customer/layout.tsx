import { redirect } from 'next/navigation';
import { PortalShell } from '@/components/portal';
import { getSessionContext } from '@/lib/auth/session-context';
import { logoutUser } from '@/lib/actions/user-auth';
import { countUnreadForUser } from '@/lib/notifications/queries';

/**
 * Customer portal layout. Role is enforced on the server (Requirements 6.1,
 * 6.4, 26.1, 26.3, 26.5).
 *
 * Self_Service_Switch: the switch gates sign-up, claim and sign-in only. An
 * already-linked CUSTOMER with a valid session may keep using the portal
 * regardless of the switch, so it is deliberately not checked here.
 */
export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect('/login');
  if (ctx.role === 'ADMIN') redirect('/admin/dashboard');
  if (ctx.role === 'WASTE_MANAGER') redirect('/waste-manager/dashboard');
  if (ctx.role !== 'CUSTOMER') redirect('/account/no-role');

  let unreadCount = 0;
  try {
    unreadCount = await countUnreadForUser(ctx.userId);
  } catch {
    unreadCount = 0;
  }

  return (
    <PortalShell role="CUSTOMER" logoutAction={logoutUser} unreadCount={unreadCount}>
      {children}
    </PortalShell>
  );
}
