import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { selectWasteManagerJobs } from '@/lib/utils/request-views';

const NUM_RUNS = 100;
const ids = ['w1', 'w2', 'w3'] as const;
const rowArb = fc.record({
  id: fc.uuid(),
  collector_id: fc.option(fc.constantFrom(...ids), { nil: null }),
});

// Feature: cleancall-phase-4-auth-self-service, Property 7: Ownership scoping is sound and complete for Waste Manager job visibility
describe('Feature: cleancall-phase-4-auth-self-service, Property 7: Ownership scoping is sound and complete for Waste Manager job visibility', () => {
  /**
   * **Validates: Requirements 16.1, 16.3**
   */
  it('returns exactly the rows assigned to the collector; never other or unassigned', () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 30 }), fc.constantFrom(...ids), (rows, wid) => {
        const out = selectWasteManagerJobs(rows, wid);
        expect(out).toEqual(rows.filter((r) => r.collector_id === wid));
        expect(out.every((r) => r.collector_id === wid)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
