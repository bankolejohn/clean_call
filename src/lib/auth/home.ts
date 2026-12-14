/**
 * Home route per role. Shared by the login action and the /login page (an
 * already-signed-in user is sent to their own dashboard, which prevents
 * redirect loops). Pure data: safe for server and edge.
 */
import type { Role } from '@/lib/constants/auth';

export const ROLE_HOME: Readonly<Record<Role, string>> = {
  ADMIN: '/admin/dashboard',
  CUSTOMER: '/customer/dashboard',
  WASTE_MANAGER: '/waste-manager/dashboard',
};

/** Landing for a verified user with no role / account link (complete registration or claim). */
export const ROLELESS_HOME = '/claim';

export function getHomeForRole(role: Role | null | undefined): string {
  return role ? ROLE_HOME[role] : ROLELESS_HOME;
}
