/**
 * Phase 4 authentication and self-service constants.
 */

/** Application roles. ADMIN is derived from app_metadata, never from account_links. */
export const ROLES = ['ADMIN', 'CUSTOMER', 'WASTE_MANAGER'] as const;

export type Role = (typeof ROLES)[number];

/** Claim_Code lifetime in hours (Requirement 2.9). */
export const CLAIM_CODE_TTL_HOURS = 72;

/** Maximum number of Waste_Managers notified when a request becomes available. */
export const NOTIFICATION_FANOUT_CAP = 50;

/** Name of the environment variable that enables registration and claim pages. Default: off. */
export const SELF_SERVICE_SWITCH_ENV_VAR = 'SELF_SERVICE_ENABLED';

/** Default value of the Self_Service_Switch when the env var is unset. */
export const SELF_SERVICE_SWITCH_DEFAULT = false;

/** In-app Notification types. */
export const NOTIFICATION_TYPES = [
  'request_accepted',
  'request_en_route',
  'request_completed',
  'request_cancelled',
  'new_eligible_request',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
