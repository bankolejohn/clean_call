/**
 * Feature: cleancall-phase-4-auth-self-service, Property 10: Claim_Code verification
 * accepts only unexpired, unused, hash-matching codes
 *
 * For any stored Claim_Code record and any submitted code string, verification
 * succeeds iff sha256(submitted) = code_hash, used_at IS NULL, and expires_at is
 * strictly after now; every other combination yields the same rejection.
 *
 * **Validates: Requirements 2.10, 2.11**
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  computeExpiry,
  generateClaimCode,
  hashClaimCode,
  verifyClaimCode,
} from '@/lib/auth/claim-codes';

const TTL_MS = 72 * 60 * 60 * 1000;
const NUM_RUNS = 100;

const nowArb = fc.date({ min: new Date('2020-01-01'), max: new Date('2040-01-01'), noInvalidDate: true });
const codeArb = fc.string({ minLength: 1, maxLength: 40 });
// Offset of expires_at relative to now, including the exact boundary and +/- 1 ms.
const offsetArb = fc.oneof(
  fc.constantFrom(-1, 0, 1, -TTL_MS, TTL_MS, TTL_MS - 1, TTL_MS + 1),
  fc.integer({ min: -2 * TTL_MS, max: 2 * TTL_MS }),
);

describe('Property 10: Claim_Code verification', () => {
  it('succeeds iff hash matches, unused, and expires_at strictly after now', () => {
    fc.assert(
      fc.property(
        nowArb,
        codeArb,
        codeArb,
        fc.boolean(),
        fc.boolean(),
        offsetArb,
        (now, stored, submittedRaw, sameCode, used, offset) => {
          const submitted = sameCode ? stored : submittedRaw;
          const record = {
            code_hash: hashClaimCode(stored),
            used_at: used ? new Date(now.getTime() - 1000) : null,
            expires_at: new Date(now.getTime() + offset),
          };
          const expected = hashClaimCode(submitted) === record.code_hash && !used && offset > 0;
          expect(verifyClaimCode(record, submitted, now).ok).toBe(expected);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('every failure combination returns an identical result', () => {
    fc.assert(
      fc.property(nowArb, codeArb, codeArb, (now, stored, other) => {
        fc.pre(stored !== other);
        const good = {
          code_hash: hashClaimCode(stored),
          used_at: null,
          expires_at: new Date(now.getTime() + 1000),
        };
        const wrong = verifyClaimCode(good, other, now);
        const used = verifyClaimCode({ ...good, used_at: now }, stored, now);
        const expired = verifyClaimCode({ ...good, expires_at: now }, stored, now);
        const all = verifyClaimCode(
          { ...good, used_at: now, expires_at: new Date(now.getTime() - 1) },
          other,
          now,
        );
        expect(wrong).toEqual({ ok: false });
        expect(used).toEqual(wrong);
        expect(expired).toEqual(wrong);
        expect(all).toEqual(wrong);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('a freshly issued code verifies until exactly 72h, then not (ISO string dates too)', () => {
    fc.assert(
      fc.property(nowArb, (issuedAt) => {
        const code = generateClaimCode();
        const expiry = computeExpiry(issuedAt);
        expect(expiry.getTime() - issuedAt.getTime()).toBe(TTL_MS);
        const record = { code_hash: hashClaimCode(code), used_at: null, expires_at: expiry.toISOString() };
        const at = (ms: number) => new Date(issuedAt.getTime() + ms);
        expect(verifyClaimCode(record, code, at(TTL_MS - 1)).ok).toBe(true);
        expect(verifyClaimCode(record, code, at(TTL_MS)).ok).toBe(false);
        expect(verifyClaimCode(record, code, at(TTL_MS + 1)).ok).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('rejects a malformed stored hash without throwing', () => {
    const now = new Date();
    const record = { code_hash: 'not-hex', used_at: null, expires_at: new Date(now.getTime() + 1000) };
    expect(verifyClaimCode(record, 'ABC', now)).toEqual({ ok: false });
  });
});
