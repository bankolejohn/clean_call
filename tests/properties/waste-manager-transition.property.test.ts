import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { isAllowedWasteManagerTransition } from '@/lib/utils/waste-manager-transition';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';
import { ROLES, type Role } from '@/lib/constants/auth';

/**
 * Property-Based Tests for the Waste Manager transition guard.
 * Feature: cleancall-phase-4-auth-self-service
 */

const NUM_RUNS = 100;

const statusArb = fc.constantFrom<RequestStatus>(...REQUEST_STATUSES);
const roleArb = fc.constantFrom<Role>(...ROLES);

const isPermittedPair = (from: RequestStatus, to: RequestStatus) =>
  (from === 'ACCEPTED' && to === 'EN_ROUTE') || (from === 'EN_ROUTE' && to === 'COMPLETED');

// Feature: cleancall-phase-4-auth-self-service, Property 1: Waste-Manager transition guard is exactly ACCEPTED→EN_ROUTE and EN_ROUTE→COMPLETED
describe('Feature: cleancall-phase-4-auth-self-service, Property 1: Waste-Manager transition guard is exactly ACCEPTED→EN_ROUTE and EN_ROUTE→COMPLETED', () => {
  /**
   * **Validates: Requirements 17.3, 17.4, 14.11**
   */
  it('permits iff role is WASTE_MANAGER and the pair is ACCEPTED→EN_ROUTE or EN_ROUTE→COMPLETED', () => {
    fc.assert(
      fc.property(roleArb, statusArb, statusArb, (role, from, to) => {
        const expected = role === 'WASTE_MANAGER' && isPermittedPair(from, to);
        expect(isAllowedWasteManagerTransition(role, from, to)).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('rejects a missing role for every pair', () => {
    fc.assert(
      fc.property(fc.constantFrom(null, undefined), statusArb, statusArb, (role, from, to) => {
        expect(isAllowedWasteManagerTransition(role, from, to)).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('permits exactly two pairs across the full status matrix for WASTE_MANAGER', () => {
    const allowed = REQUEST_STATUSES.flatMap((f) =>
      REQUEST_STATUSES.filter((t) => isAllowedWasteManagerTransition('WASTE_MANAGER', f, t)).map(
        (t) => `${f}->${t}`,
      ),
    );
    expect(allowed.sort()).toEqual(['ACCEPTED->EN_ROUTE', 'EN_ROUTE->COMPLETED']);
  });
});
