"use client";

import { useForm } from "react-hook-form";
import { useTransition } from "react";

import { customerRegistrationSchema } from "@/lib/validators/customer";
import {
  EKITI_LGAS,
  CUSTOMER_CATEGORIES,
  DISPOSAL_METHODS,
  COLLECTION_FREQUENCIES,
  WILLINGNESS_TO_PAY,
  PRICE_RANGES,
  EXISTING_COLLECTION_OPTIONS,
  SATISFACTION_OPTIONS,
} from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signUpCustomer } from "@/lib/actions/sign-up";
import {
  Field,
  OPTIONAL_SELECT,
  FormAlert,
  PasswordFields,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  accountCredentialsSchema,
  accountResolver,
  type AccountCredentials,
} from "./account-fields";
import type { z } from "zod";

type CustomerFields = z.input<typeof customerRegistrationSchema>;
type FormValues = CustomerFields & AccountCredentials;

const schema = customerRegistrationSchema.and(accountCredentialsSchema);

interface Props {
  onSuccess: (message?: string) => void;
}

export function CustomerAccountForm({ onSuccess }: Props) {
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: accountResolver<FormValues>(schema),
    defaultValues: { full_name: "", phone: "", email: "", address: "", password: "", confirm_password: "" },
  });

  const border = (name: keyof FormValues) => (errors[name] ? "border-red-500" : "border-input");
  const msg = (name: keyof FormValues) => errors[name]?.message as string | undefined;

  function onSubmit(data: FormValues) {
    startTransition(async () => {
      const fd = new FormData();
      for (const key of [
        "full_name",
        "phone",
        "email",
        "address",
        "lga",
        "category",
        "disposal_method",
        "collection_frequency",
        "password",
        "willingness_to_pay",
        "preferred_price_range",
        "has_existing_collection",
      ] as const) {
        const value = data[key];
        if (value) fd.append(key, value);
      }
      if (data.has_existing_collection === "Yes" && data.satisfaction_with_existing) {
        fd.append("satisfaction_with_existing", data.satisfaction_with_existing);
      }

      const result = await signUpCustomer(fd);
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
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6" aria-label="Customer account registration">
      <FormAlert message={errors.root?.message} />

      <Field id="full_name" label="Full Name" required error={msg("full_name")}>
        {(a) => (
          <Input type="text" placeholder="Enter your full name" className={border("full_name")} {...a} {...register("full_name")} />
        )}
      </Field>

      <Field id="phone" label="Phone Number" required error={msg("phone")}>
        {(a) => (
          <Input type="tel" placeholder="e.g. 08012345678" className={border("phone")} {...a} {...register("phone")} />
        )}
      </Field>

      <Field id="email" label="Email Address" required error={msg("email")} hint="We will send a verification link to this address.">
        {(a) => (
          <Input type="email" autoComplete="email" placeholder="you@example.com" className={border("email")} {...a} {...register("email")} />
        )}
      </Field>

      <PasswordFields
        registerPassword={register("password")}
        registerConfirm={register("confirm_password")}
        passwordError={msg("password")}
        confirmError={msg("confirm_password")}
      />

      <Field id="address" label="Address" required error={msg("address")}>
        {(a) => (
          <textarea rows={3} placeholder="Enter your address" className={`${TEXTAREA_CLASS} ${border("address")}`} {...a} {...register("address")} />
        )}
      </Field>

      <Field id="lga" label="Local Government Area" required error={msg("lga")}>
        {(a) => (
          <select defaultValue="" className={`${SELECT_CLASS} ${border("lga")}`} {...a} {...register("lga")}>
            <option value="" disabled>Select your LGA</option>
            {EKITI_LGAS.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        )}
      </Field>

      <Field id="category" label="Category" required error={msg("category")}>
        {(a) => (
          <select defaultValue="" className={`${SELECT_CLASS} ${border("category")}`} {...a} {...register("category")}>
            <option value="" disabled>Select your category</option>
            {CUSTOMER_CATEGORIES.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        )}
      </Field>

      <Field id="disposal_method" label="Current Waste Disposal Method" required error={msg("disposal_method")}>
        {(a) => (
          <select defaultValue="" className={`${SELECT_CLASS} ${border("disposal_method")}`} {...a} {...register("disposal_method")}>
            <option value="" disabled>Select disposal method</option>
            {DISPOSAL_METHODS.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        )}
      </Field>

      <Field id="collection_frequency" label="Waste Collection Frequency Needed" required error={msg("collection_frequency")}>
        {(a) => (
          <select defaultValue="" className={`${SELECT_CLASS} ${border("collection_frequency")}`} {...a} {...register("collection_frequency")}>
            <option value="" disabled>Select collection frequency</option>
            {COLLECTION_FREQUENCIES.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        )}
      </Field>

      <fieldset className="space-y-6 rounded-md border border-input p-4">
        <legend className="px-1 text-sm font-medium">Optional: Help us understand demand</legend>

        <Field id="willingness_to_pay" label="Would you be willing to pay for a reliable waste collection service?" error={msg("willingness_to_pay")}>
          {(a) => (
            <select defaultValue="" className={`${SELECT_CLASS} ${border("willingness_to_pay")}`} {...a} {...register("willingness_to_pay", OPTIONAL_SELECT)}>
              <option value="">Prefer not to say</option>
              {WILLINGNESS_TO_PAY.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          )}
        </Field>

        <Field id="preferred_price_range" label="What would you consider a reasonable monthly amount?" error={msg("preferred_price_range")} hint="A research question to gauge demand, not a quoted price.">
          {(a) => (
            <select defaultValue="" className={`${SELECT_CLASS} ${border("preferred_price_range")}`} {...a} {...register("preferred_price_range", OPTIONAL_SELECT)}>
              <option value="">Prefer not to say</option>
              {PRICE_RANGES.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          )}
        </Field>

        <Field id="has_existing_collection" label="Do you currently have someone/company collecting your waste?" error={msg("has_existing_collection")}>
          {(a) => (
            <select defaultValue="" className={`${SELECT_CLASS} ${border("has_existing_collection")}`} {...a} {...register("has_existing_collection", OPTIONAL_SELECT)}>
              <option value="">Prefer not to say</option>
              {EXISTING_COLLECTION_OPTIONS.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          )}
        </Field>

        {watch("has_existing_collection") === "Yes" && (
          <Field id="satisfaction_with_existing" label="Are you satisfied with your current waste collection service?" error={msg("satisfaction_with_existing")}>
            {(a) => (
              <select defaultValue="" className={`${SELECT_CLASS} ${border("satisfaction_with_existing")}`} {...a} {...register("satisfaction_with_existing", OPTIONAL_SELECT)}>
                <option value="">Prefer not to say</option>
                {SATISFACTION_OPTIONS.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            )}
          </Field>
        )}
      </fieldset>

      <Button type="submit" className="w-full" size="lg" disabled={isPending}>
        {isPending ? "Creating account..." : "Create customer account"}
      </Button>
    </form>
  );
}
