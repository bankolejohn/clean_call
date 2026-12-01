"use server";

/**
 * Task 15.7: self-service sign-up for customers and Waste Managers.
 *
 * Creates ONLY the Supabase Auth user (Supabase handles the password). No
 * customers/collectors row exists until the email is verified and
 * completeRegistration() runs. The validated profile fields travel in
 * user_metadata purely as untrusted input to be re-validated later.
 * The response is identical whether or not the email already exists.
 *
 * Requirements: 3.1-3.7, 4.1-4.4, 28, 31.
 */
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import { MESSAGES } from "@/lib/constants/messages";
import {
  checkRateLimitByKey,
  incrementFailedAttemptsByKey,
  getClientAddress,
  CLAIM_RATE_LIMIT_MESSAGE,
} from "@/lib/auth/rate-limit";
import { customerRegistrationSchema } from "@/lib/validators/customer";
import { collectorRegistrationSchema } from "@/lib/validators/collector";
import { loginSchema } from "@/lib/validators/auth";
import { sanitizeRegistrationData, normalizePhone } from "@/lib/utils/sanitize";
import type { ActionResult } from "@/types";

type IntendedRole = "CUSTOMER" | "WASTE_MANAGER";

function signUpAddressKey(address: string): string {
  return `signup:ip:${address.trim().toLowerCase()}`;
}

function optionalString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function toFieldErrors(
  issues: ReadonlyArray<{ path: (string | number)[]; message: string }>
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join(".");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

async function callbackUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return `${configured.replace(/\/$/, "")}/auth/callback`;
  const h = await headers();
  const origin =
    h.get("origin") ??
    (h.get("host") ? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}` : "");
  return `${origin}/auth/callback`;
}

async function signUp(
  intendedRole: IntendedRole,
  email: string,
  password: string,
  profile: Record<string, unknown>
): Promise<ActionResult> {
  const service = createServiceClient();
  const h = await headers();
  const key = signUpAddressKey(getClientAddress(h));
  const limit = await checkRateLimitByKey(key, service);
  if (!limit.allowed) return { success: false, error: CLAIM_RATE_LIMIT_MESSAGE };
  // Every attempt counts, so the limiter bounds sign-up volume per address.
  await incrementFailedAttemptsByKey(key, service);

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: await callbackUrl(),
      // Untrusted inputs only; intended_role merely selects the table to
      // create in at completion and never grants a role.
      data: { ...profile, intended_role: intendedRole },
    },
  });

  if (error && typeof error.status === "number" && error.status >= 500) {
    return { success: false, error: MESSAGES.AUTH_SERVICE_UNAVAILABLE };
  }
  if (error) console.error("Sign-up error:", error.code ?? error.message);

  // One generic response whether or not the email already exists.
  return { success: true, error: MESSAGES.REGISTRATION_GENERIC };
}

function readCredentials(formData: FormData, email: string) {
  return loginSchema.safeParse({
    email,
    password: (formData.get("password") as string) ?? "",
  });
}

export async function signUpCustomer(formData: FormData): Promise<ActionResult> {
  const blocked = guardSelfServiceAction();
  if (blocked) return blocked;

  const rawData = {
    full_name: (formData.get("full_name") as string) ?? "",
    phone: (formData.get("phone") as string) ?? "",
    email: (formData.get("email") as string) ?? "",
    address: (formData.get("address") as string) ?? "",
    lga: (formData.get("lga") as string) ?? "",
    category: (formData.get("category") as string) ?? "",
    disposal_method: (formData.get("disposal_method") as string) ?? "",
    collection_frequency: (formData.get("collection_frequency") as string) ?? "",
    willingness_to_pay: optionalString(formData, "willingness_to_pay"),
    preferred_price_range: optionalString(formData, "preferred_price_range"),
    has_existing_collection: optionalString(formData, "has_existing_collection"),
    satisfaction_with_existing: optionalString(formData, "satisfaction_with_existing"),
  };

  const parsed = customerRegistrationSchema.safeParse(rawData);
  const fieldErrors: Record<string, string> = parsed.success
    ? {}
    : toFieldErrors(parsed.error.issues);
  // Account email is mandatory for self-service (optional in the Phase 1 schema).
  if (!rawData.email) fieldErrors.email = "Email is required";
  const creds = readCredentials(formData, rawData.email);
  if (!creds.success) Object.assign(fieldErrors, toFieldErrors(creds.error.issues));
  if (Object.keys(fieldErrors).length > 0 || !parsed.success || !creds.success) {
    return { success: false, fieldErrors };
  }

  const data = sanitizeRegistrationData(parsed.data);
  const email = creds.data.email.trim().toLowerCase();
  // Strip undefined values: user_metadata is JSON.
  const profile = JSON.parse(
    JSON.stringify({ ...parsed.data, ...data, phone: normalizePhone(data.phone), email })
  ) as Record<string, unknown>;

  return signUp("CUSTOMER", email, creds.data.password, profile);
}

export async function signUpWasteManager(formData: FormData): Promise<ActionResult> {
  const blocked = guardSelfServiceAction();
  if (blocked) return blocked;

  const rawData = {
    business_name: (formData.get("business_name") as string) || "",
    contact_person: (formData.get("contact_person") as string) || "",
    phone: (formData.get("phone") as string) || "",
    email: (formData.get("email") as string) || "",
    business_address: (formData.get("business_address") as string) || "",
    staff_count: Number(formData.get("staff_count")),
    vehicle_count: Number(formData.get("vehicle_count")),
    years_in_operation: Number(formData.get("years_in_operation")),
    cac_number: (formData.get("cac_number") as string) || "",
    service_areas: formData.getAll("service_areas") as string[],
    waste_types: formData.getAll("waste_types") as string[],
    wants_more_customers: optionalString(formData, "wants_more_customers"),
  };

  const parsed = collectorRegistrationSchema.safeParse(rawData);
  const fieldErrors: Record<string, string> = parsed.success
    ? {}
    : toFieldErrors(parsed.error.issues);
  const creds = readCredentials(formData, rawData.email);
  if (!creds.success) Object.assign(fieldErrors, toFieldErrors(creds.error.issues));
  if (Object.keys(fieldErrors).length > 0 || !parsed.success || !creds.success) {
    return { success: false, fieldErrors };
  }

  const data = sanitizeRegistrationData(parsed.data);
  const email = creds.data.email.trim().toLowerCase();
  const profile = JSON.parse(
    JSON.stringify({ ...parsed.data, ...data, phone: normalizePhone(data.phone), email })
  ) as Record<string, unknown>;

  return signUp("WASTE_MANAGER", email, creds.data.password, profile);
}
