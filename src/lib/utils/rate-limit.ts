/**
 * Admin login rate limiting. Behavior is unchanged (5 failures, 15-minute
 * lockout, keyed by the bare email in `login_attempts`); the implementation
 * lives in the shared module `@/lib/auth/rate-limit`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  adminLoginKey,
  checkRateLimitByKey,
  incrementFailedAttemptsByKey,
  resetAttemptsByKey,
} from "@/lib/auth/rate-limit";

export type { RateLimitResult } from "@/lib/auth/rate-limit";

export function checkRateLimit(email: string, supabaseClient: SupabaseClient) {
  return checkRateLimitByKey(adminLoginKey(email), supabaseClient);
}

export function incrementFailedAttempts(
  email: string,
  supabaseClient: SupabaseClient
): Promise<void> {
  return incrementFailedAttemptsByKey(adminLoginKey(email), supabaseClient);
}

export function resetAttempts(
  email: string,
  supabaseClient: SupabaseClient
): Promise<void> {
  return resetAttemptsByKey(adminLoginKey(email), supabaseClient);
}
