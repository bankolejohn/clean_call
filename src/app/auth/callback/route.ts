/**
 * Task 15.7: auth callback for email-verification links.
 *
 * Exchanges the verification code (PKCE) or token hash for a session, then
 * runs completeRegistration() and redirects by the result. Redirect targets
 * are fixed internal paths; no caller-supplied `next` is honored.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { guardSelfServiceAction } from "@/lib/config/self-service";
import {
  completeRegistration,
  LOGIN_ROUTE,
} from "@/lib/actions/complete-registration";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const to = (path: string) => NextResponse.redirect(new URL(path, origin));

  if (guardSelfServiceAction()) return to(LOGIN_ROUTE);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const supabase = await createClient();
  let verified = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    verified = !error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    verified = !error;
  }
  if (!verified) return to(`${LOGIN_ROUTE}?error=verification`);

  if (type === "recovery") return to("/reset-password");

  const result = await completeRegistration();
  return to(result.redirectTo);
}
