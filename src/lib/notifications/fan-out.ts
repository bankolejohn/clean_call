import { NOTIFICATION_FANOUT_CAP } from "@/lib/constants/auth";

/**
 * Applies the new-request notification fan-out cap.
 * Returns the full list when it has at most NOTIFICATION_FANOUT_CAP entries,
 * and an empty list above the cap (fan-out is skipped, never truncated).
 * Pure: does not mutate the input.
 *
 * Requirements: 19.5, 19.10
 */
export function buildFanOutList<T>(recipients: readonly T[]): T[] {
  if (recipients.length > NOTIFICATION_FANOUT_CAP) return [];
  return [...recipients];
}
