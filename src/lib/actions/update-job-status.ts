"use server";

import { requireRole, AuthError } from "@/lib/auth/guard";
import { createServiceClient } from "@/lib/supabase/service";
import { MESSAGES } from "@/lib/constants/messages";
import { recordActivity } from "@/lib/utils/activity-log";
import { notifyCustomer } from "@/lib/notifications/create-notification";
import { isAllowedTransition, timestampFieldForStatus } from "@/lib/utils/request-status";
import { isAllowedWasteManagerTransition } from "@/lib/utils/waste-manager-transition";
import type { ActionResult, RequestStatus } from "@/types";

/**
 * Waste Manager job status updates (Requirements 14, 17, 25, 31).
 *
 * Only ACCEPTED -> EN_ROUTE and EN_ROUTE -> COMPLETED. The collector id always
 * comes from the verified session. The row is loaded scoped by
 * `id AND collector_id`, so foreign, unassigned and nonexistent requests are
 * indistinguishable. The UPDATE repeats the ownership and expected previous
 * status in its predicate, so a stale read affects zero rows.
 */
type JobTarget = "EN_ROUTE" | "COMPLETED";

const EXPECTED_PREVIOUS: Record<JobTarget, RequestStatus> = {
  EN_ROUTE: "ACCEPTED",
  COMPLETED: "EN_ROUTE",
};

const ACTION_TYPE: Record<JobTarget, "request_en_route" | "request_completed"> = {
  EN_ROUTE: "request_en_route",
  COMPLETED: "request_completed",
};

async function updateJobStatus(requestId: string, target: JobTarget): Promise<ActionResult> {
  if (!requestId || typeof requestId !== "string" || !(target in EXPECTED_PREVIOUS)) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  let ctx;
  try {
    ctx = await requireRole("WASTE_MANAGER");
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
    }
    throw err;
  }

  const collectorId = ctx.collectorId;
  if (ctx.collectorStatus !== "Active" || !collectorId) {
    return { success: false, error: MESSAGES.WASTE_MANAGER_NOT_APPROVED };
  }

  const service = createServiceClient();
  const { data: row } = await service
    .from("collection_requests")
    .select("id, request_number, collector_id, customer_id, status")
    .eq("id", requestId)
    .eq("collector_id", collectorId)
    .maybeSingle();

  if (!row) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  const previousStatus = row.status as RequestStatus;
  if (
    !isAllowedTransition(previousStatus, target) ||
    !isAllowedWasteManagerTransition("WASTE_MANAGER", previousStatus, target) ||
    previousStatus !== EXPECTED_PREVIOUS[target]
  ) {
    return { success: false, error: MESSAGES.REQUEST_UPDATE_FAILED };
  }

  const tsField = timestampFieldForStatus(target);
  const patch: Record<string, unknown> = { status: target };
  if (tsField) patch[tsField] = new Date().toISOString();

  const { data: updated, error } = await service
    .from("collection_requests")
    .update(patch)
    .eq("id", requestId)
    .eq("collector_id", collectorId)
    .eq("status", previousStatus)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Failed to update job status:", error);
    return { success: false, error: MESSAGES.REQUEST_UPDATE_FAILED };
  }
  if (!updated) {
    // Stale previous status or reassigned since the read.
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  await recordActivity(
    service,
    ACTION_TYPE[target],
    `Collection request ${row.request_number} marked ${target === "EN_ROUTE" ? "en route" : "completed"} by Waste Manager`,
    {
      request_id: row.id,
      request_number: row.request_number,
      collector_id: collectorId,
      customer_id: row.customer_id ?? null,
      previous_status: previousStatus,
      new_status: target,
    },
    { actorUserId: ctx.userId, actorRole: "WASTE_MANAGER" },
  );

  // Best-effort: never fails the transition. No-op for guest requests.
  await notifyCustomer(
    service,
    row.customer_id as string | null,
    target === "EN_ROUTE" ? "en_route" : "completed",
    row.request_number,
    row.id,
  );

  return { success: true, request_number: row.request_number };
}

export async function markEnRoute(requestId: string): Promise<ActionResult> {
  return updateJobStatus(requestId, "EN_ROUTE");
}

export async function markCompleted(requestId: string): Promise<ActionResult> {
  return updateJobStatus(requestId, "COMPLETED");
}
