"use server";

import { AuthError, requireRole } from "@/lib/auth/guard";
import { MESSAGES } from "@/lib/constants/messages";
import { createServiceClient } from "@/lib/supabase/service";
import { recordActivity } from "@/lib/utils/activity-log";
import {
  canDeclineRequest,
  type EligibilityRequest,
} from "@/lib/utils/eligibility";
import type { ActionResult } from "@/types";

/**
 * Waste Manager declines a request (Requirements 15.1-15.3, 15.5-15.8).
 *
 * - collector_id comes only from the server-verified session.
 * - Only records a row in collection_request_responses; collection_requests
 *   is never modified (15.2).
 * - Repeat declines are an idempotent success (UNIQUE(request_id, collector_id)).
 */
export async function declineRequest(requestId: string): Promise<ActionResult> {
  let ctx;
  try {
    ctx = await requireRole("WASTE_MANAGER");
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
    }
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }
  const collectorId = ctx.collectorId;
  if (!collectorId) {
    return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
  }
  if (ctx.collectorStatus !== "Active") {
    return { success: false, error: MESSAGES.WASTE_MANAGER_NOT_APPROVED };
  }
  if (!requestId || typeof requestId !== "string") {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  const service = createServiceClient();

  const { data: row, error: rowError } = await service
    .from("collection_requests")
    .select("id, request_number, status, collector_id, lga, waste_type")
    .eq("id", requestId)
    .maybeSingle();
  if (rowError) {
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }
  if (!row) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  // Admin-assigned requests cannot be declined in Phase 4 (15.8). Another
  // collector's assignment is reported as unavailable so it is not revealed.
  if (row.status === "ASSIGNED") {
    return {
      success: false,
      error:
        row.collector_id === collectorId
          ? MESSAGES.CONTACT_ADMIN_REQUEST
          : MESSAGES.REQUEST_UNAVAILABLE,
    };
  }

  const { data: collector, error: collectorError } = await service
    .from("collectors")
    .select("status, service_areas, waste_types")
    .eq("id", collectorId)
    .maybeSingle();
  if (collectorError || !collector) {
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }

  if (!canDeclineRequest(row as EligibilityRequest, collector)) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  // Idempotent insert: a repeat decline inserts nothing and returns no row.
  const { data: inserted, error: insertError } = await service
    .from("collection_request_responses")
    .upsert(
      { request_id: row.id, collector_id: collectorId, decision: "DECLINED" },
      { onConflict: "request_id,collector_id", ignoreDuplicates: true }
    )
    .select("id");
  if (insertError) {
    return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };
  }

  if (inserted && inserted.length > 0) {
    await recordActivity(
      service,
      "request_declined_by_waste_manager",
      `Collection request ${row.request_number} declined by Waste Manager`,
      {
        request_id: row.id,
        request_number: row.request_number,
        collector_id: collectorId,
      },
      { actorUserId: ctx.userId, actorRole: "WASTE_MANAGER" }
    );
  }

  return { success: true };
}
