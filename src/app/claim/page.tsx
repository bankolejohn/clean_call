import { createClient } from "@/lib/supabase/server";
import { isSelfServiceEnabled } from "@/lib/config/self-service";
import { ClaimFlow, type ClaimAccess } from "@/components/auth/claim-flow";

export const metadata = {
  title: "Claim your account - CleanCall",
  description: "Link your sign-in to your existing CleanCall record",
};

// Depends on the signed-in user and the runtime switch value.
export const dynamic = "force-dynamic";

async function resolveAccess(): Promise<ClaimAccess> {
  if (!isSelfServiceEnabled()) return "unavailable";
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data?.user;
  if (!user) return "signed-out";
  if (!user.email_confirmed_at) return "unverified";
  return "ready";
}

export default async function ClaimPage() {
  const access = await resolveAccess();
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10 sm:py-12">
      <ClaimFlow access={access} />
    </main>
  );
}
