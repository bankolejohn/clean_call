import { getWasteManagerProfile } from '@/lib/profile/loaders';
import {
  WasteManagerProfileForm,
  WasteManagerEmailSection,
} from '@/components/waste-manager/wm-profile-form';

export const dynamic = 'force-dynamic';

const STATUS_EXPLANATIONS: Record<string, string> = {
  Pending: 'Your registration is waiting for admin review. You can edit your profile, but you cannot accept requests yet.',
  Verified: 'Your business has been verified. The admin will activate your account so you can accept requests.',
  Active: 'Your account is active. You can accept collection requests that match your service areas.',
  Suspended: 'Your account is suspended. Please contact CleanCall support.',
  Rejected: 'Your registration was not approved. Please contact CleanCall support.',
};

const BADGE_TONE: Record<string, string> = {
  Active: 'border-green-300 bg-green-50 text-green-800',
  Verified: 'border-blue-300 bg-blue-50 text-blue-800',
  Pending: 'border-amber-300 bg-amber-50 text-amber-900',
  Suspended: 'border-red-300 bg-red-50 text-red-800',
  Rejected: 'border-red-300 bg-red-50 text-red-800',
};

export default async function WasteManagerProfilePage() {
  const profile = await getWasteManagerProfile();

  if (!profile) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Profile</h1>
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          We could not load your profile right now. Please refresh the page or try again shortly.
        </p>
      </div>
    );
  }

  const explanation =
    STATUS_EXPLANATIONS[profile.status] ?? 'Your account status is managed by CleanCall admins.';
  const tone = BADGE_TONE[profile.status] ?? 'border-border bg-muted text-foreground';

  return (
    <div className="min-w-0 space-y-6">
      <h1 className="text-2xl font-semibold">Profile</h1>

      <section aria-labelledby="approval-status" className="min-w-0 space-y-2 rounded-lg border p-4">
        <h2 id="approval-status" className="text-lg font-semibold">
          Approval status
        </h2>
        <span
          data-testid="status-badge"
          className={`inline-flex min-h-8 items-center rounded-full border px-3 text-sm font-medium ${tone}`}
        >
          {profile.status}
        </span>
        <p className="text-sm text-muted-foreground">{explanation}</p>
        <p className="text-xs text-muted-foreground">Only a CleanCall admin can change your status.</p>
      </section>

      <WasteManagerEmailSection email={profile.account_email} />

      <section aria-labelledby="business-details" className="min-w-0 space-y-3">
        <h2 id="business-details" className="text-lg font-semibold">
          Business details
        </h2>
        <WasteManagerProfileForm
          profile={{
            business_name: profile.business_name,
            contact_person: profile.contact_person,
            phone: profile.phone,
            business_address: profile.business_address,
            service_areas: profile.service_areas,
            waste_types: profile.waste_types,
            staff_count: profile.staff_count,
            vehicle_count: profile.vehicle_count,
            years_in_operation: profile.years_in_operation,
            cac_number: profile.cac_number,
          }}
          status={profile.status}
        />
      </section>
    </div>
  );
}
