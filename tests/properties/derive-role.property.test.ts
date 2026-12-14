import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { deriveRole, type RoleLink } from '@/lib/auth/derive-role';

/**
 * Property-Based Tests for role derivation.
 * Feature: cleancall-phase-4-auth-self-service
 */

const NUM_RUNS = 100;

// Claims: missing, wrong-case variants, non-strings, arbitrary strings.
const nonAdminClaimArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constantFrom('Admin', 'ADMIN', 'admin ', ' admin', 'administrator', ''),
  fc.string().filter((s) => s !== 'admin'),
  fc.integer(),
  fc.boolean(),
  fc.array(fc.string()),
  fc.constant(['admin']),
  fc.constant({ role: 'admin' }),
);
const claimArb = fc.oneof(fc.constant('admin'), nonAdminClaimArb);

const linkArb: fc.Arbitrary<RoleLink | null> = fc.oneof(
  fc.constant(null),
  fc.constant({ role: 'CUSTOMER' as const }),
  fc.constant({ role: 'WASTE_MANAGER' as const }),
);

// Feature: cleancall-phase-4-auth-self-service, Property 11: Role derivation is a pure function of the claim and the link row
describe('Feature: cleancall-phase-4-auth-self-service, Property 11: Role derivation is a pure function of the claim and the link row', () => {
  /** **Validates: Requirements 1.4, 1.5, 1.6, 5.5** */
  it('returns ADMIN iff the claim is exactly "admin", else the link role, else null', () => {
    fc.assert(
      fc.property(claimArb, linkArb, (claim, link) => {
        const result = deriveRole(claim, link);
        if (claim === 'admin') {
          expect(result).toBe('ADMIN');
        } else if (link) {
          expect(result).toBe(link.role);
        } else {
          expect(result).toBeNull();
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('never yields ADMIN from a link row alone', () => {
    fc.assert(
      fc.property(nonAdminClaimArb, linkArb, (claim, link) => {
        expect(deriveRole(claim, link)).not.toBe('ADMIN');
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('ignores extra fields on the link (e.g. smuggled user_metadata / role values)', () => {
    fc.assert(
      fc.property(nonAdminClaimArb, fc.anything(), (claim, junk) => {
        const link = { role: 'CUSTOMER', user_metadata: { role: 'admin' }, junk } as RoleLink;
        expect(deriveRole(claim, link)).toBe('CUSTOMER');
        expect(deriveRole(claim, null)).toBeNull();
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
