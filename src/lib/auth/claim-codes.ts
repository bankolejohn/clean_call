/**
 * Claim_Code generation, hashing, and verification (Requirements 2.9, 2.10, 2.11, 2.17, 22.4).
 *
 * Only the sha256 hex digest of a Claim_Code is ever stored. The plaintext is
 * returned once at issue time and must never be logged or persisted.
 * Verification is pure and returns one generic outcome for every failure mode.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CLAIM_CODE_TTL_HOURS } from '@/lib/constants/auth';

/**
 * 30 unambiguous, URL-safe, uppercase characters (no 0/O, 1/I/L, or U).
 */
export const CLAIM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export const CLAIM_CODE_LENGTH = 12;

const MS_PER_HOUR = 60 * 60 * 1000;

/** Shape of the stored claim_codes fields needed for verification. */
export interface ClaimCodeRecord {
  code_hash: string;
  used_at: Date | string | null;
  expires_at: Date | string;
}

export type ClaimCodeVerification = { ok: true } | { ok: false };

/** Generates a random plaintext Claim_Code using a CSPRNG. */
export function generateClaimCode(): string {
  // Rejection sampling over a 30-char alphabet keeps the distribution uniform.
  const size = CLAIM_CODE_ALPHABET.length;
  const limit = 256 - (256 % size);
  let out = '';
  while (out.length < CLAIM_CODE_LENGTH) {
    const bytes = randomBytes(CLAIM_CODE_LENGTH * 2);
    for (const b of bytes) {
      if (b < limit && out.length < CLAIM_CODE_LENGTH) {
        out += CLAIM_CODE_ALPHABET[b % size];
      }
    }
  }
  return out;
}

/** Returns the sha256 hex digest of a Claim_Code. */
export function hashClaimCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

/** Returns `now` plus the Claim_Code TTL (72 hours). */
export function computeExpiry(now: Date): Date {
  return new Date(now.getTime() + CLAIM_CODE_TTL_HOURS * MS_PER_HOUR);
}

function digestsEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  // Both sides must be full sha256 digests; compare in constant time regardless.
  const valid = a.length === 32 && b.length === 32;
  const x = valid ? a : Buffer.alloc(32);
  const y = valid ? b : Buffer.alloc(32, 1);
  return timingSafeEqual(x, y) && valid;
}

/**
 * Pure verification. Succeeds only if the hash matches, `used_at` is null, and
 * `expires_at` is strictly after `now`. All checks are evaluated so the work
 * done does not depend on which one fails, and every failure is the same result.
 */
export function verifyClaimCode(
  record: ClaimCodeRecord,
  submitted: string,
  now: Date,
): ClaimCodeVerification {
  const hashMatches =
    typeof submitted === 'string' && digestsEqual(hashClaimCode(submitted), record.code_hash);
  const unused = record.used_at === null || record.used_at === undefined;
  const expiresMs = new Date(record.expires_at).getTime();
  const notExpired = Number.isFinite(expiresMs) && expiresMs > now.getTime();

  return hashMatches && unused && notExpired ? { ok: true } : { ok: false };
}
