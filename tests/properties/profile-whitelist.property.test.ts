import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  CUSTOMER_PROFILE_FIELDS,
  COLLECTOR_PROFILE_FIELDS,
  whitelistProfileUpdate,
  requiresAdminReviewFlag,
} from '@/lib/utils/profile-fields';

/**
 * Feature: cleancall-phase-4-auth-self-service
 * Property 13: Profile update whitelist is exact per role
 * **Validates: Requirements 20.1, 20.4, 20.5, 20.6, 20.7**
 */

const NUM_RUNS = 100;

const FORBIDDEN = [
  'status', 'auth_user_id', 'created_at', 'role', 'approved_at', 'approved_by',
  'verified_at', 'id', 'email', '__proto__', 'constructor', 'unknown_key',
];

const roles = [
  { name: 'CUSTOMER', allowed: CUSTOMER_PROFILE_FIELDS },
  { name: 'WASTE_MANAGER', allowed: COLLECTOR_PROFILE_FIELDS },
] as const;

const valueArb = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.array(fc.string(), { maxLength: 3 }));

/** Build an input that mixes allowed, forbidden and random keys, using own properties only. */
function inputArb(allowed: readonly string[]) {
  const keyArb = fc.oneof(
    fc.constantFrom(...allowed),
    fc.constantFrom(...FORBIDDEN),
    fc.string({ maxLength: 12 }),
    fc.constantFrom(...CUSTOMER_PROFILE_FIELDS, ...COLLECTOR_PROFILE_FIELDS)
  );
  return fc.array(fc.tuple(keyArb, valueArb), { maxLength: 15 }).map((pairs) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of pairs) Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    return o;
  });
}

describe('Property 13: Profile update whitelist is exact per role', () => {
  for (const { name, allowed } of roles) {
    it(`${name}: retains exactly the allowed keys present, drops all others`, () => {
      fc.assert(
        fc.property(inputArb(allowed), (input) => {
          const out = whitelistProfileUpdate(input, allowed);
          const expectedKeys = Object.keys(input).filter((k) => (allowed as readonly string[]).includes(k));
          expect(Object.keys(out).sort()).toEqual([...expectedKeys].sort());
          for (const k of expectedKeys) expect(out[k]).toEqual(input[k]);
          for (const k of FORBIDDEN) expect(Object.prototype.hasOwnProperty.call(out, k)).toBe(false);
          expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
        }),
        { numRuns: NUM_RUNS }
      );
    });
  }

  it('ignores inherited properties', () => {
    const input = Object.create({ phone: '123', status: 'Active' }) as Record<string, unknown>;
    input.lga = 'Ikeja';
    expect(whitelistProfileUpdate(input, CUSTOMER_PROFILE_FIELDS)).toEqual({ lga: 'Ikeja' });
  });

  it('review flag: true iff status Verified/Active and a flagged key changed', () => {
    const statusArb = fc.constantFrom('Pending', 'Verified', 'Active', 'Suspended', 'Rejected');
    const keysArb = fc.subarray([...COLLECTOR_PROFILE_FIELDS, 'status']);
    fc.assert(
      fc.property(statusArb, keysArb, (status, keys) => {
        const expected =
          (status === 'Verified' || status === 'Active') &&
          keys.some((k) => ['service_areas', 'waste_types', 'business_name', 'cac_number'].includes(k));
        expect(requiresAdminReviewFlag(status, keys)).toBe(expected);
      }),
      { numRuns: NUM_RUNS }
    );
  });
});
