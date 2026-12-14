"use server";

import { createServiceClient } from "@/lib/supabase/service";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import { MESSAGES } from "@/lib/constants/messages";
import {
  GENERIC_FAILURE,
  getVerifiedClaimant,
  insertAccountLink,
  isAuthUserLinked,
  isClaimKind,
  isRecordLinked,
  linkColumnFor,
  logActivated,
  logRejected,
  maskEmail,
  maskName,
  redirectFor,
  tableFor,
  type ClaimKind,
  type ClaimResult,
  type VerifiedClaimant,
} from "@/lib/claims/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

type MatchOutcome =
  | { type: "one"; id: string; name: string; email: string }
  | { type: "none" }
  | { type: "many" };

/** Escapes LIKE wildcards so ilike behaves as a case-insensitive equality. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Finds UNCLAIMED records of `kind` whose email equals the verified email
 * (case-insensitive). The email comes only from the verified Auth_User.
 */
async function findUnclaimedMatches(
  service: SupabaseClient,
  kind: ClaimKind,
  email: string
): Promise<MatchOutcome | { type: "error" }> {
  const nameCol = kind === "CUSTOMER" ? "full_name" : "business_name";
  const { data, error } = await service
    .from(tableFor(kind))
    .select(`id, email, ${nameCol}`)
    .ilike("email", escapeLike(email));
  if (error) return { type: "error" };

  const rows = ((data ?? []) as unknown as Array<Record<string, string | null>>).filter(
    (r) => typeof r.email === "string" && r.email.trim().toLowerCase() === email
  );
  if (rows.length === 0) return { type: "none" };

  const ids = rows.map((r) => r.id as string);
  const { data: links, error: linkError } = await service
    .from("account_links")
    .select(linkColumnFor(kind))
    .in(linkColumnFor(kind), ids);
  if (linkError) return { type: "error" };
  const claimed = new Set(
    ((links ?? []) as unknown as Array<Record<string, string | null>>).map(
      (l) => l[linkColumnFor(kind)]
    )
  );
  const unclaimed = rows.filter((r) => !claimed.has(r.id as string));

  if (unclaimed.length === 0) return { type: "none" };
  if (unclaimed.length > 1) return { type: "many" };
  const only = unclaimed[0];
  return {
    type: "one",
    id: only.id as string,
    name: (only[nameCol] as string) ?? "",
    email: only.email as string,
  };
}

async function resolve(
  kind: unknown
): Promise<
  | { ok: false; result: ClaimResult }
  | {
      ok: true;
      kind: ClaimKind;
      claimant: VerifiedClaimant;
      service: SupabaseClient;
      match: MatchOutcome;
    }
> {
  const blocked = guardSelfServiceAction();
  if (blocked) return { ok: false, result: blocked };
  if (!isClaimKind(kind)) return { ok: false, result: GENERIC_FAILURE };

  const verified = await getVerifiedClaimant();
  if (!verified.ok) {
    return { ok: false, result: { success: false, error: verified.error } };
  }
  const { claimant } = verified;
  const service = createServiceClient();

  if (await isAuthUserLinked(service, claimant.userId)) {
    await logRejected(service, claimant.userId, kind, "verified_email", "auth_user_linked");
    return { ok: false, result: GENERIC_FAILURE };
  }

  const match = await findUnclaimedMatches(service, kind, claimant.email);
  if (match.type === "error") return { ok: false, result: GENERIC_FAILURE };
  if (match.type === "none") {
    await logRejected(service, claimant.userId, kind, "verified_email", "no_match");
    return { ok: false, result: GENERIC_FAILURE };
  }
  if (match.type === "many") {
    await logRejected(service, claimant.userId, kind, "verified_email", "ambiguous");
    return {
      ok: false,
      result: { success: false, error: MESSAGES.CONTACT_ADMIN_ACTIVATE, adminAssisted: true },
    };
  }
  return { ok: true, kind, claimant, service, match };
}

/**
 * Step 1: returns a masked summary of the single unclaimed record matching the
 * verified email. Creates nothing.
 */
export async function previewEmailClaim(kind: ClaimKind): Promise<ClaimResult> {
  const r = await resolve(kind);
  if (!r.ok) return r.result;
  const match = r.match as Extract<MatchOutcome, { type: "one" }>;
  return {
    success: true,
    preview: {
      recordId: match.id,
      maskedName: maskName(match.name),
      maskedEmail: maskEmail(match.email),
    },
  };
}

/**
 * Step 2: explicit confirmation. Re-derives the match server-side and links
 * only if it is still the single unclaimed record named by `recordId`.
 */
export async function confirmEmailClaim(
  kind: ClaimKind,
  recordId: string
): Promise<ClaimResult> {
  const r = await resolve(kind);
  if (!r.ok) return r.result;
  const { claimant, service } = r;
  const match = r.match as Extract<MatchOutcome, { type: "one" }>;

  if (typeof recordId !== "string" || match.id !== recordId) {
    await logRejected(service, claimant.userId, r.kind, "verified_email", "record_mismatch");
    return GENERIC_FAILURE;
  }
  if (await isRecordLinked(service, r.kind, match.id)) {
    await logRejected(service, claimant.userId, r.kind, "verified_email", "record_linked");
    return GENERIC_FAILURE;
  }

  const outcome = await insertAccountLink(service, claimant.userId, r.kind, match.id);
  if (outcome !== "ok") {
    await logRejected(service, claimant.userId, r.kind, "verified_email", "link_conflict");
    return GENERIC_FAILURE;
  }

  await logActivated(service, claimant, r.kind, match.id, "verified_email");
  return { success: true, redirectTo: redirectFor(r.kind) };
}
