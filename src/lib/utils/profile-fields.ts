/**
 * Profile update whitelist (Phase 4, Requirement 20).
 * Pure logic: no I/O.
 */

export const CUSTOMER_PROFILE_FIELDS = ['full_name', 'phone', 'address', 'lga'] as const;

export const COLLECTOR_PROFILE_FIELDS = [
  'business_name',
  'contact_person',
  'phone',
  'business_address',
  'service_areas',
  'waste_types',
  'staff_count',
  'vehicle_count',
  'years_in_operation',
  'cac_number',
] as const;

/** Collector fields whose change on a Verified/Active collector is flagged for Admin review. */
export const REVIEW_FLAGGED_FIELDS = [
  'service_areas',
  'waste_types',
  'business_name',
  'cac_number',
] as const;

const REVIEW_FLAGGED_STATUSES: readonly string[] = ['Verified', 'Active'];

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Returns a new plain object holding only the own properties of `input`
 * whose keys appear in `allowed`. Inherited keys, `__proto__`, and every
 * other key (status, auth_user_id, created_at, approval fields, role, unknown)
 * are dropped.
 */
export function whitelistProfileUpdate<T extends Record<string, unknown>>(
  input: T,
  allowed: readonly string[]
): Partial<T> {
  const out: Record<string, unknown> = {};
  if (input === null || typeof input !== 'object') return out as Partial<T>;
  for (const key of allowed) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (hasOwn(input, key)) out[key] = (input as Record<string, unknown>)[key];
  }
  return out as Partial<T>;
}

/**
 * True when the collector's current status is Verified or Active and any
 * changed key is one of service_areas, waste_types, business_name, cac_number.
 */
export function requiresAdminReviewFlag(
  currentStatus: string,
  changedKeys: readonly string[]
): boolean {
  if (!REVIEW_FLAGGED_STATUSES.includes(currentStatus)) return false;
  return changedKeys.some((k) => (REVIEW_FLAGGED_FIELDS as readonly string[]).includes(k));
}
