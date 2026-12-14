'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { EKITI_LGAS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { updateCustomerProfile } from '@/lib/actions/update-profile';
import { requestEmailChange } from '@/lib/actions/user-auth';

export interface CustomerProfileInitial {
  full_name: string;
  phone: string;
  address: string;
  lga: string;
}

const SELECT_CLASS =
  'flex h-11 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 md:text-sm';
const TEXTAREA_CLASS =
  'flex w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 md:text-sm';

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-red-600">
      {message}
    </p>
  );
}

/** Editable fields are full_name, phone, address and lga only. The account email is read-only. */
export function CustomerProfileForm({
  initial,
  accountEmail,
}: {
  initial: CustomerProfileInitial;
  accountEmail: string | null;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [rootError, setRootError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const [changingEmail, setChangingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [emailPending, startEmailTransition] = useTransition();

  const set = (k: keyof CustomerProfileInitial) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setRootError(null);
    setFieldErrors({});
    const formData = new FormData();
    formData.append('full_name', values.full_name);
    formData.append('phone', values.phone);
    formData.append('address', values.address);
    formData.append('lga', values.lga);
    startTransition(async () => {
      const result = await updateCustomerProfile(formData);
      if (result.success) {
        setSaved(true);
        router.refresh();
      } else if (result.fieldErrors) {
        setFieldErrors(result.fieldErrors);
      } else {
        setRootError(result.error ?? 'We could not save your changes. Please try again.');
      }
    });
  }

  function onEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEmailError(null);
    setEmailNotice(null);
    startEmailTransition(async () => {
      const result = await requestEmailChange(newEmail);
      if (result.success) {
        setEmailNotice(result.message ?? 'If this address can be used, we have sent a confirmation link to it.');
        setChangingEmail(false);
        setNewEmail('');
      } else {
        setEmailError(result.fieldErrors?.email ?? result.error ?? 'We could not process this request. Please try again.');
      }
    });
  }

  const bad = (k: string) => (fieldErrors[k] ? 'border-red-500' : 'border-input');

  return (
    <div className="space-y-8">
      <form onSubmit={onSubmit} className="space-y-6" noValidate aria-label="Profile details">
        {rootError && (
          <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-700">
            {rootError}
          </div>
        )}
        {saved && (
          <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
            Your profile has been updated.
          </p>
        )}

        <div className="space-y-2">
          <Label htmlFor="full_name">Full Name</Label>
          <Input
            id="full_name"
            name="full_name"
            className={`h-11 ${bad('full_name')}`}
            value={values.full_name}
            onChange={set('full_name')}
            aria-invalid={!!fieldErrors.full_name}
            aria-describedby={fieldErrors.full_name ? 'full_name-error' : undefined}
          />
          <FieldError id="full_name-error" message={fieldErrors.full_name} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="phone">Phone Number</Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            className={`h-11 ${bad('phone')}`}
            value={values.phone}
            onChange={set('phone')}
            aria-invalid={!!fieldErrors.phone}
            aria-describedby={fieldErrors.phone ? 'phone-error' : undefined}
          />
          <FieldError id="phone-error" message={fieldErrors.phone} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="address">Address</Label>
          <textarea
            id="address"
            name="address"
            rows={3}
            className={`${TEXTAREA_CLASS} ${bad('address')}`}
            value={values.address}
            onChange={set('address')}
            aria-invalid={!!fieldErrors.address}
            aria-describedby={fieldErrors.address ? 'address-error' : undefined}
          />
          <FieldError id="address-error" message={fieldErrors.address} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="lga">Local Government Area</Label>
          <select
            id="lga"
            name="lga"
            className={`${SELECT_CLASS} ${bad('lga')}`}
            value={values.lga}
            onChange={set('lga')}
            aria-invalid={!!fieldErrors.lga}
            aria-describedby={fieldErrors.lga ? 'lga-error' : undefined}
          >
            {!EKITI_LGAS.includes(values.lga as (typeof EKITI_LGAS)[number]) && (
              <option value="" disabled>
                Select your LGA
              </option>
            )}
            {EKITI_LGAS.map((lga) => (
              <option key={lga} value={lga}>
                {lga}
              </option>
            ))}
          </select>
          <FieldError id="lga-error" message={fieldErrors.lga} />
        </div>

        <Button type="submit" className="h-11 w-full" size="lg" disabled={pending}>
          {pending ? 'Saving...' : 'Save changes'}
        </Button>
      </form>

      <section aria-labelledby="account-heading" className="space-y-4 border-t border-border pt-6">
        <h2 id="account-heading" className="text-lg font-semibold">
          Account
        </h2>

        <div className="space-y-2">
          <Label htmlFor="account_email">Account email</Label>
          <Input
            id="account_email"
            type="email"
            className="h-11 bg-muted"
            value={accountEmail ?? ''}
            readOnly
            aria-readonly="true"
          />
        </div>

        {emailNotice && (
          <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
            {emailNotice}
          </p>
        )}

        {changingEmail ? (
          <form onSubmit={onEmailSubmit} className="space-y-3" noValidate aria-label="Change email">
            <Label htmlFor="new_email">New email address</Label>
            <Input
              id="new_email"
              type="email"
              className="h-11"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              aria-invalid={!!emailError}
              aria-describedby={emailError ? 'new_email-error' : undefined}
            />
            <FieldError id="new_email-error" message={emailError ?? undefined} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={emailPending}>
                {emailPending ? 'Sending...' : 'Send confirmation'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  setChangingEmail(false);
                  setEmailError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => {
              setChangingEmail(true);
              setEmailNotice(null);
            }}
          >
            Change email
          </Button>
        )}

        <div>
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-primary underline">
            Change password
          </Link>
        </div>
      </section>
    </div>
  );
}
