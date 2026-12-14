/**
 * Phase 4 user-facing messages. Each string is defined exactly once here
 * and must never be retyped at a call site.
 */
export const MESSAGES = {
  REQUEST_UNAVAILABLE: 'This request is no longer available.',
  REQUEST_FORBIDDEN: "You don't have permission to access this request.",
  WASTE_MANAGER_NOT_APPROVED:
    'Your Waste Manager account must be approved before you can accept collection requests.',
  REQUEST_NOT_CANCELLABLE: 'This request can no longer be cancelled.',
  CLAIM_CODE_INVALID: 'This claim code is invalid or has expired.',
  REQUEST_UPDATE_FAILED: "We couldn't update the request. Please try again.",
  GENERIC_MUTATION_FAILED: "We couldn't complete that action. Please try again.",
  VERIFY_EMAIL_BEFORE_CLAIM: 'Please verify your email before claiming an account.',
  CONTACT_ADMIN_ACTIVATE: 'Please contact the Admin to activate your account.',
  CONTACT_ADMIN_REQUEST: 'Please contact the Admin about this request.',

  // Generic messages that never reveal whether an account or record exists.
  CLAIM_NO_MATCH:
    "We couldn't find a matching account. Please contact the Admin to activate your account.",
  REGISTRATION_GENERIC:
    'If this email can be registered, we have sent a verification link. Please check your email.',
  RECOVERY_GENERIC:
    'If an account exists for this email, we have sent password recovery instructions.',
  EMAIL_CHANGE_GENERIC:
    'If this email can be used, we have sent a confirmation link to it. Your email changes after you confirm.',
  AUTH_RATE_LIMITED: 'Too many attempts. Please try again later.',
  // Profile updates. The phone message never reveals another record exists.
  PROFILE_PHONE_UNAVAILABLE:
    "We couldn't use that phone number. Please check it or try a different one.",
  PROFILE_UPDATED: 'Your profile has been updated.',
  LOGIN_INVALID_CREDENTIALS: 'Invalid credentials. Please try again.',
  AUTH_SERVICE_UNAVAILABLE:
    'The authentication service is temporarily unavailable. Please try again later.',
} as const;

export type MessageKey = keyof typeof MESSAGES;
