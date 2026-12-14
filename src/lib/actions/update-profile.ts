"use server";

import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { requireRole, AuthError } from "@/lib/auth/guard";
import { recordActivity } from "@/lib/utils/activity-log";
import {
  CUSTOMER_PROFILE_FIELDS,
  COLLECTOR_PROFILE_FIELDS,
  whitelistProfileUpdate,
  requiresAdminReviewFlag,
} from "@/lib/utils/profile-fields";
import { sanitizeRegistrationData, normalizePhone } from "@/lib/utils/sanitize";
import { customerRegistrationSchema } from "@/lib/validators/customer";
import { collectorRegistrationSchema } from "@/lib/validators/collector";
import { MESSAGES } from "@/lib/constants/messages";
import type { ActionResult } from "@/types";

const ARRAY_FIELDS = new Set(["service_areas", "waste_types"]);
const NUMBER_FIELDS = new Set(["staff_count", "vehicle_count", "years_in_operation"]);

/** Reads every submitted entry into a plain object (arrays via getAll). */
function formToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set(Array.from(formData.keys()))) {
    if (ARRAY_FIELDS.has(key)) {
      out[key] = formData.getAll(key).filter((v): v is string => typeof v === "string");
      continue;
    }
    const value = formData.get(key);
    if (typeof value !== "string") continue; // ignore File entries
    if (NUMBER_FIELDS.has(key)) {
      out[key] = value.trim() === "" ? NaN : Number(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function toFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    if (!fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  }
  return (a ?? null) === (b ?? null);
};

async function guard(role: "CUSTOMER" | "WASTE_MANAGER") {
  try {
    return await requireRole(role);
  } catch (err) {
    if (err instanceof AuthError) return null;
    throw err;
  }
}

// Partial schemas built from the existing validators (same rules, per-field).
const customerPartial = customerRegistrationSchema
  .innerType()
  .pick({ full_name: true, phone: true, address: true, lga: true })
  .partial();
const collectorPartial = collectorRegistrationSchema
  .pick({
    business_name: true,
    contact_person: true,
    phone: true,
    business_address: true,
    service_areas: true,
    waste_types: true,
    staff_count: true,
    vehicle_count: true,
    years_in_operation: true,
    cac_number: true,
  })
  .partial();

/**
 * Customer edits own name, phone, address and LGA (Requirements 20.1, 20.2, 20.7, 20.8).
 * The target row is `ctx.customerId` from the verified session. Email change is
 * handled elsewhere; status, links, auth ids and created_at are never written.
 */
export async function updateCustomerProfile(formData: FormData): Promise<ActionResult> {
  const ctx = await guard("CUSTOMER");
  if (!ctx || !ctx.customerId) return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };

  // Whitelist BEFORE validation so forbidden keys never reach any later step.
  const allowed = whitelistProfileUpdate(formToObject(formData), CUSTOMER_PROFILE_FIELDS);
  if (typeof allowed.phone === "string") allowed.phone = normalizePhone(allowed.phone);
  const parsed = customerPartial.safeParse(allowed);
  if (!parsed.success) return { success: false, fieldErrors: toFieldErrors(parsed.error) };

  const patch = sanitizeRegistrationData(parsed.data) as Record<string, string>;
  if (typeof patch.phone === "string") patch.phone = normalizePhone(patch.phone);
  const changedFields = Object.keys(patch);
  if (changedFields.length === 0) return { success: true };

  const service = createServiceClient();

  if (patch.phone !== undefined) {
    const { data: clash } = await service
      .from("customers")
      .select("id")
      .eq("phone", patch.phone)
      .neq("id", ctx.customerId)
      .maybeSingle();
    if (clash) {
      return { success: false, fieldErrors: { phone: MESSAGES.PROFILE_PHONE_UNAVAILABLE } };
    }
  }

  const { data: updated, error } = await service
    .from("customers")
    .update(patch)
    .eq("id", ctx.customerId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      return { success: false, fieldErrors: { phone: MESSAGES.PROFILE_PHONE_UNAVAILABLE } };
    }
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }
  if (!updated) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  await recordActivity(
    service,
    "profile_updated",
    "Customer profile updated",
    { customer_id: ctx.customerId, changed_fields: changedFields },
    { actorUserId: ctx.userId, actorRole: "CUSTOMER" }
  );
  return { success: true };
}

/**
 * Waste Manager edits own business profile (Requirements 20.4-20.8). The target row
 * is `ctx.collectorId`. `status` is read only to decide the review flag and is never
 * written. Flagged edits on a Verified/Active collector are applied and logged with
 * `admin_review_flag: true` (field names only); no status change.
 */
export async function updateWasteManagerProfile(formData: FormData): Promise<ActionResult> {
  const ctx = await guard("WASTE_MANAGER");
  if (!ctx || !ctx.collectorId) return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };

  const allowed = whitelistProfileUpdate(formToObject(formData), COLLECTOR_PROFILE_FIELDS);
  if (typeof allowed.phone === "string") allowed.phone = normalizePhone(allowed.phone);
  const parsed = collectorPartial.safeParse(allowed);
  if (!parsed.success) return { success: false, fieldErrors: toFieldErrors(parsed.error) };

  const patch = sanitizeRegistrationData(parsed.data) as Record<string, unknown>;
  if (typeof patch.phone === "string") patch.phone = normalizePhone(patch.phone);
  if ("cac_number" in patch && patch.cac_number === "") patch.cac_number = null;
  if (Object.keys(patch).length === 0) return { success: true };

  const service = createServiceClient();
  const { data: current, error: readError } = await service
    .from("collectors")
    .select(`status, ${Object.keys(patch).join(", ")}`)
    .eq("id", ctx.collectorId)
    .maybeSingle();
  if (readError || !current) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  const currentRow = current as unknown as Record<string, unknown>;
  const changedFields = Object.keys(patch).filter((k) => !sameValue(patch[k], currentRow[k]));
  if (changedFields.length === 0) return { success: true };

  const { data: updated, error } = await service
    .from("collectors")
    .update(patch)
    .eq("id", ctx.collectorId)
    .select("id")
    .maybeSingle();
  if (error || !updated) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  const flagged = requiresAdminReviewFlag(String(currentRow.status ?? ""), changedFields);
  await recordActivity(
    service,
    "profile_updated",
    flagged
      ? "Waste Manager profile updated (flagged for Admin review)"
      : "Waste Manager profile updated",
    {
      collector_id: ctx.collectorId,
      changed_fields: changedFields,
      ...(flagged ? { admin_review_flag: true, review_flag: true } : {}),
    },
    { actorUserId: ctx.userId, actorRole: "WASTE_MANAGER" }
  );
  return { success: true };
}
