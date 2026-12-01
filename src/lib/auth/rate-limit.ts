/**
 * Generalized rate limiter over the existing `login_attempts` table
 * (key column: `email`, no schema change). Thresholds match the admin login:
 * 5 failures, then a 15-minute lockout.
 *
 * Keys are namespaced so flows never collide. The admin login keeps its
 * historical un-prefixed key (the bare email) so existing rows keep working.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;

export interface RateLimitResult {
  allowed: boolean;
  remainingAttempts: number;
  lockedUntil?: Date;
}

// ---------------------------------------------------------------------------
// Key builders (pure)
// ---------------------------------------------------------------------------

/** Admin login: legacy un-prefixed key (the email itself). */
export function adminLoginKey(email: string): string {
  return email;
}

/** Customer / Waste_Manager self-service login, per email. */
export function selfServiceLoginKey(email: string): string {
  return `login:${email.trim().toLowerCase()}`;
}

/** Claim attempts per Auth_User. */
export function claimUserKey(authUserId: string): string {
  return `claim:user:${authUserId}`;
}

/** Claim attempts per client address. */
export function claimAddressKey(address: string): string {
  return `claim:ip:${address.trim().toLowerCase()}`;
}

/**
 * Best-effort client address from request headers (first X-Forwarded-For hop,
 * else X-Real-IP, else "unknown").
 */
export function getClientAddress(headers: {
  get(name: string): string | null;
}): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = headers.get("x-real-ip")?.trim();
  return real || "unknown";
}

// ---------------------------------------------------------------------------
// Key-based operations
// ---------------------------------------------------------------------------

export async function checkRateLimitByKey(
  key: string,
  supabaseClient: SupabaseClient
): Promise<RateLimitResult> {
  const { data, error } = await supabaseClient
    .from("login_attempts")
    .select("attempt_count, locked_until")
    .eq("email", key)
    .single();

  if (error || !data) {
    return { allowed: true, remainingAttempts: MAX_ATTEMPTS };
  }

  if (data.locked_until) {
    const lockedUntil = new Date(data.locked_until);
    if (lockedUntil > new Date()) {
      return { allowed: false, remainingAttempts: 0, lockedUntil };
    }
  }

  const remainingAttempts = MAX_ATTEMPTS - data.attempt_count;
  if (remainingAttempts <= 0) {
    return { allowed: false, remainingAttempts: 0 };
  }
  return { allowed: true, remainingAttempts };
}

export async function incrementFailedAttemptsByKey(
  key: string,
  supabaseClient: SupabaseClient
): Promise<void> {
  const { data } = await supabaseClient
    .from("login_attempts")
    .select("attempt_count")
    .eq("email", key)
    .single();

  const newCount = (data?.attempt_count ?? 0) + 1;
  const lockedUntil =
    newCount >= MAX_ATTEMPTS
      ? new Date(Date.now() + LOCKOUT_DURATION_MINUTES * 60 * 1000).toISOString()
      : null;

  await supabaseClient.from("login_attempts").upsert(
    {
      email: key,
      attempt_count: newCount,
      locked_until: lockedUntil,
      last_attempt_at: new Date().toISOString(),
    },
    { onConflict: "email" }
  );
}

export async function resetAttemptsByKey(
  key: string,
  supabaseClient: SupabaseClient
): Promise<void> {
  await supabaseClient.from("login_attempts").upsert(
    {
      email: key,
      attempt_count: 0,
      locked_until: null,
      last_attempt_at: new Date().toISOString(),
    },
    { onConflict: "email" }
  );
}

// ---------------------------------------------------------------------------
// Claim attempts: limited per Auth_User AND per client address
// ---------------------------------------------------------------------------

export interface ClaimRateLimitSubject {
  authUserId: string;
  clientAddress: string;
}

/** Generic message for any claim lockout (reveals nothing about the cause). */
export const CLAIM_RATE_LIMIT_MESSAGE =
  "Too many attempts. Please try again later.";

/** Allowed only if both the Auth_User and the address are under the limit. */
export async function checkClaimRateLimit(
  subject: ClaimRateLimitSubject,
  supabaseClient: SupabaseClient
): Promise<RateLimitResult> {
  const [byUser, byAddress] = await Promise.all([
    checkRateLimitByKey(claimUserKey(subject.authUserId), supabaseClient),
    checkRateLimitByKey(claimAddressKey(subject.clientAddress), supabaseClient),
  ]);
  if (!byUser.allowed) return byUser;
  if (!byAddress.allowed) return byAddress;
  return {
    allowed: true,
    remainingAttempts: Math.min(byUser.remainingAttempts, byAddress.remainingAttempts),
  };
}

/** Records a failed claim against both the Auth_User and the address. */
export async function recordFailedClaimAttempt(
  subject: ClaimRateLimitSubject,
  supabaseClient: SupabaseClient
): Promise<void> {
  await Promise.all([
    incrementFailedAttemptsByKey(claimUserKey(subject.authUserId), supabaseClient),
    incrementFailedAttemptsByKey(claimAddressKey(subject.clientAddress), supabaseClient),
  ]);
}

/** Clears the Auth_User counter after a successful claim (address counter is kept). */
export async function resetClaimAttempts(
  authUserId: string,
  supabaseClient: SupabaseClient
): Promise<void> {
  await resetAttemptsByKey(claimUserKey(authUserId), supabaseClient);
}
