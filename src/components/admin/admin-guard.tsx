// Server-side ADMIN enforcement for admin pages (Requirements 21.7, 21.8, 26.3).
//
// Why per-section layouts instead of one guard in src/app/admin/layout.tsx:
// the root admin layout is a client component (navigation chrome) that also
// wraps the public /admin/login page. Each protected admin section has a thin
// server `layout.tsx` that renders <AdminGuard>, so a non-admin never renders
// an admin page even if middleware is bypassed. /admin/login has no guard.
// tests/unit/admin-guard.test.ts fails if a new admin section lacks one.
//
// Role split with middleware: middleware only checks the admin claim; this
// guard uses getSessionContext (claim + account_links) to redirect each
// non-admin to their own area. Targets are never /admin/*, so no loop.

import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth/session-context';
import {
  ADMIN_LOGIN_ROUTE,
  CUSTOMER_HOME_ROUTE,
  NO_ROLE_ROUTE,
  WASTE_MANAGER_HOME_ROUTE,
} from '@/lib/constants/routes';

export async function AdminGuard({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect(ADMIN_LOGIN_ROUTE);
  switch (ctx.role) {
    case 'ADMIN':
      return <>{children}</>;
    case 'CUSTOMER':
      redirect(CUSTOMER_HOME_ROUTE);
    case 'WASTE_MANAGER':
      redirect(WASTE_MANAGER_HOME_ROUTE);
    default:
      redirect(NO_ROLE_ROUTE);
  }
}
