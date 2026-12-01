/**
 * Shared helpers for the Phase 4 claim flows (Requirements 2.x, 4.7, 22).
 * Server-only. Never logs or returns Claim_Codes, hashes or tokens.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { MESSAGES } from "@/lib/constants/messages";
import { recordActivity } from "@/lib/utils/activity-log";
import type { Role } from "@/lib/constants/auth";

export type ClaimKind = "CUSTOMER" | "WASTE_MANAGER";

export interface ClaimResult {
  success: boolean;
  error?: string;
  /** True when the user must be routed to Admin_Assisted_Activation. */
  adminAssisted?: boolean;
  /** Masked summary of the single matching record (preview step only). */
  preview?: { recordId: string; maskedName: string; maskedEmail: string };
  redirectTo?: string;
}

export const GENERIC_FAILURE: ClaimResult = {
  success: false,
  error: MESSAGES.CLAIM_NO_MATCH,
};

export function isClaimKind(value: unknown): value is ClaimKind {
  return value === "CUSTOMER" || value === "WASTE_MANAGER";
}

export function tableFor(kind: ClaimKind): "customers" | "collectors" {
  return kind === "CUSTOMER" ? "customers" : "collectors";
}

export function linkColumnFor(kind: ClaimKind): "customer_id" | "collector_id" {
  return kind === "CUSTOMER" ? "customer_id" : "collector_id";
}

export function redirectFor(kind: ClaimKind): string {
  return kind === "CUSTOMER" ? "/customer/dashboard" : "/waste-manager/dashboard";
}

export interface VerifiedClaimant {
  userId: string;
  /** Lower-cased email taken from the server-verified auth user only. */
  email: string;
}

/**
 * Resolves the authenticated Auth_User from the server (getUser) and requires
 * a Verified_Contact. Input from the client is never consulted.
 */
export async function getVerifiedClaimant(): Promise<
  { ok: true; claimant: VerifiedClaimant } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  const user = data?.user;
  if (error || !user) return { ok: false, error: MESSAGES.VERIFY_EMAIL_BEFORE_CLAIM };
  if (!user.email_confirmed_at || !user.email) {
    return { ok: false, error: MESSAGES.VERIFY_EMAIL_BEFORE_CLAIM };
  }
  return {
    ok: true,
    claimant: { userId: user.id, email: user.email.trim().toLowerCase() },
  };
}

export async function isAuthUserLinked(
  service: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await service
    .from("account_links")
    .select("id")
    .eq("auth_user_id", userId)
    .maybeSingle();
  // Fail closed: an unreadable link state is treated as linked.
  return !!error || !!data;
}

export async function isRecordLinked(
  service: SupabaseClient,
  kind: ClaimKind,
  recordId: string
): Promise<boolean> {
  const { data, error } = await service
    .from("account_links")
    .select("id")
    .eq(linkColumnFor(kind), recordId)
    .maybeSingle();
  return !!error || !!data;
}

/** Inserts the link; the UNIQUE constraints are the final guard (23505). */
export async function insertAccountLink(
  service: SupabaseClient,
  userId: string,
  kind: ClaimKind,
  recordId: string
): Promise<"ok" | "conflict" | "error"> {
  const { error } = await service.from("account_links").insert({
    auth_user_id: userId,
    role: kind,
    [linkColumnFor(kind)]: recordId,
  });
  if (!error) return "ok";
  return error.code === "23505" ? "conflict" : "error";
}

export async function logActivated(
  service: SupabaseClient,
  claimant: VerifiedClaimant,
  kind: ClaimKind,
  recordId: string,
  method: "verified_email" | "claim_code"
): Promise<void> {
  await recordActivity(
    service,
    kind === "CUSTOMER" ? "customer_account_activated" : "waste_manager_account_activated",
    kind === "CUSTOMER"
      ? "Customer account activated by claiming a legacy record"
      : "Waste Manager account activated by claiming a legacy record",
    { record_kind: kind, record_id: recordId, method },
    { actorUserId: claimant.userId, actorRole: kind as Role }
  );
}

export async function logRejected(
  service: SupabaseClient,
  userId: string,
  kind: ClaimKind,
  method: "verified_email" | "claim_code",
  reason: string
): Promise<void> {
  await recordActivity(
    service,
    "claim_rejected",
    "Account claim rejected",
    { record_kind: kind, method, reason },
    { actorUserId: userId, actorRole: kind as Role }
  );
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p.slice(0, 1)}***`)
    .join(" ");
}
