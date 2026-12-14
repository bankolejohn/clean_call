// Pure role derivation (Requirements 1.4, 1.5, 1.6, 1.7, 5.5). No I/O.
//
// The only inputs are the verified `app_metadata.role` claim and the
// `account_links` row for the session user. There is deliberately no parameter
// for user_metadata, request bodies, headers, or cookies.

import type { Role } from '@/lib/constants/auth';

/** The subset of an account_links row that role derivation depends on. */
export interface RoleLink {
  role: 'CUSTOMER' | 'WASTE_MANAGER';
}

/**
 * Derive the application role.
 *
 * - `claim === 'admin'` (exact, case-sensitive string) -> 'ADMIN', regardless of any link.
 * - otherwise the link's role when it is CUSTOMER or WASTE_MANAGER.
 * - otherwise null (no determinable role).
 *
 * ADMIN is never derived from an account_links row.
 */
export function deriveRole(claim: unknown, link: RoleLink | null | undefined): Role | null {
  if (claim === 'admin') return 'ADMIN';
  if (link && (link.role === 'CUSTOMER' || link.role === 'WASTE_MANAGER')) {
    return link.role;
  }
  return null;
}
