import Link from "next/link";
import { logoutUser } from "@/lib/actions/user-auth";
import { Button } from "@/components/ui/button";
import { AuthPageShell, authLinkClass } from "@/components/auth/auth-page-shell";

export const metadata = {
  title: "Finish setting up | CleanCall",
  description: "Complete your CleanCall registration",
};
export const dynamic = "force-dynamic";

export default function NoRolePage() {
  return (
    <AuthPageShell
      subtitle="Your account is not set up yet"
      footer={
        <p>
          <Link href="/" className={authLinkClass}>
            Back to home
          </Link>
        </p>
      }
    >
      <p className="text-sm">
        You are signed in, but your account is not linked to a Customer or Waste Manager profile
        yet. Complete your registration, or activate an account you already have with us.
      </p>
      <div className="space-y-3 text-center text-sm">
        <p>
          <Link href="/register/account" className={authLinkClass}>
            Complete registration
          </Link>
        </p>
        <p>
          <Link href="/claim" className={authLinkClass}>
            Activate your existing account
          </Link>
        </p>
      </div>
      <form action={logoutUser}>
        <Button type="submit" variant="outline" className="w-full">
          Log out
        </Button>
      </form>
    </AuthPageShell>
  );
}
