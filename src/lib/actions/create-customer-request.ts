"use server";

import { AuthError, requireRole } from "@/lib/auth/guard";
import { MESSAGES } from "@/lib/constants/messages";
import {
  createRequestRecord,
  readRequestFormFields,
} from "@/lib/requests/create-request";
import type { ActionResult } from "@/types";

/**
 * Authenticated Customer pickup request (Requirements 7.2-7.6).
 *
 * - Role and customerId come only from the server-verified session context;
 *   any `customer_id` in the FormData is never read (7.3).
 * - Per-request edits of name/phone/email/LGA/address are stored on the
 *   Collection_Request only; the customers row is never written (7.4).
 * - The activity entry is attributed to the Customer_User (7.6).
 */
export async function createCustomerRequest(
  formData: FormData
): Promise<ActionResult> {
  let ctx;
  try {
    ctx = await requireRole("CUSTOMER");
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
    }
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }

  if (!ctx.customerId) {
    return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
  }

  return createRequestRecord(readRequestFormFields(formData), {
    customerId: ctx.customerId,
    actor: { actorUserId: ctx.userId, actorRole: "CUSTOMER" },
    activityAction: "request_created_by_customer",
  });
}
