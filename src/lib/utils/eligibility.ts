import type { RequestStatus } from '@/lib/constants/request-status';
import type { WasteType } from '@/lib/constants/waste-types';
import { isCollectorWasteTypeCompatible } from '@/lib/utils/waste-type-match';

export interface EligibilityRequest {
  id: string;
  collector_id: string | null;
  status: RequestStatus;
  lga: string | null;
  waste_type: WasteType | null;
}

export interface EligibilityCollector {
  /** Provider status; only 'Active' collectors can have Eligible_Requests. */
  status: string | null;
  service_areas: string[] | null;
  waste_types: string[] | null;
}

export type DeclinedIds = ReadonlySet<string> | readonly string[];

function isDeclined(declined: DeclinedIds, requestId: string): boolean {
  return Array.isArray(declined)
    ? (declined as readonly string[]).includes(requestId)
    : (declined as ReadonlySet<string>).has(requestId);
}

/** Everything in the Eligible_Request test except the collector's own prior declines. */
function matchesIgnoringDeclines(request: EligibilityRequest, collector: EligibilityCollector): boolean {
  if (collector.status !== 'Active') return false;
  if (request.collector_id !== null) return false;
  if (request.status !== 'PENDING' && request.status !== 'UNDER_REVIEW') return false;
  if (request.lga === null || !(collector.service_areas ?? []).includes(request.lga)) return false;
  if (request.waste_type === null) return false;
  return isCollectorWasteTypeCompatible(collector.waste_types ?? [], request.waste_type);
}

/** Requirements 13.1, 13.2, 13.3, 13.4, 13.5. */
export function isEligibleRequest(
  request: EligibilityRequest,
  collector: EligibilityCollector,
  declinedRequestIds: DeclinedIds,
): boolean {
  return matchesIgnoringDeclines(request, collector) && !isDeclined(declinedRequestIds, request.id);
}

/**
 * Requirements 15.6, 15.8: decline is allowed iff the request would be eligible ignoring
 * this collector's own prior declines, and it is not ASSIGNED.
 */
export function canDeclineRequest(request: EligibilityRequest, collector: EligibilityCollector): boolean {
  return request.status !== 'ASSIGNED' && matchesIgnoringDeclines(request, collector);
}

/** In-process phase of the two-phase eligibility query (Requirement 29.1, 29.2). */
export function filterEligibleRequests<T extends EligibilityRequest>(
  rows: readonly T[],
  collector: EligibilityCollector,
  declinedRequestIds: DeclinedIds,
): T[] {
  return rows.filter((row) => isEligibleRequest(row, collector, declinedRequestIds));
}
