/**
 * Task 15.7: deferred record creation after email verification.
 *
 * Server-only module (deliberately NOT a "use server" file, so it is not
 * exposed as a client-invokable action). It is called by the auth callback
 * route once the Auth_User's email is verified.
 *
 * Trust model: the profile fields carried in user_metadata are UNTRUSTED
 * input. They are re-validated here with the Phase 1 Zod schemas. The
 * `intended_role` value only chooses which table to create a record in and
 * must be exactly CUSTOMER or WASTE_MANAGER; ADMIN is never derivable here.
 * The account email always comes from the verified Auth_User, never metadata.
 *
 * Requirements: 3.1-3.7, 4.1-4.4, 2.18, 1.9.
 */
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import { MESSAGES } from "@/lib/constants/messages";
import { customerRegistrationSchema } from "@/lib/validators/customer";
import { collectorRegistrationSchema } from "@/lib/validators/collector";
import { sanitizeRegistrationData, normalizePhone } from "@/lib/utils/sanitize";
import { recordActivity } from "@/lib/utils/activity-log";

export const CUSTOMER_HOME = "/customer/dashboard";
export const WASTE_MANAGER_HOME = "/waste-manager/dashboard";
export const CLAIM_ROUTE = "/claim";
export const LOGIN_ROUTE = "/login";

export type RegistrationRole = "CUSTOMER" | "WASTE_MANAGER";

export interface CompleteRegistrationResult {
  success: boolean;
  /** Where the caller should send the user. */
  redirectTo: string;
  /** Generic, non-revealing message (only on failure / claim routing). */
  error?: string;
}

function homeFor(role: RegistrationRole): string {
  return role === "CUSTOMER" ? CUSTOMER_HOME : WASTE_MANAGER_HOME;
}

const claimRedirect = (): CompleteRegistrationResult => ({
  success: false,
  redirectTo: CLAIM_ROUTE,
  error: MESSAGES.CONTACT_ADMIN_ACTIVATE,
});

const failure = (): CompleteRegistrationResult => ({
  success: false,
  redirectTo: LOGIN_ROUTE,
  error: MESSAGES.GENERIC_MUTATION_FAILED,
});

/** Escapes LIKE wildcards so an email is matched literally (case-insensitive). */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

type Service = ReturnType<typeof createServiceClient>;

async function legacyCustomerExists(
  service: Service,
  phone: string,
  email: string
): Promise<boolean> {
  const byPhone = await service
    .from("customers")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();
  if (byPhone.data) return true;
  const byEmail = await service
    .from("customers")
    .select("id")
    .ilike("email", escapeLike(email))
    .limit(1)
    .maybeSingle();
  return Boolean(byEmail.data);
}

async function legacyCollectorExists(
  service: Service,
  email: string
): Promise<boolean> {
  const byEmail = await service
    .from("collectors")
    .select("id")
    .ilike("email", escapeLike(email))
    .limit(1)
    .maybeSingle();
  return Boolean(byEmail.data);
}

/**
 * Completes registration for the currently signed-in, email-verified user.
 * Idempotent: a user that already has an account_links row is routed to
 * their dashboard without any write.
 */
export async function completeRegistration(): Promise<CompleteRegistrationResult> {
  const blocked = guardSelfServiceAction();
  if (blocked) return { success: false, redirectTo: LOGIN_ROUTE, error: blocked.error };

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData?.user;
  if (!user) return failure();

  // An unverified email can never complete registration.
  if (!user.email_confirmed_at || !user.email) {
    return { success: false, redirectTo: LOGIN_ROUTE, error: MESSAGES.VERIFY_EMAIL_BEFORE_CLAIM };
  }

  const service = createServiceClient();

  // Idempotency: an existing link means registration is already complete.
  const { data: existingLink } = await service
    .from("account_links")
    .select("role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (existingLink) {
    const role = existingLink.role as string;
    if (role === "CUSTOMER" || role === "WASTE_MANAGER") {
      return { success: true, redirectTo: homeFor(role) };
    }
    return failure();
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const intended = meta.intended_role;
  // Only an intent to choose a table; anything but these two values is rejected.
  if (intended !== "CUSTOMER" && intended !== "WASTE_MANAGER") return failure();

  const email = user.email.trim().toLowerCase();

  if (intended === "CUSTOMER") {
    const parsed = customerRegistrationSchema.safeParse({ ...meta, email });
    if (!parsed.success) return failure();
    const data = sanitizeRegistrationData(parsed.data);
    const phone = normalizePhone(data.phone);

    if (await legacyCustomerExists(service, phone, email)) return claimRedirect();

    const { data: created, error } = await service
      .from("customers")
      .insert({
        full_name: data.full_name,
        phone,
        email,
        address: data.address,
        lga: data.lga,
        category: data.category,
        disposal_method: data.disposal_method,
        collection_frequency: data.collection_frequency,
        willingness_to_pay: parsed.data.willingness_to_pay ?? null,
        preferred_price_range: parsed.data.preferred_price_range ?? null,
        has_existing_collection: parsed.data.has_existing_collection ?? null,
        satisfaction_with_existing: parsed.data.satisfaction_with_existing ?? null,
        status: "New",
      })
      .select("id")
      .single();
    if (error || !created) {
      if (error?.code === "23505") return claimRedirect();
      return failure();
    }

    const linkError = await insertLink(service, {
      auth_user_id: user.id,
      role: "CUSTOMER",
      customer_id: created.id,
      collector_id: null,
    });
    if (linkError) {
      await service.from("customers").delete().eq("id", created.id);
      return linkError === "duplicate" ? racedLinkResult(service, user.id) : failure();
    }

    await recordActivity(
      service,
      "customer_account_activated",
      "Customer account activated through self-service registration",
      { customer_id: created.id },
      { actorUserId: user.id, actorRole: "CUSTOMER" }
    );
    return { success: true, redirectTo: CUSTOMER_HOME };
  }

  // WASTE_MANAGER
  const parsed = collectorRegistrationSchema.safeParse({ ...meta, email });
  if (!parsed.success) return failure();
  const data = sanitizeRegistrationData(parsed.data);
  const phone = normalizePhone(data.phone);

  if (await legacyCollectorExists(service, email)) return claimRedirect();

  const { data: created, error } = await service
    .from("collectors")
    .insert({
      business_name: data.business_name,
      contact_person: data.contact_person,
      phone,
      email,
      business_address: data.business_address,
      service_areas: data.service_areas,
      waste_types: data.waste_types,
      staff_count: data.staff_count,
      vehicle_count: data.vehicle_count,
      years_in_operation: data.years_in_operation,
      cac_number: data.cac_number || null,
      wants_more_customers: parsed.data.wants_more_customers ?? null,
      // Never anything but Pending at self-registration, regardless of input.
      status: "Pending",
    })
    .select("id")
    .single();
  if (error || !created) {
    if (error?.code === "23505") return claimRedirect();
    return failure();
  }

  const linkError = await insertLink(service, {
    auth_user_id: user.id,
    role: "WASTE_MANAGER",
    customer_id: null,
    collector_id: created.id,
  });
  if (linkError) {
    await service.from("collectors").delete().eq("id", created.id);
    return linkError === "duplicate" ? racedLinkResult(service, user.id) : failure();
  }

  await recordActivity(
    service,
    "waste_manager_account_activated",
    "Waste Manager account activated through self-service registration",
    { collector_id: created.id },
    { actorUserId: user.id, actorRole: "WASTE_MANAGER" }
  );
  return { success: true, redirectTo: WASTE_MANAGER_HOME };
}

async function insertLink(
  service: Service,
  row: {
    auth_user_id: string;
    role: RegistrationRole;
    customer_id: string | null;
    collector_id: string | null;
  }
): Promise<null | "duplicate" | "error"> {
  const { error } = await service.from("account_links").insert(row);
  if (!error) return null;
  return error.code === "23505" ? "duplicate" : "error";
}

/** A concurrent completion won the race: report the existing link's home. */
async function racedLinkResult(
  service: Service,
  userId: string
): Promise<CompleteRegistrationResult> {
  const { data } = await service
    .from("account_links")
    .select("role")
    .eq("auth_user_id", userId)
    .maybeSingle();
  if (data?.role === "CUSTOMER" || data?.role === "WASTE_MANAGER") {
    return { success: true, redirectTo: homeFor(data.role) };
  }
  return failure();
}
