import Link from "next/link";

import { RegisterAccount } from "@/components/auth/register-account";
import { isSelfServiceEnabled } from "@/lib/config/self-service";

export const metadata = {
  title: "Create an account - CleanCall",
  description: "Create a CleanCall customer or Waste Manager account",
};

// The switch is read from the server environment per request.
export const dynamic = "force-dynamic";

export default function RegisterAccountPage() {
  const enabled = isSelfServiceEnabled();

  return (
    <main className="mx-auto max-w-lg px-4 py-8 sm:py-12">
      <Link href="/" className="text-sm text-primary underline-offset-4 hover:underline">
        ← Back to home
      </Link>

      <div className="mb-8 mt-6 text-center">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Create your account</h1>
        <p className="mt-2 text-muted-foreground">
          Sign up as a customer or Waste Manager in Ekiti State.
        </p>
      </div>

      {enabled ? (
        <RegisterAccount />
      ) : (
        <section role="status" className="rounded-lg border border-input p-6 text-center">
          <h2 className="text-lg font-semibold">Account sign-up is not available yet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            We are still getting things ready. Please check back soon.
          </p>
        </section>
      )}

      {enabled && (
        <div className="mt-8 space-y-2 text-center text-sm text-muted-foreground">
          <p>
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-primary underline">
              Sign in
            </Link>
          </p>
          <p>
            Already registered with CleanCall?{" "}
            <Link href="/claim" className="font-medium text-primary underline">
              Activate your existing account
            </Link>
          </p>
        </div>
      )}
    </main>
  );
}
