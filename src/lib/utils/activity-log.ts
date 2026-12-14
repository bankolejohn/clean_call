/**
 * Activity log helper.
 *
 * Server-side helper that appends an entry to the `activity_log` table so that
 * status changes, approvals, suspensions, logins, and exports all record
 * through a single code path (Requirement 14).
 *
 * Authorization note: the `activity_log` INSERT policy permits **`service_role`
 * only**. This helper takes whatever Supabase client is passed in — it does NOT
 * create its own — and the CALLER is responsible for passing a server-side
 * client with service-role privileges. Keeping writes on the service role means
 * the RLS policy, not the caller, is the single source of truth for who may
 * append to the audit log (see Requirement 16.5).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/types";

/**
 * The set of recognized activity event types. `action_type` is stored as plain
 * TEXT in the database (not a DB enum) so future event types can be added
 * without a schema change (Requirement 19.3).
 */
export type ActivityActionType =
  // Phase 2 (unchanged)
  | "admin_login"
  | "customer_status_change"
  | "provider_approval"
  | "provider_suspension"
  | "provider_status_change"
  | "data_export"
  // Phase 3 (new)
  | "request_created"
  | "request_reviewed"
  | "request_assigned"
  | "request_accepted"
  | "request_status_change"
  | "request_en_route"
  | "request_completed"
  | "request_cancelled"
  | "request_disputed"
  // Phase 4 (new)
  | "customer_account_activated"
  | "waste_manager_account_activated"
  | "claim_rejected"
  | "claim_code_issued"
  | "customer_login"
  | "waste_manager_login"
  | "profile_updated"
  | "request_created_by_customer"
  | "request_cancelled_by_customer"
  | "request_accepted_by_waste_manager"
  | "request_declined_by_waste_manager";

/** Authenticated actor attributed to an activity entry (Requirement 22.2). */
export interface ActivityActor {
  actorUserId: string;
  actorRole: Role;
}

/**
 * Records a single activity entry. Best-effort only: logging must NEVER fail the
 * primary operation (a status change, approval, or export). Both failure modes
 * are swallowed here and only reported server-side:
 *   1. A thrown exception (network / unexpected error).
 *   2. A returned `{ error }` object — Supabase's query builder resolves with an
 *      error object rather than throwing on most failures.
 *
 * @param client - a service-role Supabase client supplied by the caller
 * @param actionType - the recognized activity event type
 * @param description - human-readable summary of what happened
 * @param metadata - optional structured context (entity ids, new status, etc.)
 * @param actor - optional authenticated actor. The `actor_user_id` and
 *   `actor_role` columns are written ONLY when provided, so calls without it
 *   produce the same insert payload as before and work before migration 004.
 *   Never put passwords, tokens, claim codes, or tracking tokens in
 *   `description` or `metadata`.
 */
export async function recordActivity(
  client: SupabaseClient,
  actionType: ActivityActionType,
  description: string,
  metadata: Record<string, unknown> = {},
  actor?: ActivityActor
): Promise<void> {
  try {
    const row: Record<string, unknown> = {
      action_type: actionType,
      description,
      metadata,
    };
    if (actor) {
      row.actor_user_id = actor.actorUserId;
      row.actor_role = actor.actorRole;
    }

    const { error } = await client.from("activity_log").insert(row);

    // Supabase returns { error } rather than throwing — handle it without rethrowing.
    if (error) {
      console.error("Failed to record activity:", error);
    }
  } catch (err) {
    // Best-effort: activity logging must never fail the primary operation.
    console.error("Failed to record activity:", err);
  }
}
