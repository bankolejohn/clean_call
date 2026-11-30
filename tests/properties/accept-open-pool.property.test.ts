import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { canOpenPoolAccept } from '@/lib/utils/accept-predicates';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';

const NUM_RUNS = 100;

const statusArb = fc.constantFrom<RequestStatus>(...REQUEST_STATUSES);
const collectorIdArb = fc.oneof(fc.constant(null), fc.uuid());

// Feature: cleancall-phase-4-auth-self-service, Property 2: Open-pool acceptance guard is exact
describe('Feature: cleancall-phase-4-auth-self-service, Property 2: Open-pool acceptance guard is exact', () => {
  /**
   * **Validates: Requirements 14.1, 14.2**
   */
  it('is true iff collector_id is null and status is PENDING or UNDER_REVIEW', () => {
    fc.assert(
      fc.property(collectorIdArb, statusArb, (collector_id, status) => {
        const expected = collector_id === null && (status === 'PENDING' || status === 'UNDER_REVIEW');
        expect(canOpenPoolAccept({ collector_id, status })).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
