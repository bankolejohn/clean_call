// Pure, Edge-safe route-protection decision (Requirements 26.1-26.7, 21.8).
//
// LAYERING (middleware is NOT the authorization layer, Requirement 26.6):
//   * Middleware can only learn "is there a verified user" and "does the user's
//     app_metadata.role claim equal 'admin'". It cannot read account_links
//     (no DB / service client on the Edge), so it cannot tell a Customer from a
//     Waste Manager. It therefore does only cheap redirects.
//   * Server components / layouts / routes (getSessionContext + requireRole)
//     make the real decision, including exact own-dashboard redirects for
//     Customers and Waste Managers.
//
// LOOP AVOIDANCE: every redirect target is either a public page that is never
// redirected (login pages, /login which is outside the matcher) or a
// destination the same user is allowed to view (an admin sent to /admin/home).

import {
  ADMIN_HOME_ROUTE,
  ADMIN_LOGIN_ROUTE,
  LOGIN_ROUTE,
  PUBLIC_AUTH_PAGES,
} from '@/lib/constants/routes';

export type Area = 'admin' | 'customer' | 'waste-manager';

export function areaOf(pathname: string): Area | null {
  const is = (p: string) => pathname === p || pathname.startsWith(p + '/');
  if (is('/admin')) return 'admin';
  if (is('/customer')) return 'customer';
  if (is('/waste-manager')) return 'waste-manager';
  return null;
}

export function isPublicAuthPage(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PUBLIC_AUTH_PAGES.includes(normalized);
}

/**
 * Returns the path to redirect to, or null to let the request through.
 * `isAdmin` must come from the verified user's app_metadata.role claim.
 */
export function decideRedirect(input: {
  pathname: string;
  authenticated: boolean;
  isAdmin: boolean;
}): string | null {
  const { pathname, authenticated, isAdmin } = input;
  const area = areaOf(pathname);
  if (!area) return null;
  if (isPublicAuthPage(pathname)) return null;

  if (!authenticated) {
    if (area === 'admin') return ADMIN_LOGIN_ROUTE;
    return LOGIN_ROUTE;
  }

  if (area === 'admin') {
    // Signed in without the admin claim: send to the shared entry page, which
    // routes the user to their own dashboard (/login is outside the matcher).
    return isAdmin ? null : LOGIN_ROUTE;
  }

  // customer / waste-manager area. An admin has no portal here: send to the
  // admin dashboard. Any other authenticated user passes; the server layout
  // enforces the exact role (Customer vs Waste Manager vs none).
  return isAdmin ? ADMIN_HOME_ROUTE : null;
}
