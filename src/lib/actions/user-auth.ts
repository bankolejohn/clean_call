"use server";

/**
 * Task 15.8: role-aware login, logout, password recovery and email change for
 * Customers and Waste Managers (the Admin keeps `loginAdmin` in ./auth).
 *
 * Email change: handled entirely by Supabase Auth's verification flow. The
 * `account_links` row is keyed by `auth_user_id`, and `customers` / `collectors`
 * rows are never touched here. Linking by email only happens at claim time for
 * unlinked users, so after a verified change nothing links by the new (or old)
 * email afterwards.
 *
 * Passwords, tokens and codes are never logged or returned.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loginSchema } from "@/lib/validators/auth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import { MESSAGES } from "@/lib/constants/messages";
import { getSessionContext } from "@/lib/auth/session-context";
import { getHomeForRole } from "@/lib/auth/home";
import {
  checkRateLimitByKey,
  getClientAddress,
  incrementFailedAttemptsByKey,
  resetAttemptsByKey,
  selfServiceLoginKey,
} from "@/lib/auth/rate-limit";
import { recordActivity } from "@/lib/utils/activity-log";
import type { ActionResult as BaseResult } from "@/types";

export type ActionResult = BaseResult & { message?: string; redirectTo?: string };

const LOGIN_ROUTE = "/login";
const emailSchema = loginSchema.shape.email;
const passwordSchema = loginSchema.shape.password;

const GENERIC_LOGIN_FAILURE: ActionResult = {
  success: false,
  error: MESSAGES.LOGIN_INVALID_CREDENTIALS,
};
const RATE_LIMITED: ActionResult = { success: false, error: MESSAGES.AUTH_RATE_LIMITED };

const loginAddressKey = (address: string) => `login:ip:${address.trim().toLowerCase()}`;
const recoveryEmailKey = (email: string) => `recovery:${email.trim().toLowerCase()}`;
const recoveryAddressKey = (address: string) => `recovery:ip:${address.trim().toLowerCase()}`;

async function allowedAll(keys: string[], service: ReturnType<typeof createServiceClient>) {
  const results = await Promise.all(keys.map((k) => checkRateLimitByKey(k, service)));
  return results.every((r) => r.allowed);
}

async function origin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Signs a Customer / Waste Manager (or Admin) in and redirects by verified role.
 * Every credential failure returns the same message. The Self_Service_Switch
 * blocks only non-admin sign-in.
 */
export async function loginUser(formData: FormData): Promise<ActionResult> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return GENERIC_LOGIN_FAILURE;

  const { email, password } = parsed.data;
  const service = createServiceClient();
  const address = getClientAddress(await headers());
  const keys = [selfServiceLoginKey(email), loginAddressKey(address)];

  if (!(await allowedAll(keys, service))) return RATE_LIMITED;

  const fail = async (): Promise<ActionResult> => {
    await Promise.all(keys.map((k) => incrementFailedAttemptsByKey(k, service)));
    return GENERIC_LOGIN_FAILURE;
  };

  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });

  if (authError) {
    if (authError.status && authError.status >= 500) {
      return { success: false, error: MESSAGES.AUTH_SERVICE_UNAVAILABLE };
    }
    return fail();
  }

  if (!data?.user?.email_confirmed_at) {
    await supabase.auth.signOut();
    return fail();
  }

  const ctx = await getSessionContext();
  if (!ctx) {
    await supabase.auth.signOut();
    return fail();
  }

  // The switch applies to customer / waste-manager sign-in only, never ADMIN.
  if (ctx.role !== "ADMIN") {
    const blocked = guardSelfServiceAction();
    if (blocked) {
      await supabase.auth.signOut();
      return blocked;
    }
  }

  await Promise.all([resetAttemptsByKey(keys[0], service), resetAttemptsByKey(keys[1], service)]);

  if (ctx.role === "CUSTOMER") {
    await recordActivity(service, "customer_login", "Customer signed in", {}, {
      actorUserId: ctx.userId,
      actorRole: "CUSTOMER",
    });
  } else if (ctx.role === "WASTE_MANAGER") {
    await recordActivity(service, "waste_manager_login", "Waste manager signed in", {}, {
      actorUserId: ctx.userId,
      actorRole: "WASTE_MANAGER",
    });
  }

  redirect(getHomeForRole(ctx.role));
}

/** Ends the session and returns to the shared login page. */
export async function logoutUser(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(LOGIN_ROUTE);
}

/**
 * Sends a recovery email when possible. The response is the same for any
 * email, including invalid, unknown, rate-limited, and provider-error cases.
 */
export async function requestPasswordRecovery(email: string): Promise<ActionResult> {
  const respond = (): ActionResult => ({ success: true, message: MESSAGES.RECOVERY_GENERIC });

  const parsed = emailSchema.safeParse(typeof email === "string" ? email : "");
  if (!parsed.success) return respond();

  const service = createServiceClient();
  const address = getClientAddress(await headers());
  const keys = [recoveryEmailKey(parsed.data), recoveryAddressKey(address)];
  if (!(await allowedAll(keys, service))) return respond();
  // Count every request so the endpoint cannot be used to flood an inbox.
  await Promise.all(keys.map((k) => incrementFailedAttemptsByKey(k, service)));

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${await origin()}/auth/callback?type=recovery`,
    });
    if (error) console.error("Password recovery request failed:", error.status ?? "error");
  } catch {
    console.error("Password recovery request failed");
  }
  return respond();
}

/** Sets a new password for the signed-in (recovery) session. */
export async function updatePassword(newPassword: string): Promise<ActionResult> {
  const parsed = passwordSchema.safeParse(typeof newPassword === "string" ? newPassword : "");
  if (!parsed.success) {
    return {
      success: false,
      fieldErrors: { password: parsed.error.issues[0]?.message ?? "Invalid password" },
    };
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data?.user) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  const ctx = await getSessionContext();
  return { success: true, redirectTo: getHomeForRole(ctx?.role) };
}

/**
 * Starts the Supabase Auth email-change verification flow. Only auth.users is
 * affected, and only after the user confirms. Same response whether or not the
 * address is already in use.
 */
export async function requestEmailChange(newEmail: string): Promise<ActionResult> {
  const parsed = z.string().pipe(emailSchema).safeParse(typeof newEmail === "string" ? newEmail.trim() : "");
  if (!parsed.success) {
    return { success: false, fieldErrors: { email: parsed.error.issues[0]?.message ?? "Invalid email" } };
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data?.user) return { success: false, error: MESSAGES.GENERIC_MUTATION_FAILED };

  try {
    const { error } = await supabase.auth.updateUser(
      { email: parsed.data },
      { emailRedirectTo: `${await origin()}/auth/callback` }
    );
    if (error) console.error("Email change request failed:", error.status ?? "error");
  } catch {
    console.error("Email change request failed");
  }
  return { success: true, message: MESSAGES.EMAIL_CHANGE_GENERIC };
}
