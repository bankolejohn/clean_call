import Link from "next/link";
import { isSelfServiceEnabled } from "@/lib/config/self-service";
import { ForgotPasswordForm } from "@/components/auth/recovery-forms";
import { AuthPageShell, authLinkClass } from "@/components/auth/auth-page-shell";

export const metadata = {
  title: "Forgot password | CleanCall",
  description: "Request a link to reset your CleanCall password",
};
export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  const enabled = isSelfServiceEnabled();
  return (
    <AuthPageShell
      subtitle="Reset your password"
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
      {enabled ? (
        <>
          <p className="text-sm text-muted-foreground">
            Enter your email and we will send you a link to choose a new password.
          </p>
          <ForgotPasswordForm />
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Customer and Waste Manager accounts are not available yet.
        </p>
      )}
    </AuthPageShell>
  );
}
