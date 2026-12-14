import Link from 'next/link';
import { CustomerProfileForm } from '@/components/customer/customer-profile-form';
import { getCustomerProfile } from '@/lib/profile/loaders';

export default async function CustomerProfilePage() {
  const profile = await getCustomerProfile();

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-6">
        <h1 className="text-2xl font-semibold">My Profile</h1>
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-700">
          We could not load your profile right now. Please try again shortly.
        </div>
        <Link href="/customer/dashboard" className="inline-flex min-h-11 items-center text-primary underline">
          Back to dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6">
      <h1 className="text-2xl font-semibold">My Profile</h1>
      <CustomerProfileForm
        initial={{ full_name: profile.full_name, phone: profile.phone, address: profile.address, lga: profile.lga }}
        accountEmail={profile.account_email}
      />
    </div>
  );
}
