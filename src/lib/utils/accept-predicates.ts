import type { RequestStatus } from '@/lib/constants/request-status';

/**
 * Pure acceptance predicates. They mirror the WHERE clauses of the guarded
 * UPDATE statements used by the accept action (Requirements 14.1, 14.2, 14.6, 14.7, 14.11).
 * They are intentionally NOT part of ALLOWED_TRANSITIONS.
 */
export interface AcceptCandidate {
  collector_id: string | null;
  status: RequestStatus;
}

/** Open-pool accept: `collector_id IS NULL AND status IN ('PENDING','UNDER_REVIEW')`. */
export function canOpenPoolAccept(request: AcceptCandidate): boolean {
  return (
    request.collector_id === null &&
    (request.status === 'PENDING' || request.status === 'UNDER_REVIEW')
  );
}

/** Assigned accept: `collector_id = $collectorId AND status = 'ASSIGNED'`. */
export function canAssignedAccept(request: AcceptCandidate, collectorId: string): boolean {
  return request.collector_id !== null && request.collector_id === collectorId && request.status === 'ASSIGNED';
}
