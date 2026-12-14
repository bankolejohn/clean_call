import { collectionRequestSchema } from "@/lib/validators/collection-request";
import { sanitizeRegistrationData, normalizePhone } from "@/lib/utils/sanitize";
import {
  generateRequestNumber,
  generateTrackingToken,
} from "@/lib/utils/request-id";
import { recordActivity } from "@/lib/utils/activity-log";
import type { ActivityActionType, ActivityActor } from "@/lib/utils/activity-log";
import { createServiceClient } from "@/lib/supabase/service";
import { notifyNewEligibleRequest } from "@/lib/notifications/create-notification";
import type { ActionResult } from "@/types";

/** Max attempts to regenerate request_number on a UNIQUE (23505) collision. */
const MAX_REQUEST_NUMBER_ATTEMPTS = 5;

/**
 * Reads the client-supplied request fields from FormData. Only the fields the
 * schema accepts are read: status, collector_id, internal_notes,
 * request_number, tracking_token, photo_url and customer_id are never read.
 */
export function readRequestFormFields(formData: FormData): Record<string, unknown> {
  const optional = (key: string): string | undefined => {
    const value = formData.get(key);
    return typeof value === "string" && value.length > 0 ? value : undefined;
  };

  return {
    full_name: formData.get("full_name") as string,
    phone: formData.get("phone") as string,
    email: formData.get("email") as string,
    pickup_address: formData.get("pickup_address") as string,
    lga: formData.get("lga") as string,
    waste_type: formData.get("waste_type") as string,
    estimated_quantity: formData.get("estimated_quantity") as string,
    bin_bag_count: optional("bin_bag_count"),
    preferred_pickup_date: formData.get("preferred_pickup_date") as string,
    preferred_pickup_time: formData.get("preferred_pickup_time") as string,
    additional_notes: optional("additional_notes"),
    willingness_to_pay: optional("willingness_to_pay"),
    price_range: optional("price_range"),
  };
}

export interface CreateRequestOptions {
  /**
   * Owning customer. MUST be derived server-side by the caller (e.g. from the
   * session context); `null` for guest submissions. Never taken from the client.
   */
  customerId: string | null;
  /** Authenticated actor; its columns are written to the activity log only when given. */
  actor?: ActivityActor;
  /** Activity action type. Defaults to "request_created". */
  activityAction?: ActivityActionType;
}

/**
 * Shared request-creation core: validates, sanitizes, generates identity
 * fields, forces status = 'PENDING', inserts via the service client (with
 * bounded 23505 retry) and records the activity entry.
 *
 * @param rawInput - client-supplied field values (see readRequestFormFields)
 */
export async function createRequestRecord(
  rawInput: Record<string, unknown>,
  options: CreateRequestOptions
): Promise<ActionResult> {
  const { customerId, actor, activityAction = "request_created" } = options;

  const parseResult = collectionRequestSchema.safeParse(rawInput);

  if (!parseResult.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parseResult.error.issues) {
      const field = issue.path[0] as string;
      if (!fieldErrors[field]) {
        fieldErrors[field] = issue.message;
      }
    }
    return { success: false, fieldErrors };
  }

  const sanitizedData = sanitizeRegistrationData(parseResult.data);
  const normalizedPhone = normalizePhone(sanitizedData.phone);

  const service = createServiceClient();
  const trackingToken = generateTrackingToken();

  let attempts = 0;
  let requestNumber = generateRequestNumber();

  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempts += 1;

    const { data, error } = await service
      .from("collection_requests")
      .insert({
        request_number: requestNumber,
        tracking_token: trackingToken,
        // Server-derived only: the argument, never form data.
        customer_id: customerId,
        full_name: sanitizedData.full_name,
        phone: normalizedPhone,
        email: sanitizedData.email || null,
        pickup_address: sanitizedData.pickup_address,
        lga: sanitizedData.lga,
        waste_type: sanitizedData.waste_type,
        estimated_quantity: sanitizedData.estimated_quantity,
        bin_bag_count: sanitizedData.bin_bag_count ?? null,
        preferred_pickup_date: sanitizedData.preferred_pickup_date,
        preferred_pickup_time: sanitizedData.preferred_pickup_time,
        additional_notes: sanitizedData.additional_notes || null,
        // Validated enum values from parseResult.data (not the sanitized copy)
        // so the exact strings satisfy the DB CHECK constraints.
        willingness_to_pay: parseResult.data.willingness_to_pay ?? null,
        price_range: parseResult.data.price_range ?? null,
        status: "PENDING",
      })
      .select("id, request_number, tracking_token")
      .single();

    if (!error && data) {
      await recordActivity(
        service,
        activityAction,
        `Collection request ${data.request_number} created`,
        { request_id: data.id, request_number: data.request_number },
        actor
      );

      // Best-effort fan-out to eligible Active Waste Managers (<= 50, else
      // skipped). Never throws and never changes the response below.
      await notifyNewEligibleRequest(service, {
        id: data.id,
        lga: parseResult.data.lga,
        waste_type: parseResult.data.waste_type,
      });

      return {
        success: true,
        request_number: data.request_number,
        tracking_token: data.tracking_token,
      };
    }

    if (error?.code === "23505" && attempts < MAX_REQUEST_NUMBER_ATTEMPTS) {
      requestNumber = generateRequestNumber();
      continue;
    }

    return {
      success: false,
      error: "An unexpected error occurred. Please try again.",
    };
  }
}
