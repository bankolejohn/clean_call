import Link from "next/link";
import { getSessionContext } from "@/lib/auth/session-context";
import { isSelfServiceEnabled } from "@/lib/config/self-service";
import { ResetPasswordForm } from "@/components/auth/recovery-forms";
import { AuthPageShell, authLinkClass } from "@/components/auth/auth-page-shell";

export const metadata = {
  title: "Set a new password | CleanCall",
  description: "Choose a new password for your CleanCall account",
};
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
  const enabled = isSelfServiceEnabled();
  // The auth callback establishes a recovery session before sending users here.
  const ctx = enabled ? await getSessionContext() : null;

  let body;
  if (!enabled) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Customer and Waste Manager accounts are not available yet.
      </p>
    );
  } else if (!ctx) {
    body = (
      <div role="status" className="space-y-3 text-sm">
        <p className="font-medium">This link is invalid or has expired.</p>
        <p className="text-muted-foreground">Please request a new password reset link.</p>
        <p>
          <Link href="/forgot-password" className={authLinkClass}>
            Request a new link
          </Link>
        </p>
      </div>
    );
  } else {
    body = <ResetPasswordForm />;
  }

  return (
    <AuthPageShell
      subtitle="Choose a new password"
      footer={
        <>
          <p>
            <Link href="/login" className={authLinkClass}>
              Back to login
            </Link>
          </p>
          <p>
            <Link href="/" className={authLinkClass}>
              Back to home
            </Link>
          </p>
        </>
      }
    >
      {body}
    </AuthPageShell>
  );
}
