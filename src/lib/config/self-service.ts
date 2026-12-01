/**
 * Self_Service_Switch (Requirements 1.12, 1.13, 26.4).
 *
 * Server-only. Gates ONLY customer / Waste_Manager sign-up, claim, and
 * self-service sign-in. It never affects /admin login, the Admin area, or
 * the guest collection-request flow. The variable is deliberately not
 * NEXT_PUBLIC_ so its value is never shipped to the browser.
 */

import { notFound } from "next/navigation";
import {
  SELF_SERVICE_SWITCH_DEFAULT,
  SELF_SERVICE_SWITCH_ENV_VAR,
} from "@/lib/constants/auth";

/** Generic message returned by gated server actions when the switch is off. */
export const SELF_SERVICE_UNAVAILABLE_MESSAGE =
  "Self-service is not available yet.";

export interface SelfServiceUnavailableResult {
  success: false;
  error: typeof SELF_SERVICE_UNAVAILABLE_MESSAGE;
}

/**
 * Pure interpretation of the raw env value. Only the exact string "true"
 * enables the switch; anything else (unset, "TRUE", " true", "1", ...) is off.
 */
export function parseSelfServiceFlag(raw: string | undefined | null): boolean {
  if (raw === undefined || raw === null) return SELF_SERVICE_SWITCH_DEFAULT;
  return raw === "true";
}

/** Reads the switch from the server environment on every call (default off). */
export function isSelfServiceEnabled(): boolean {
  return parseSelfServiceFlag(process.env[SELF_SERVICE_SWITCH_ENV_VAR]);
}

/**
 * Gate for server actions. Returns a generic disabled result when the switch
 * is off, or null when the action may proceed.
 *
 *   const blocked = guardSelfServiceAction();
 *   if (blocked) return blocked;
 */
export function guardSelfServiceAction(): SelfServiceUnavailableResult | null {
  if (isSelfServiceEnabled()) return null;
  return { success: false, error: SELF_SERVICE_UNAVAILABLE_MESSAGE };
}

/** Gate for pages / route handlers rendering gated pages: 404 when off. */
export function requireSelfServiceEnabledForPage(): void {
  if (!isSelfServiceEnabled()) notFound();
}
