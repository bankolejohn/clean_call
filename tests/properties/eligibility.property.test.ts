import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  isEligibleRequest,
  filterEligibleRequests,
  type EligibilityRequest,
  type EligibilityCollector,
} from '@/lib/utils/eligibility';
import { isCollectorWasteTypeCompatible } from '@/lib/utils/waste-type-match';
import { REQUEST_STATUSES } from '@/lib/constants/request-status';
import { WASTE_TYPES } from '@/lib/constants/waste-types';
import { PROVIDER_STATUSES } from '@/lib/constants/provider-status';

const NUM_RUNS = 100;

const LGAS = ['Ikeja', 'Surulere', 'Yaba', 'Lekki'];
const lgaArb = fc.constantFrom(...LGAS);
const wasteFreeText = fc.constantFrom('General Waste', 'Plastic', 'Medical', 'Rubble', 'xyz', 'HOUSEHOLD', 'Paper');

export const requestArb: fc.Arbitrary<EligibilityRequest> = fc.record({
  id: fc.uuid(),
  collector_id: fc.oneof(fc.constant(null), fc.uuid()),
  status: fc.constantFrom(...REQUEST_STATUSES),
  lga: fc.oneof(lgaArb, fc.constant(null)),
  waste_type: fc.oneof(fc.constantFrom(...WASTE_TYPES), fc.constant(null)),
});

export const collectorArb: fc.Arbitrary<EligibilityCollector> = fc.record({
  status: fc.oneof(fc.constantFrom(...PROVIDER_STATUSES), fc.constant('Active' as const), fc.constant(null)),
  service_areas: fc.oneof(fc.constant(null), fc.array(lgaArb, { maxLength: 4 })),
  waste_types: fc.oneof(fc.constant(null), fc.array(wasteFreeText, { maxLength: 3 })),
});

// Feature: cleancall-phase-4-auth-self-service, Property 4: Eligibility is the exact conjunction of status, ownership, LGA, waste-type and non-decline
describe('Feature: cleancall-phase-4-auth-self-service, Property 4: Eligibility is the exact conjunction of status, ownership, LGA, waste-type and non-decline', () => {
  /**
   * **Validates: Requirements 13.1, 13.2, 13.4**
   */
  it('equals the conjunction of all conditions', () => {
    fc.assert(
      fc.property(requestArb, collectorArb, fc.boolean(), (request, collector, declined) => {
        const declinedIds = declined ? [request.id] : [];
        const expected =
          collector.status === 'Active' &&
          request.collector_id === null &&
          (request.status === 'PENDING' || request.status === 'UNDER_REVIEW') &&
          request.lga !== null &&
          (collector.service_areas ?? []).includes(request.lga) &&
          request.waste_type !== null &&
          isCollectorWasteTypeCompatible(collector.waste_types ?? [], request.waste_type) &&
          !declined;
        expect(isEligibleRequest(request, collector, declinedIds)).toBe(expected);
        expect(isEligibleRequest(request, collector, new Set(declinedIds))).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('filterEligibleRequests keeps exactly the eligible rows in order', () => {
    fc.assert(
      fc.property(fc.array(requestArb, { maxLength: 10 }), collectorArb, (rows, collector) => {
        const declined = new Set(rows.filter((_, i) => i % 3 === 0).map((r) => r.id));
        const out = filterEligibleRequests(rows, collector, declined);
        expect(out).toEqual(rows.filter((r) => isEligibleRequest(r, collector, declined)));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('never throws and is false for empty service areas or waste types', () => {
    fc.assert(
      fc.property(requestArb, (request) => {
        const base = { status: 'Active' };
        expect(isEligibleRequest(request, { ...base, service_areas: [], waste_types: ['Plastic'] }, [])).toBe(false);
        expect(isEligibleRequest(request, { ...base, service_areas: LGAS, waste_types: [] }, [])).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
