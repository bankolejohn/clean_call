"use client";

import { useForm } from "react-hook-form";
import { useTransition } from "react";
import type { z } from "zod";

import { collectorRegistrationSchema } from "@/lib/validators/collector";
import { EKITI_LGAS } from "@/lib/constants/lgas";
import { WANTS_MORE_CUSTOMERS } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signUpWasteManager } from "@/lib/actions/sign-up";
import {
  Field,
  OPTIONAL_SELECT,
  FieldError,
  FormAlert,
  PasswordFields,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  accountCredentialsSchema,
  accountResolver,
  type AccountCredentials,
} from "./account-fields";

// Same list as the Phase 1 collector form (which keeps it private).
const WASTE_TYPES = [
  "General Waste",
  "Recyclables",
  "Organic Waste",
  "Hazardous Waste",
  "Medical Waste",
  "E-Waste",
  "Construction Waste",
] as const;

type CollectorFields = z.input<typeof collectorRegistrationSchema>;
type FormValues = CollectorFields & AccountCredentials;

const schema = collectorRegistrationSchema.and(accountCredentialsSchema);

interface Props {
  onSuccess: (message?: string) => void;
}

export function WasteManagerAccountForm({ onSuccess }: Props) {
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: accountResolver<FormValues>(schema),
    defaultValues: {
      business_name: "",
      contact_person: "",
      phone: "",
      email: "",
      business_address: "",
      service_areas: [],
      waste_types: [],
      staff_count: undefined as unknown as number,
      vehicle_count: undefined as unknown as number,
      years_in_operation: undefined as unknown as number,
      cac_number: "",
      password: "",
      confirm_password: "",
    },
  });

  const areas = (watch("service_areas") || []) as string[];
  const types = (watch("waste_types") || []) as string[];
  const border = (name: keyof FormValues) => (errors[name] ? "border-red-500" : "border-input");
  const msg = (name: keyof FormValues) => errors[name]?.message as string | undefined;

  function toggle(name: "service_areas" | "waste_types", current: string[], value: string, checked: boolean) {
    const next = checked ? [...current, value] : current.filter((x) => x !== value);
    setValue(name, next as never, { shouldValidate: true });
  }

  function onSubmit(data: FormValues) {
    startTransition(async () => {
      const fd = new FormData();
      for (const key of [
        "business_name",
        "contact_person",
        "phone",
        "email",
        "business_address",
        "cac_number",
        "wants_more_customers",
        "password",
      ] as const) {
        const value = data[key];
        if (value) fd.append(key, value);
      }
      fd.append("staff_count", String(data.staff_count));
      fd.append("vehicle_count", String(data.vehicle_count));
      fd.append("years_in_operation", String(data.years_in_operation));
      data.service_areas.forEach((a) => fd.append("service_areas", a));
      data.waste_types.forEach((t) => fd.append("waste_types", t));

      const result = await signUpWasteManager(fd);
      if (result.success) {
        onSuccess(result.error);
        return;
      }
      if (result.fieldErrors) {
        for (const [field, message] of Object.entries(result.fieldErrors)) {
          setError(field as keyof FormValues, { type: "server", message });
        }
      } else if (result.error) {
        setError("root", { type: "server", message: result.error });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6" aria-label="Waste Manager account registration">
      <FormAlert message={errors.root?.message} />

      <Field id="business_name" label="Business Name" required error={msg("business_name")}>
        {(a) => <Input type="text" maxLength={150} className={border("business_name")} {...a} {...register("business_name")} />}
      </Field>

      <Field id="contact_person" label="Contact Person" required error={msg("contact_person")}>
        {(a) => <Input type="text" maxLength={100} className={border("contact_person")} {...a} {...register("contact_person")} />}
      </Field>

      <Field id="phone" label="Phone Number" required error={msg("phone")}>
        {(a) => (
          <Input type="tel" placeholder="e.g. 08012345678 or +2348012345678" className={border("phone")} {...a} {...register("phone")} />
        )}
      </Field>

      <Field id="email" label="Email Address" required error={msg("email")} hint="We will send a verification link to this address.">
        {(a) => <Input type="email" autoComplete="email" className={border("email")} {...a} {...register("email")} />}
      </Field>

      <PasswordFields
        registerPassword={register("password")}
        registerConfirm={register("confirm_password")}
        passwordError={msg("password")}
        confirmError={msg("confirm_password")}
      />

      <Field id="business_address" label="Business Address" required error={msg("business_address")}>
        {(a) => (
          <textarea rows={3} maxLength={300} className={`${TEXTAREA_CLASS} ${border("business_address")}`} {...a} {...register("business_address")} />
        )}
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">
          Service Areas (LGAs) <span aria-hidden="true" className="text-red-600">*</span>
          <span className="sr-only">(required, select at least one)</span>
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
          {EKITI_LGAS.map((lga) => (
            <label key={lga} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={lga}
                checked={areas.includes(lga)}
                onChange={(e) => toggle("service_areas", areas, lga, e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              {lga}
            </label>
          ))}
        </div>
        <FieldError id="service_areas" message={msg("service_areas")} />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium leading-none">
          Waste Types Handled <span aria-hidden="true" className="text-red-600">*</span>
          <span className="sr-only">(required, select at least one)</span>
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {WASTE_TYPES.map((type) => (
            <label key={type} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={type}
                checked={types.includes(type)}
                onChange={(e) => toggle("waste_types", types, type, e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              {type}
            </label>
          ))}
        </div>
        <FieldError id="waste_types" message={msg("waste_types")} />
      </fieldset>

      <Field id="staff_count" label="Number of Staff" required error={msg("staff_count")}>
        {(a) => <Input type="number" min={1} max={10000} className={border("staff_count")} {...a} {...register("staff_count", { valueAsNumber: true })} />}
      </Field>

      <Field id="vehicle_count" label="Number of Vehicles" required error={msg("vehicle_count")}>
        {(a) => <Input type="number" min={1} max={10000} className={border("vehicle_count")} {...a} {...register("vehicle_count", { valueAsNumber: true })} />}
      </Field>

      <Field id="years_in_operation" label="Years in Operation" required error={msg("years_in_operation")}>
        {(a) => <Input type="number" min={0} max={100} className={border("years_in_operation")} {...a} {...register("years_in_operation", { valueAsNumber: true })} />}
      </Field>

      <Field id="cac_number" label="CAC Registration Number" error={msg("cac_number")}>
        {(a) => <Input type="text" maxLength={20} className={border("cac_number")} {...a} {...register("cac_number")} />}
      </Field>

      <Field id="wants_more_customers" label="Would you be interested in getting more customers through CleanCall?" error={msg("wants_more_customers")}>
        {(a) => (
          <select defaultValue="" className={`${SELECT_CLASS} ${border("wants_more_customers")}`} {...a} {...register("wants_more_customers", OPTIONAL_SELECT)}>
            <option value="">Prefer not to say</option>
            {WANTS_MORE_CUSTOMERS.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        )}
      </Field>

      <Button type="submit" className="w-full" size="lg" disabled={isPending}>
        {isPending ? "Creating account..." : "Create Waste Manager account"}
      </Button>
    </form>
  );
}
