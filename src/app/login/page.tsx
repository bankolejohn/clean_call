import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session-context";
import { getHomeForRole } from "@/lib/auth/home";
import { isSelfServiceEnabled } from "@/lib/config/self-service";
import { LoginForm, LoginNotices } from "@/components/auth/login-form";

export const metadata = {
  title: "Sign in | CleanCall",
  description: "Sign in to your CleanCall account",
};

export const dynamic = "force-dynamic";

const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

export default async function LoginPage() {
  const enabled = isSelfServiceEnabled();
  const ctx = await getSessionContext();

  // Already signed in with a role: go to that role's home (never back here).
  // With the switch off only the Admin is sent on, so a portal user is not bounced.
  if (ctx?.role && (enabled || ctx.role === "ADMIN")) {
    redirect(getHomeForRole(ctx.role));
  }
  const signedInNoRole = !!ctx && !ctx.role;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-bold tracking-tight">CleanCall</h1>
          <p className="text-sm text-muted-foreground">Sign in to your account</p>
        </div>

        <div className="space-y-5 rounded-lg border bg-card p-6 shadow-sm">
          {!enabled ? (
            <p role="status" className="text-sm text-muted-foreground">
              Customer and Waste Manager accounts are not available yet.
            </p>
          ) : (
            <>
              {signedInNoRole && (
                <p role="status" className="rounded-md border bg-muted p-3 text-sm">
                  You are signed in, but your account is not linked yet.{" "}
                  <Link href="/claim" className={linkClass}>
                    Activate your existing account
                  </Link>
                </p>
              )}
              <Suspense fallback={null}>
                <LoginNotices />
              </Suspense>
              <LoginForm />
              <div className="space-y-2 text-center text-sm">
                <p>
                  <Link href="/forgot-password" className={linkClass}>
                    Forgot password?
                  </Link>
                </p>
                <p>
                  New here?{" "}
                  <Link href="/register/account" className={linkClass}>
                    Create account
                  </Link>
                </p>
                <p>
                  <Link href="/claim" className={linkClass}>
                    Activate your existing account
                  </Link>
                </p>
              </div>
            </>
          )}
        </div>

        <div className="space-y-2 text-center text-sm text-muted-foreground">
          <p>
            <Link href="/" className={linkClass}>
              Back to home
            </Link>
          </p>
          <p>
            <Link href="/admin/login" className="text-xs underline-offset-4 hover:underline">
              Admin sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
