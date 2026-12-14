"use server";

import { requireRole, AuthError } from "@/lib/auth/guard";
import { createServiceClient } from "@/lib/supabase/service";
import { MESSAGES } from "@/lib/constants/messages";
import { recordActivity } from "@/lib/utils/activity-log";
import { canAssignedAccept, canOpenPoolAccept } from "@/lib/utils/accept-predicates";
import { isEligibleRequest } from "@/lib/utils/eligibility";
import { notifyCustomer } from "@/lib/notifications/create-notification";
import type { ActionResult, RequestStatus } from "@/types";

/**
 * Waste Manager acceptance (Requirements 4, 13, 14, 25, 31).
 *
 * Two guarded atomic UPDATEs, deliberately NOT part of ALLOWED_TRANSITIONS.
 * The collector id always comes from the verified session, never from input.
 * The UPDATE's WHERE clause is the concurrency guard: of two concurrent
 * accepters exactly one matches the row; the other gets zero rows.
 */
export async function acceptRequest(requestId: string): Promise<ActionResult> {
  if (!requestId || typeof requestId !== "string") {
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
    .select("id, request_number, collector_id, customer_id, status, lga, waste_type")
    .eq("id", requestId)
    .maybeSingle();

  if (!row) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  const previousStatus = row.status as RequestStatus;
  const candidate = { collector_id: row.collector_id as string | null, status: previousStatus };
  const now = new Date().toISOString();
  let updated: { id: string } | null = null;

  if (candidate.status === "ASSIGNED" && candidate.collector_id !== null && candidate.collector_id !== collectorId) {
    return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
  }

  if (canAssignedAccept(candidate, collectorId)) {
    // Admin-assigned accept (Requirement 14.6).
    const res = await service
      .from("collection_requests")
      .update({ status: "ACCEPTED", accepted_at: now })
      .eq("id", requestId)
      .eq("collector_id", collectorId)
      .eq("status", "ASSIGNED")
      .select("id")
      .maybeSingle();
    updated = res.data;
  } else if (canOpenPoolAccept(candidate)) {
    // Server-side eligibility (Requirements 13.x, 14.x).
    const [{ data: collector }, { data: declines }] = await Promise.all([
      service.from("collectors").select("status, service_areas, waste_types").eq("id", collectorId).maybeSingle(),
      service
        .from("collection_request_responses")
        .select("request_id")
        .eq("collector_id", collectorId)
        .eq("request_id", requestId),
    ]);
    const declined = (declines ?? []).map((d: { request_id: string }) => d.request_id);
    const eligible =
      !!collector &&
      isEligibleRequest(
        {
          id: row.id,
          collector_id: candidate.collector_id,
          status: previousStatus,
          lga: row.lga,
          waste_type: row.waste_type,
        },
        collector,
        declined,
      );
    if (!eligible) {
      return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
    }

    const res = await service
      .from("collection_requests")
      .update({ collector_id: collectorId, status: "ACCEPTED", assigned_at: now, accepted_at: now })
      .eq("id", requestId)
      .is("collector_id", null)
      .in("status", ["PENDING", "UNDER_REVIEW"])
      .select("id")
      .maybeSingle();
    updated = res.data;
  }

  if (!updated) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  await recordActivity(
    service,
    "request_accepted_by_waste_manager",
    `Collection request ${row.request_number} accepted by Waste Manager`,
    {
      request_id: row.id,
      request_number: row.request_number,
      collector_id: collectorId,
      customer_id: row.customer_id ?? null,
      previous_status: previousStatus,
      new_status: "ACCEPTED",
    },
    { actorUserId: ctx.userId, actorRole: "WASTE_MANAGER" },
  );

  // Best-effort: never fails the acceptance. No-op for guest requests.
  await notifyCustomer(service, row.customer_id as string | null, "accepted", row.request_number, row.id);

  return { success: true, request_number: row.request_number };
}
