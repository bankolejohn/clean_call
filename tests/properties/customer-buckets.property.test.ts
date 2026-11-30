import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { customerViewBucket, inCustomerView } from '@/lib/utils/request-views';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';

const NUM_RUNS = 100;
const statusArb = fc.constantFrom<RequestStatus>(...REQUEST_STATUSES);
const EXPECTED: Record<RequestStatus, string> = {
  PENDING: 'Pending',
  UNDER_REVIEW: 'Pending',
  ASSIGNED: 'Active',
  ACCEPTED: 'Active',
  EN_ROUTE: 'Active',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  DISPUTED: 'All-only',
};
const FILTERED = ['Pending', 'Active', 'Completed', 'Cancelled'] as const;

// Feature: cleancall-phase-4-auth-self-service, Property 8: Customer status-view bucketing is exact and exhaustive
describe('Feature: cleancall-phase-4-auth-self-service, Property 8: Customer status-view bucketing is exact and exhaustive', () => {
  /**
   * **Validates: Requirements 9.2, 9.5**
   */
  it('maps every status to the specified bucket', () => {
    fc.assert(
      fc.property(statusArb, (s) => {
        expect(customerViewBucket(s)).toBe(EXPECTED[s]);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('places every status in All and in exactly one filtered view, except DISPUTED (All only)', () => {
    fc.assert(
      fc.property(statusArb, (s) => {
        expect(inCustomerView(s, 'All')).toBe(true);
        const hits = FILTERED.filter((v) => inCustomerView(s, v));
        expect(hits.length).toBe(s === 'DISPUTED' ? 0 : 1);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
