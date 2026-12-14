import type { RequestStatus } from '@/lib/constants/request-status';
import type { Role } from '@/lib/constants/auth';
import { isAllowedTransition } from '@/lib/utils/request-status';

/**
 * The only status transitions a Waste_Manager may perform themselves
 * (Requirement 17.3, 17.4). Acceptance (→ ACCEPTED) is a separate guarded
 * operation and ASSIGNED is reachable only through assignment (Requirement 14.11).
 */
const WASTE_MANAGER_TRANSITIONS: ReadonlyArray<readonly [RequestStatus, RequestStatus]> = [
  ['ACCEPTED', 'EN_ROUTE'],
  ['EN_ROUTE', 'COMPLETED'],
];

/**
 * True iff `role` is WASTE_MANAGER and (from → to) is ACCEPTED→EN_ROUTE or
 * EN_ROUTE→COMPLETED. Composes with the generic `isAllowedTransition`; it never
 * widens it.
 */
export function isAllowedWasteManagerTransition(
  role: Role | null | undefined,
  from: RequestStatus,
  to: RequestStatus,
): boolean {
  if (role !== 'WASTE_MANAGER') return false;
  if (!isAllowedTransition(from, to)) return false;
  return WASTE_MANAGER_TRANSITIONS.some(([f, t]) => f === from && t === to);
}
