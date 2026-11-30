import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { selectCustomerRequests } from '@/lib/utils/request-views';

const NUM_RUNS = 100;
const ids = ['c1', 'c2', 'c3'] as const;
const rowArb = fc.record({
  id: fc.uuid(),
  customer_id: fc.option(fc.constantFrom(...ids), { nil: null }),
});

// Feature: cleancall-phase-4-auth-self-service, Property 6: Ownership scoping is sound and complete for Customer visibility
describe('Feature: cleancall-phase-4-auth-self-service, Property 6: Ownership scoping is sound and complete for Customer visibility', () => {
  /**
   * **Validates: Requirements 9.1, 9.4**
   */
  it('returns exactly the rows owned by the customer; never NULL or other ids', () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 30 }), fc.constantFrom(...ids), (rows, cid) => {
        const out = selectCustomerRequests(rows, cid);
        expect(out).toEqual(rows.filter((r) => r.customer_id === cid));
        expect(out.every((r) => r.customer_id === cid)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
