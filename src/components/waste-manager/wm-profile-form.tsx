'use client';

import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';

import { collectorRegistrationSchema } from '@/lib/validators/collector';
import { EKITI_LGAS } from '@/lib/constants/lgas';
import { MESSAGES } from '@/lib/constants/messages';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { updateWasteManagerProfile } from '@/lib/actions/update-profile';
import { requestEmailChange } from '@/lib/actions/user-auth';
import {
  Field,
  FieldError,
  FormAlert,
  TEXTAREA_CLASS,
} from '@/components/auth/account-fields';

// Same list as the Phase 1 collector form (which keeps it private).
const WASTE_TYPES = [
  'General Waste',
  'Recyclables',
  'Organic Waste',
  'Hazardous Waste',
  'Medical Waste',
  'E-Waste',
  'Construction Waste',
] as const;

/** Exactly the ten editable fields. Nothing else is ever submitted. */
const profileSchema = collectorRegistrationSchema.pick({
  business_name: true,
  contact_person: true,
  phone: true,
  business_address: true,
  service_areas: true,
  waste_types: true,
  staff_count: true,
  vehicle_count: true,
  years_in_operation: true,
  cac_number: true,
});
type FormValues = z.input<typeof profileSchema>;

export interface WasteManagerProfileValues {
  business_name: string;
  contact_person: string;
  phone: string;
  business_address: string;
  service_areas: string[];
  waste_types: string[];
  staff_count: number;
  vehicle_count: number;
  years_in_operation: number;
  cac_number: string | null;
}

export const REVIEW_NOTE =
  'Changing your service areas, waste types, business name or CAC number is reviewed by the CleanCall admin. Your changes are saved, and your status stays the same.';

export function WasteManagerProfileForm({
  profile,
  status,
}: {
  profile: WasteManagerProfileValues;
  /** Display only. Used to decide whether to show the review note. Never submitted. */
  status: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      business_name: profile.business_name,
      contact_person: profile.contact_person,
      phone: profile.phone,
      business_address: profile.business_address,
      service_areas: profile.service_areas as FormValues['service_areas'],
      waste_types: profile.waste_types,
      staff_count: profile.staff_count,
      vehicle_count: profile.vehicle_count,
      years_in_operation: profile.years_in_operation,
      cac_number: profile.cac_number ?? '',
    },
  });

  const areas = (watch('service_areas') || []) as string[];
  const types = (watch('waste_types') || []) as string[];
  const border = (name: keyof FormValues) => (errors[name] ? 'border-red-500' : 'border-input');
  const msg = (name: keyof FormValues) => errors[name]?.message as string | undefined;
  const showReviewNote = status === 'Verified' || status === 'Active';

  function toggle(name: 'service_areas' | 'waste_types', current: string[], value: string, checked: boolean) {
    const next = checked ? [...current, value] : current.filter((x) => x !== value);
    setValue(name, next as never, { shouldValidate: true });
  }

  function onSubmit(data: FormValues) {
    setSaved(false);
    startTransition(async () => {
      const fd = new FormData();
      for (const key of ['business_name', 'contact_person', 'phone', 'business_address', 'cac_number'] as const) {
        fd.append(key, data[key] ?? '');
      }
      fd.append('staff_count', String(data.staff_count));
      fd.append('vehicle_count', String(data.vehicle_count));
      fd.append('years_in_operation', String(data.years_in_operation));
      data.service_areas.forEach((a) => fd.append('service_areas', a));
      data.waste_types.forEach((t) => fd.append('waste_types', t));

      const result = await updateWasteManagerProfile(fd);
      if (result.success) {
        setSaved(true);
        return;
      }
      if (result.fieldErrors) {
        for (const [field, message] of Object.entries(result.fieldErrors)) {
          setError(field as keyof FormValues, { type: 'server', message });
        }
      } else {
        setError('root', { type: 'server', message: result.error ?? MESSAGES.GENERIC_MUTATION_FAILED });
      }
    });
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="min-w-0 space-y-6"
      aria-label="Business profile"
    >
      <FormAlert message={errors.root?.message} />
      {saved && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-800">
          {MESSAGES.PROFILE_UPDATED}
        </p>
      )}
      {showReviewNote && (
        <p role="note" data-testid="review-note" className="rounded-md border bg-muted p-3 text-sm">
          {REVIEW_NOTE}
        </p>
      )}

      <Field id="business_name" label="Business Name" required error={msg('business_name')}>
        {(a) => <Input type="text" maxLength={150} className={`min-h-11 ${border('business_name')}`} {...a} {...register('business_name')} />}
      </Field>

      <Field id="contact_person" label="Contact Person" required error={msg('contact_person')}>
        {(a) => <Input type="text" maxLength={100} className={`min-h-11 ${border('contact_person')}`} {...a} {...register('contact_person')} />}
      </Field>

      <Field id="phone" label="Phone Number" required error={msg('phone')}>
        {(a) => <Input type="tel" className={`min-h-11 ${border('phone')}`} {...a} {...register('phone')} />}
      </Field>

      <Field id="business_address" label="Business Address" required error={msg('business_address')}>
        {(a) => (
          <textarea rows={3} maxLength={300} className={`${TEXTAREA_CLASS} ${border('business_address')}`} {...a} {...register('business_address')} />
        )}
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">
          Service Areas (LGAs) <span aria-hidden="true" className="text-red-600">*</span>
          <span className="sr-only">(required, select at least one)</span>
        </legend>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 md:grid-cols-3">
          {EKITI_LGAS.map((lga) => (
            <label key={lga} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={lga}
                checked={areas.includes(lga)}
                onChange={(e) => toggle('service_areas', areas, lga, e.target.checked)}
                className="h-5 w-5 rounded border-gray-300"
              />
              {lga}
            </label>
          ))}
        </div>
        <FieldError id="service_areas" message={msg('service_areas')} />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">
          Waste Types Handled <span aria-hidden="true" className="text-red-600">*</span>
          <span className="sr-only">(required, select at least one)</span>
        </legend>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {WASTE_TYPES.map((type) => (
            <label key={type} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={type}
                checked={types.includes(type)}
                onChange={(e) => toggle('waste_types', types, type, e.target.checked)}
                className="h-5 w-5 rounded border-gray-300"
              />
              {type}
            </label>
          ))}
        </div>
        <FieldError id="waste_types" message={msg('waste_types')} />
      </fieldset>

      <Field id="staff_count" label="Number of Staff" required error={msg('staff_count')}>
        {(a) => <Input type="number" min={1} max={10000} className={`min-h-11 ${border('staff_count')}`} {...a} {...register('staff_count', { valueAsNumber: true })} />}
      </Field>

      <Field id="vehicle_count" label="Number of Vehicles" required error={msg('vehicle_count')}>
        {(a) => <Input type="number" min={1} max={10000} className={`min-h-11 ${border('vehicle_count')}`} {...a} {...register('vehicle_count', { valueAsNumber: true })} />}
      </Field>

      <Field id="years_in_operation" label="Years in Operation" required error={msg('years_in_operation')}>
        {(a) => <Input type="number" min={0} max={100} className={`min-h-11 ${border('years_in_operation')}`} {...a} {...register('years_in_operation', { valueAsNumber: true })} />}
      </Field>

      <Field id="cac_number" label="CAC Registration Number" error={msg('cac_number')}>
        {(a) => <Input type="text" maxLength={20} className={`min-h-11 ${border('cac_number')}`} {...a} {...register('cac_number')} />}
      </Field>

      <Button type="submit" className="min-h-11 w-full sm:w-auto" size="lg" disabled={isPending}>
        {isPending ? 'Saving...' : 'Save changes'}
      </Button>
    </form>
  );
}

/** Account email (read-only) with a separate "Change email" request. */
export function WasteManagerEmailSection({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await requestEmailChange(value);
      if (result.success) {
        setNotice(result.message ?? MESSAGES.EMAIL_CHANGE_GENERIC);
        setOpen(false);
        setValue('');
        return;
      }
      setError(result.fieldErrors?.email ?? result.error ?? MESSAGES.GENERIC_MUTATION_FAILED);
    });
  }

  return (
    <section aria-labelledby="account-email" className="min-w-0 space-y-2">
      <h2 id="account-email" className="text-lg font-semibold">
        Account email
      </h2>
      <p className="break-all text-sm" data-testid="account-email">
        {email ?? 'Not available'}
      </p>
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {open ? (
        <form onSubmit={submit} noValidate className="space-y-2" aria-label="Change email">
          <label htmlFor="new_email" className="text-sm font-medium">
            New email address
          </label>
          <Input
            id="new_email"
            type="email"
            autoComplete="email"
            className="min-h-11"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={!!error}
          />
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" className="min-h-11" disabled={isPending}>
              {isPending ? 'Sending...' : 'Send confirmation'}
            </Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
          Change email
        </Button>
      )}
    </section>
  );
}
