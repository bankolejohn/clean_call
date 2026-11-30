import type { RequestStatus } from '@/lib/constants/request-status';

/**
 * Pure ownership scoping and view bucketing for the Customer and Waste Manager
 * portals (Requirements 9.1, 9.2, 9.4, 9.5, 16.1, 16.2, 16.3). These mirror the
 * server queries so the SQL filters and these functions stay in agreement.
 */

export type CustomerViewBucket = 'Pending' | 'Active' | 'Completed' | 'Cancelled' | 'All-only';
export type WasteManagerJobBucket = 'Accepted' | 'Active' | 'Completed' | 'Cancelled';

/**
 * Rows whose `customer_id` equals `customerId`. NULL (guest) and other ids are
 * excluded; an empty/missing `customerId` matches nothing.
 */
export function selectCustomerRequests<T extends { customer_id: string | null }>(
  rows: readonly T[],
  customerId: string | null | undefined,
): T[] {
  if (!customerId) return [];
  return rows.filter((r) => r.customer_id === customerId);
}

/**
 * Rows whose `collector_id` equals `collectorId`. Unassigned (NULL) rows and
 * other collectors' rows are excluded; an empty/missing id matches nothing.
 */
export function selectWasteManagerJobs<T extends { collector_id: string | null }>(
  rows: readonly T[],
  collectorId: string | null | undefined,
): T[] {
  if (!collectorId) return [];
  return rows.filter((r) => r.collector_id === collectorId);
}

/**
 * Customer My Requests bucket. DISPUTED is 'All-only': it appears in the All
 * view (with a neutral label) and in no filtered view.
 */
export function customerViewBucket(status: RequestStatus): CustomerViewBucket {
  switch (status) {
    case 'PENDING':
    case 'UNDER_REVIEW':
      return 'Pending';
    case 'ASSIGNED':
    case 'ACCEPTED':
    case 'EN_ROUTE':
      return 'Active';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    case 'DISPUTED':
      return 'All-only';
  }
}

/**
 * Waste Manager My Jobs bucket. ASSIGNED (awaiting acceptance) and ACCEPTED are
 * Accepted. Statuses not reachable for an assigned job (PENDING, UNDER_REVIEW,
 * DISPUTED) return null and appear in no view.
 */
export function wasteManagerJobBucket(status: RequestStatus): WasteManagerJobBucket | null {
  switch (status) {
    case 'ASSIGNED':
    case 'ACCEPTED':
      return 'Accepted';
    case 'EN_ROUTE':
      return 'Active';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return null;
  }
}

/** True iff a request with `status` is listed in the Customer `view` ('All' lists everything). */
export function inCustomerView(status: RequestStatus, view: 'All' | Exclude<CustomerViewBucket, 'All-only'>): boolean {
  if (view === 'All') return true;
  return customerViewBucket(status) === view;
}
