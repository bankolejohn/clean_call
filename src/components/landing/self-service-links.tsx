import Link from "next/link";
import { isSelfServiceEnabled } from "@/lib/config/self-service";

const linkClass = "transition-colors hover:text-foreground hover:underline";

/**
 * Quiet Sign in / Create account links. Server component: renders nothing
 * while the Self_Service_Switch is off, so no dead links are shown.
 */
export function FooterSelfServiceLinks() {
  if (!isSelfServiceEnabled()) return null;
  return (
    <p className="mt-2 text-xs text-muted-foreground/70">
      <Link href="/login" className={linkClass}>
        Sign in
      </Link>
      <span aria-hidden="true"> · </span>
      <Link href="/register/account" className={linkClass}>
        Create account
      </Link>
    </p>
  );
}

/** Subtle hero/CTA entry for returning users (switch-gated). */
export function HeroSignInHint() {
  if (!isSelfServiceEnabled()) return null;
  return (
    <p className="mt-6 text-sm text-primary-foreground/80">
      Already have an account?{" "}
      <Link
        href="/login"
        className="underline underline-offset-2 hover:text-primary-foreground"
      >
        Sign in
      </Link>
    </p>
  );
}
