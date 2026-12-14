import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { wasteManagerJobBucket } from '@/lib/utils/request-views';
import { type RequestStatus } from '@/lib/constants/request-status';

const NUM_RUNS = 100;
const REACHABLE = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'COMPLETED', 'CANCELLED'] as const satisfies readonly RequestStatus[];
const reachableArb = fc.constantFrom<RequestStatus>(...REACHABLE);
const EXPECTED: Record<(typeof REACHABLE)[number], string> = {
  ASSIGNED: 'Accepted',
  ACCEPTED: 'Accepted',
  EN_ROUTE: 'Active',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

// Feature: cleancall-phase-4-auth-self-service, Property 9: Waste Manager job-view bucketing is exact and exhaustive
describe('Feature: cleancall-phase-4-auth-self-service, Property 9: Waste Manager job-view bucketing is exact and exhaustive', () => {
  /**
   * **Validates: Requirements 16.2**
   */
  it('maps every reachable status to exactly the specified bucket', () => {
    fc.assert(
      fc.property(reachableArb, (s) => {
        expect(wasteManagerJobBucket(s)).toBe(EXPECTED[s as (typeof REACHABLE)[number]]);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
