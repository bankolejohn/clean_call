import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { canAssignedAccept } from '@/lib/utils/accept-predicates';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';

const NUM_RUNS = 100;

const statusArb = fc.constantFrom<RequestStatus>(...REQUEST_STATUSES);

// Feature: cleancall-phase-4-auth-self-service, Property 3: Assigned-acceptance guard is exact
describe('Feature: cleancall-phase-4-auth-self-service, Property 3: Assigned-acceptance guard is exact', () => {
  /**
   * **Validates: Requirements 14.6, 14.7**
   */
  it('is true iff collector_id equals the caller and status is ASSIGNED', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.uuid(),
        fc.constantFrom('same', 'different', 'null'),
        statusArb,
        (callerId, otherId, kind, status) => {
          const collector_id = kind === 'same' ? callerId : kind === 'null' ? null : otherId;
          const expected = collector_id === callerId && status === 'ASSIGNED';
          expect(canAssignedAccept({ collector_id, status }, callerId)).toBe(expected);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
