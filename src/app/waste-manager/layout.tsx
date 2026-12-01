import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session-context';
import { logoutUser } from '@/lib/actions/user-auth';
import { countUnreadForUser } from '@/lib/notifications/queries';
import { PortalShell, ApprovalBanner } from '@/components/portal';

/**
 * Waste Manager portal guard (Requirements 12.1, 12.4, 4.5, 4.6, 26.1, 26.3).
 * Role is enforced on the server from getSessionContext.
 *
 * Self_Service_Switch: it gates sign-up, claim and sign-in only. Already-linked
 * users keep using the portal regardless of the switch, so it is not read here.
 *
 * Non-Active collectors can still reach the portal (profile and status stay
 * visible); the action files deny request operations.
 */
export default async function WasteManagerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect('/login');
  if (ctx.role === 'ADMIN') redirect('/admin/dashboard');
  if (ctx.role === 'CUSTOMER') redirect('/customer/dashboard');
  if (ctx.role !== 'WASTE_MANAGER') redirect('/account/no-role');

  let unreadCount = 0;
  try {
    unreadCount = await countUnreadForUser(ctx.userId);
  } catch {
    unreadCount = 0;
  }

  return (
    <PortalShell role="WASTE_MANAGER" unreadCount={unreadCount} logoutAction={logoutUser}>
      <ApprovalBanner status={ctx.collectorStatus} />
      {children}
    </PortalShell>
  );
}
