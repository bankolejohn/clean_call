import type { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationType } from "@/lib/constants/auth";
import { buildFanOutList } from "@/lib/notifications/fan-out";
import { isEligibleRequest } from "@/lib/utils/eligibility";
import type { RequestStatus } from "@/lib/constants/request-status";
import type { WasteType } from "@/lib/constants/waste-types";

/**
 * In-app notification service (Requirement 19).
 *
 * Called from the same server code path as the triggering transition, using
 * the Service_Client (never a database trigger, Requirement 19.11). Every
 * function here is best-effort: failures are logged server-side (error code
 * and message only) and NEVER thrown, so a notification problem can never fail
 * the primary operation. In-app only: no email, SMS, WhatsApp or push.
 *
 * Text rules: titles and messages are built from fixed templates plus the
 * request number and LGA only. They never contain tracking tokens, claim
 * codes, internal notes, addresses or contact details.
 */

export interface NotificationInput {
  type: NotificationType;
  title: string;
  message: string;
  requestId?: string;
}

function logFailure(what: string, err: unknown): void {
  const e = err as { code?: unknown; message?: unknown } | null;
  console.error(
    `Notification ${what} failed:`,
    typeof e?.code === "string" ? e.code : undefined,
    typeof e?.message === "string" ? e.message : undefined
  );
}

/** Writes one notification. Never throws. */
export async function notify(
  service: SupabaseClient,
  recipient: { userId: string },
  input: NotificationInput
): Promise<void> {
  try {
    if (!recipient?.userId) return;
    const { error } = await service.from("notifications").insert({
      recipient_user_id: recipient.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      request_id: input.requestId ?? null,
      read_at: null,
    });
    if (error) logFailure("insert", error);
  } catch (err) {
    logFailure("insert", err);
  }
}

/**
 * Sends the new-request notification to each given recipient user id, applying
 * the fan-out cap (at most 50 recipients; above that nothing is sent).
 */
export async function notifyEligibleCollectors(
  service: SupabaseClient,
  requestId: string,
  eligibleCollectorUserIds: string[],
  text: { title: string; message: string } = NEW_REQUEST_TEXT_DEFAULT
): Promise<void> {
  try {
    const recipients = buildFanOutList(eligibleCollectorUserIds);
    for (const userId of recipients) {
      await notify(
        service,
        { userId },
        { type: "new_eligible_request", title: text.title, message: text.message, requestId }
      );
    }
  } catch (err) {
    logFailure("fan-out", err);
  }
}

const NEW_REQUEST_TEXT_DEFAULT = {
  title: "New collection request available",
  message: "A new collection request matching your service areas and waste types is available.",
};

// ---------------------------------------------------------------------------
// Recipient resolution from account_links
// ---------------------------------------------------------------------------

/** customer_id -> auth_user_id, or null (guest request / not linked / error). */
export async function resolveCustomerUserId(
  service: SupabaseClient,
  customerId: string | null | undefined
): Promise<string | null> {
  if (!customerId) return null;
  try {
    const { data } = await service
      .from("account_links")
      .select("auth_user_id")
      .eq("customer_id", customerId)
      .maybeSingle();
    const id = (data as { auth_user_id?: string } | null)?.auth_user_id;
    return id ?? null;
  } catch (err) {
    logFailure("recipient lookup", err);
    return null;
  }
}

/** collector_id -> auth_user_id, or null (not linked / error). */
export async function resolveCollectorUserId(
  service: SupabaseClient,
  collectorId: string | null | undefined
): Promise<string | null> {
  if (!collectorId) return null;
  try {
    const { data } = await service
      .from("account_links")
      .select("auth_user_id")
      .eq("collector_id", collectorId)
      .maybeSingle();
    const id = (data as { auth_user_id?: string } | null)?.auth_user_id;
    return id ?? null;
  } catch (err) {
    logFailure("recipient lookup", err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fixed-template texts (no secrets, no addresses, no internal notes)
// ---------------------------------------------------------------------------

export type CustomerEvent = "accepted" | "en_route" | "completed" | "cancelled" | "disputed";

const CUSTOMER_TEXT: Record<CustomerEvent, { type: NotificationType; title: string; verb: string }> = {
  accepted: { type: "request_accepted", title: "Request accepted", verb: "has been accepted by a Waste Manager" },
  en_route: { type: "request_en_route", title: "Waste Manager on the way", verb: "is now en route" },
  completed: { type: "request_completed", title: "Collection completed", verb: "has been completed" },
  cancelled: { type: "request_cancelled", title: "Request cancelled", verb: "has been cancelled" },
  disputed: { type: "request_completed", title: "Request under review", verb: "has been marked as disputed and is under Admin review" },
};

export function customerNotificationInput(
  event: CustomerEvent,
  requestNumber: string,
  requestId: string
): NotificationInput {
  const t = CUSTOMER_TEXT[event];
  return {
    type: t.type,
    title: t.title,
    message: `Your collection request ${requestNumber} ${t.verb}.`,
    requestId,
  };
}

/** Closest NOTIFICATION_TYPES member for an Admin-set status (there is no dedicated type for DISPUTED/UNDER_REVIEW). */
function typeForStatus(status?: string): NotificationType {
  switch (status) {
    case "EN_ROUTE":
      return "request_en_route";
    case "COMPLETED":
    case "DISPUTED":
      return "request_completed";
    case "CANCELLED":
      return "request_cancelled";
    default:
      return "request_accepted";
  }
}

export type CollectorEvent = "customer_cancelled" | "admin_updated" | "admin_cancelled" | "admin_assigned";

export function collectorNotificationInput(
  event: CollectorEvent,
  requestNumber: string,
  requestId: string,
  newStatus?: string
): NotificationInput {
  switch (event) {
    case "customer_cancelled":
      return {
        type: "request_cancelled",
        title: "Request cancelled",
        message: `Collection request ${requestNumber} was cancelled by the customer.`,
        requestId,
      };
    case "admin_cancelled":
      return {
        type: "request_cancelled",
        title: "Request cancelled by Admin",
        message: `Collection request ${requestNumber} was cancelled by an Admin.`,
        requestId,
      };
    case "admin_assigned":
      return {
        type: "request_accepted",
        title: "Request assigned to you",
        message: `An Admin assigned collection request ${requestNumber} to you.`,
        requestId,
      };
    default:
      return {
        type: typeForStatus(newStatus),
        title: "Request updated by Admin",
        message: `An Admin updated collection request ${requestNumber}${newStatus ? ` to ${newStatus.replace(/_/g, " ").toLowerCase()}` : ""}.`,
        requestId,
      };
  }
}

/** Notifies the Customer who owns the request. No-op for guest requests (customer_id NULL). */
export async function notifyCustomer(
  service: SupabaseClient,
  customerId: string | null | undefined,
  event: CustomerEvent,
  requestNumber: string,
  requestId: string
): Promise<void> {
  try {
    const userId = await resolveCustomerUserId(service, customerId);
    if (!userId) return;
    await notify(service, { userId }, customerNotificationInput(event, requestNumber, requestId));
  } catch (err) {
    logFailure("customer notify", err);
  }
}

/** Notifies the Waste Manager assigned to the request. */
export async function notifyCollector(
  service: SupabaseClient,
  collectorId: string | null | undefined,
  event: CollectorEvent,
  requestNumber: string,
  requestId: string,
  newStatus?: string
): Promise<void> {
  try {
    const userId = await resolveCollectorUserId(service, collectorId);
    if (!userId) return;
    await notify(service, { userId }, collectorNotificationInput(event, requestNumber, requestId, newStatus));
  } catch (err) {
    logFailure("collector notify", err);
  }
}

// ---------------------------------------------------------------------------
// New eligible request fan-out
// ---------------------------------------------------------------------------

/**
 * Two-phase eligibility for a brand-new request: Active collectors whose
 * service areas include the request's LGA (SQL), then waste-type compatibility
 * in process via isEligibleRequest, then joined to account_links for the auth
 * user ids. Fan-out is skipped entirely above the cap (see buildFanOutList).
 * Never throws.
 */
export async function notifyNewEligibleRequest(
  service: SupabaseClient,
  request: { id: string; lga: string | null; waste_type: string | null }
): Promise<void> {
  try {
    if (!request.lga || !request.waste_type) return;

    const { data: collectors, error } = await service
      .from("collectors")
      .select("id, status, service_areas, waste_types")
      .eq("status", "Active")
      .contains("service_areas", [request.lga]);
    if (error || !collectors) return;

    const candidate = {
      id: request.id,
      collector_id: null,
      status: "PENDING" as RequestStatus,
      lga: request.lga,
      waste_type: request.waste_type as WasteType,
    };
    const eligibleIds = (
      collectors as Array<{
        id: string;
        status: string | null;
        service_areas: string[] | null;
        waste_types: string[] | null;
      }>
    )
      .filter((c) => isEligibleRequest(candidate, c, []))
      .map((c) => c.id);
    if (eligibleIds.length === 0) return;

    const { data: links, error: linkError } = await service
      .from("account_links")
      .select("auth_user_id")
      .eq("role", "WASTE_MANAGER")
      .in("collector_id", eligibleIds);
    if (linkError || !links) return;

    const userIds = [
      ...new Set((links as Array<{ auth_user_id: string }>).map((l) => l.auth_user_id).filter(Boolean)),
    ];
    await notifyEligibleCollectors(service, request.id, userIds, {
      title: NEW_REQUEST_TEXT_DEFAULT.title,
      message: `A new collection request in ${request.lga} is available.`,
    });
  } catch (err) {
    logFailure("new-request fan-out", err);
  }
}
