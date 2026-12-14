import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { canDeclineRequest, isEligibleRequest, type EligibilityRequest, type EligibilityCollector } from '@/lib/utils/eligibility';
import { REQUEST_STATUSES } from '@/lib/constants/request-status';
import { WASTE_TYPES } from '@/lib/constants/waste-types';
import { PROVIDER_STATUSES } from '@/lib/constants/provider-status';

const NUM_RUNS = 100;

const lgaArb = fc.constantFrom('Ikeja', 'Surulere', 'Yaba', 'Lekki');
const requestArb: fc.Arbitrary<EligibilityRequest> = fc.record({
  id: fc.uuid(),
  collector_id: fc.oneof(fc.constant(null), fc.uuid()),
  status: fc.constantFrom(...REQUEST_STATUSES),
  lga: fc.oneof(lgaArb, fc.constant(null)),
  waste_type: fc.oneof(fc.constantFrom(...WASTE_TYPES), fc.constant(null)),
});
const collectorArb: fc.Arbitrary<EligibilityCollector> = fc.record({
  status: fc.constantFrom(...PROVIDER_STATUSES),
  service_areas: fc.oneof(fc.constant(null), fc.array(lgaArb, { maxLength: 4 })),
  waste_types: fc.oneof(
    fc.constant(null),
    fc.array(fc.constantFrom('General Waste', 'Plastic', 'Medical', 'Rubble', 'xyz'), { maxLength: 3 }),
  ),
});

// Feature: cleancall-phase-4-auth-self-service, Property 5: Decline eligibility guard matches acceptance eligibility, minus the decline exclusion
describe('Feature: cleancall-phase-4-auth-self-service, Property 5: Decline eligibility guard matches acceptance eligibility, minus the decline exclusion', () => {
  /**
   * **Validates: Requirements 15.6, 15.8**
   */
  it('permits decline iff eligible with no prior declines and status is not ASSIGNED', () => {
    fc.assert(
      fc.property(requestArb, collectorArb, (request, collector) => {
        const expected = isEligibleRequest(request, collector, []) && request.status !== 'ASSIGNED';
        expect(canDeclineRequest(request, collector)).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('always rejects ASSIGNED requests', () => {
    fc.assert(
      fc.property(requestArb, collectorArb, (request, collector) => {
        expect(canDeclineRequest({ ...request, status: 'ASSIGNED' }, collector)).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
