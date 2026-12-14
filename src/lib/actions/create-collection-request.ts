"use server";

import {
  createRequestRecord,
  readRequestFormFields,
} from "@/lib/requests/create-request";
import type { ActionResult } from "@/types";

/**
 * Public (guest) Collection_Request submission server action.
 *
 * Delegates to the shared request-creation core with `customerId: null`.
 * `customer_id` (and every other privileged column) is NEVER read from the
 * client form (Requirement 14.5).
 */
export async function createCollectionRequest(
  formData: FormData
): Promise<ActionResult> {
  return createRequestRecord(readRequestFormFields(formData), {
    customerId: null,
  });
}
