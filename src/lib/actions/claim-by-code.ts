"use server";

import { headers } from "next/headers";
import { createServiceClient } from "@/lib/supabase/service";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import { MESSAGES } from "@/lib/constants/messages";
import { hashClaimCode, verifyClaimCode } from "@/lib/auth/claim-codes";
import {
  CLAIM_RATE_LIMIT_MESSAGE,
  checkClaimRateLimit,
  getClientAddress,
  recordFailedClaimAttempt,
  resetClaimAttempts,
} from "@/lib/auth/rate-limit";
import {
  getVerifiedClaimant,
  insertAccountLink,
  isAuthUserLinked,
  isClaimKind,
  isRecordLinked,
  logActivated,
  logRejected,
  redirectFor,
  type ClaimKind,
  type ClaimResult,
} from "@/lib/claims/shared";

const CODE_INVALID: ClaimResult = { success: false, error: MESSAGES.CLAIM_CODE_INVALID };

/**
 * Redeems an Admin-issued Claim_Code for the signed-in, verified Auth_User.
 * `expectedKind` (optional) rejects a code issued for the other kind with the
 * same generic message, without consuming it.
 */
export async function redeemClaimCode(
  code: string,
  expectedKind?: ClaimKind
): Promise<ClaimResult> {
  const blocked = guardSelfServiceAction();
  if (blocked) return blocked;

  const verified = await getVerifiedClaimant();
  if (!verified.ok) return { success: false, error: verified.error };
  const { claimant } = verified;

  const service = createServiceClient();
  const subject = {
    authUserId: claimant.userId,
    clientAddress: getClientAddress(await headers()),
  };

  const limit = await checkClaimRateLimit(subject, service);
  if (!limit.allowed) return { success: false, error: CLAIM_RATE_LIMIT_MESSAGE };

  const fail = async (
    kind: ClaimKind,
    reason: string,
    result: ClaimResult = CODE_INVALID
  ): Promise<ClaimResult> => {
    await recordFailedClaimAttempt(subject, service);
    await logRejected(service, claimant.userId, kind, "claim_code", reason);
    return result;
  };
  const fallbackKind: ClaimKind = isClaimKind(expectedKind) ? expectedKind : "CUSTOMER";

  if (typeof code !== "string" || code.trim().length === 0 || code.length > 64) {
    return fail(fallbackKind, "invalid_code");
  }
  const submitted = code.trim().toUpperCase();

  const { data: row, error } = await service
    .from("claim_codes")
    .select("id, record_kind, customer_id, collector_id, code_hash, expires_at, used_at")
    .eq("code_hash", hashClaimCode(submitted))
    .is("used_at", null)
    .maybeSingle();

  if (error || !row || !verifyClaimCode(row, submitted, new Date()).ok) {
    return fail(fallbackKind, "invalid_code");
  }

  const kind: ClaimKind = row.record_kind === "CUSTOMER" ? "CUSTOMER" : "WASTE_MANAGER";
  const recordId: string | null = kind === "CUSTOMER" ? row.customer_id : row.collector_id;
  if (!recordId || (expectedKind && expectedKind !== kind)) {
    return fail(kind, "invalid_code");
  }

  if (await isAuthUserLinked(service, claimant.userId)) return fail(kind, "auth_user_linked");
  if (await isRecordLinked(service, kind, recordId)) return fail(kind, "record_linked");

  // Atomic single-use guard: only one concurrent redeemer gets a row back.
  const nowIso = new Date().toISOString();
  const { data: consumed, error: consumeError } = await service
    .from("claim_codes")
    .update({ used_at: nowIso })
    .eq("id", row.id)
    .is("used_at", null)
    .gt("expires_at", nowIso)
    .select("id");
  if (consumeError || !consumed || consumed.length !== 1) {
    return fail(kind, "code_not_consumable");
  }

  const outcome = await insertAccountLink(service, claimant.userId, kind, recordId);
  if (outcome !== "ok") {
    // Release the code so the legitimate holder is not locked out by a race.
    await service.from("claim_codes").update({ used_at: null }).eq("id", row.id);
    return fail(kind, "link_conflict");
  }

  await resetClaimAttempts(claimant.userId, service);
  await logActivated(service, claimant, kind, recordId, "claim_code");
  return { success: true, redirectTo: redirectFor(kind) };
}
