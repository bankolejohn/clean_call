import Link from "next/link";
import { CustomerRequestForm } from "@/components/customer/customer-request-form";
import { getCustomerPrefill } from "@/lib/customer/prefill";

export const metadata = {
  title: "Request a Pickup - CleanCall",
};

export default async function CustomerRequestPickupPage() {
  const prefill = await getCustomerPrefill();
  return (
    <div className="mx-auto max-w-lg px-4 py-6">
      <div className="mb-4">
        <Link
          href="/customer/dashboard"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline"
        >
          &larr; Back to dashboard
        </Link>
      </div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Request a Pickup</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your details are filled in from your profile. You can change them for
          this request without changing your profile.
        </p>
      </div>
      <CustomerRequestForm prefill={prefill} />
    </div>
  );
}
