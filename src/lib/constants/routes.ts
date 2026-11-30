/**
 * Phase 4 route constants shared by middleware (Edge) and server guards.
 * Pure data only: safe to import from the Edge runtime.
 */

export const ADMIN_LOGIN_ROUTE = '/admin/login';
export const ADMIN_HOME_ROUTE = '/admin/dashboard';
/** Shared login page for Customers and Waste Managers (built in a later task). */
export const LOGIN_ROUTE = '/login';
export const CUSTOMER_LOGIN_ROUTE = '/customer/login';
export const WASTE_MANAGER_LOGIN_ROUTE = '/waste-manager/login';
export const CUSTOMER_HOME_ROUTE = '/customer';
export const WASTE_MANAGER_HOME_ROUTE = '/waste-manager';
/** Landing for a verified user with no role / account link (Requirement 27.5). */
export const NO_ROLE_ROUTE = '/account/no-role';

/** Public (unauthenticated-reachable) pages that live inside a protected prefix. */
export const PUBLIC_AUTH_PAGES: readonly string[] = [
  ADMIN_LOGIN_ROUTE,
  CUSTOMER_LOGIN_ROUTE,
  WASTE_MANAGER_LOGIN_ROUTE,
];
