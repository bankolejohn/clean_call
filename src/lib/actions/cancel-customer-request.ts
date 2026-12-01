"use server";

import { createServiceClient } from "@/lib/supabase/service";
import { requireRole, AuthError } from "@/lib/auth/guard";
import { recordActivity } from "@/lib/utils/activity-log";
import { CANCELLABLE_STATUSES, isCancellable } from "@/lib/utils/request-status";
import { MESSAGES } from "@/lib/constants/messages";
import { notifyCollector } from "@/lib/notifications/create-notification";
import type { ActionResult, RequestStatus } from "@/types";

/** Payload handed to the Waste Manager notification hook. */
export interface CustomerCancellationEvent {
  requestId: string;
  requestNumber: string;
  collectorId: string;
  previousStatus: RequestStatus;
}

/**
 * Hook point: called only when the cancelled request had a Waste Manager.
 * Best-effort in-app notification to that Waste Manager (Requirement 19.4).
 * Never throws, so it cannot fail the cancellation.
 */
export async function onCustomerCancelledAssignedRequest(
  event: CustomerCancellationEvent
): Promise<void> {
  try {
    await notifyCollector(
      createServiceClient(),
      event.collectorId,
      "customer_cancelled",
      event.requestNumber,
      event.requestId
    );
  } catch (err) {
    console.error("Customer cancellation notification failed:", err);
  }
}

/**
 * Customer cancellation of an OWN request (Requirements 11.1-11.5, 25.4).
 *
 * Ownership comes only from the verified session (`ctx.customerId`). A request
 * that is nonexistent, owned by someone else, or a guest request
 * (customer_id NULL) all return the identical "not available" result.
 */
export async function cancelCustomerRequest(
  requestId: string
): Promise<ActionResult> {
  let ctx;
  try {
    ctx = await requireRole("CUSTOMER");
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: MESSAGES.REQUEST_FORBIDDEN };
    }
    throw err;
  }

  if (!ctx.customerId || !requestId || typeof requestId !== "string") {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  const service = createServiceClient();

  const { data: row } = await service
    .from("collection_requests")
    .select("id, request_number, status, customer_id, collector_id")
    .eq("id", requestId)
    .eq("customer_id", ctx.customerId)
    .maybeSingle();

  if (!row) {
    return { success: false, error: MESSAGES.REQUEST_UNAVAILABLE };
  }

  const previousStatus = row.status as RequestStatus;
  if (!isCancellable(previousStatus)) {
    return { success: false, error: MESSAGES.REQUEST_NOT_CANCELLABLE };
  }

  // Guarded update: ownership and status are both in the predicate.
  const { data: updated } = await service
    .from("collection_requests")
    .update({ status: "CANCELLED", cancelled_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("customer_id", ctx.customerId)
    .in("status", [...CANCELLABLE_STATUSES])
    .select("id, request_number, status")
    .maybeSingle();

  if (!updated) {
    return { success: false, error: MESSAGES.REQUEST_NOT_CANCELLABLE };
  }

  await recordActivity(
    service,
    "request_cancelled_by_customer",
    `Collection request ${row.request_number} cancelled by customer`,
    {
      request_id: row.id,
      request_number: row.request_number,
      customer_id: ctx.customerId,
      collector_id: row.collector_id ?? null,
      previous_status: previousStatus,
      new_status: "CANCELLED",
    },
    { actorUserId: ctx.userId, actorRole: "CUSTOMER" }
  );

  if (row.collector_id) {
    await onCustomerCancelledAssignedRequest({
      requestId: row.id,
      requestNumber: row.request_number,
      collectorId: row.collector_id,
      previousStatus,
    });
  }

  return { success: true, request_number: row.request_number };
}
