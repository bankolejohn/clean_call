"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  collectionRequestSchema,
  type CollectionRequestInput,
} from "@/lib/validators/collection-request";
import {
  EKITI_LGAS,
  WASTE_TYPES,
  WILLINGNESS_TO_PAY,
  PRICE_RANGES,
} from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCustomerRequest } from "@/lib/actions/create-customer-request";

const PICKUP_TIME_SLOTS = [
  "Morning (8am-12pm)",
  "Afternoon (12pm-4pm)",
  "Evening (4pm-7pm)",
] as const;

/** Profile values used only as starting values for this request. */
export interface CustomerRequestPrefill {
  full_name: string;
  phone: string;
  email: string;
  lga: string;
  pickup_address: string;
}

const SELECT_CLASS =
  "flex h-11 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";
const TEXTAREA_CLASS =
  "flex w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" aria-live="polite" className="text-sm text-red-600">
      {message}
    </p>
  );
}

export function CustomerRequestForm({
  prefill,
}: {
  prefill: CustomerRequestPrefill | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CollectionRequestInput>({
    resolver: zodResolver(collectionRequestSchema),
    defaultValues: {
      full_name: prefill?.full_name ?? "",
      phone: prefill?.phone ?? "",
      email: prefill?.email ?? "",
      pickup_address: prefill?.pickup_address ?? "",
      lga: (prefill?.lga || "") as CollectionRequestInput["lga"],
      waste_type: "" as CollectionRequestInput["waste_type"],
      estimated_quantity: "",
      bin_bag_count: undefined,
      preferred_pickup_date: "",
      preferred_pickup_time: "" as CollectionRequestInput["preferred_pickup_time"],
      additional_notes: "",
      willingness_to_pay: undefined,
      price_range: undefined,
    },
  });

  function onSubmit(data: CollectionRequestInput) {
    startTransition(async () => {
      const formData = new FormData();
      formData.append("full_name", data.full_name);
      formData.append("phone", data.phone);
      formData.append("email", data.email || "");
      formData.append("pickup_address", data.pickup_address);
      formData.append("lga", data.lga);
      formData.append("waste_type", data.waste_type);
      formData.append("estimated_quantity", data.estimated_quantity);
      formData.append("preferred_pickup_date", data.preferred_pickup_date);
      formData.append("preferred_pickup_time", data.preferred_pickup_time);
      if (data.bin_bag_count !== undefined && data.bin_bag_count !== null) {
        formData.append("bin_bag_count", String(data.bin_bag_count));
      }
      if (data.additional_notes) {
        formData.append("additional_notes", data.additional_notes);
      }
      if (data.willingness_to_pay) {
        formData.append("willingness_to_pay", data.willingness_to_pay);
      }
      if (data.price_range) {
        formData.append("price_range", data.price_range);
      }

      const result = await createCustomerRequest(formData);
      if (!result.success) {
        if (result.fieldErrors) {
          Object.entries(result.fieldErrors).forEach(([field, message]) => {
            setError(field as keyof CollectionRequestInput, {
              type: "server",
              message,
            });
          });
        } else if (result.error) {
          setError("root", { type: "server", message: result.error });
        }
      } else {
        // The tracking token is a guest mechanism and is never shown here.
        router.push(
          `/customer/requests?created=${encodeURIComponent(
            result.request_number ?? ""
          )}`
        );
      }
    });
  }

  const invalid = (name: keyof CollectionRequestInput) =>
    errors[name] ? "border-red-500" : "border-input";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      {errors.root && (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-700"
        >
          {errors.root.message}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="full_name">
          Full Name <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="full_name"
          type="text"
          className={`h-11 ${errors.full_name ? "border-red-500" : ""}`}
          aria-required="true"
          aria-invalid={!!errors.full_name}
          aria-describedby={errors.full_name ? "full_name-error" : undefined}
          {...register("full_name")}
        />
        <FieldError id="full_name-error" message={errors.full_name?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="phone">
          Phone Number <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="phone"
          type="tel"
          placeholder="e.g. 08012345678"
          className={`h-11 ${errors.phone ? "border-red-500" : ""}`}
          aria-required="true"
          aria-invalid={!!errors.phone}
          aria-describedby={errors.phone ? "phone-error" : undefined}
          {...register("phone")}
        />
        <FieldError id="phone-error" message={errors.phone?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">Email Address (optional)</Label>
        <Input
          id="email"
          type="email"
          placeholder="you@example.com"
          className={`h-11 ${errors.email ? "border-red-500" : ""}`}
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "email-error" : undefined}
          {...register("email")}
        />
        <FieldError id="email-error" message={errors.email?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="pickup_address">
          Pickup Address <span aria-hidden="true">*</span>
        </Label>
        <textarea
          id="pickup_address"
          rows={3}
          placeholder="Where should we collect the waste?"
          aria-required="true"
          aria-invalid={!!errors.pickup_address}
          aria-describedby={
            errors.pickup_address ? "pickup_address-error" : undefined
          }
          className={`${TEXTAREA_CLASS} ${invalid("pickup_address")}`}
          {...register("pickup_address")}
        />
        <FieldError
          id="pickup_address-error"
          message={errors.pickup_address?.message}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="lga">
          Local Government Area <span aria-hidden="true">*</span>
        </Label>
        <select
          id="lga"
          aria-required="true"
          aria-invalid={!!errors.lga}
          aria-describedby={errors.lga ? "lga-error" : undefined}
          className={`${SELECT_CLASS} ${invalid("lga")}`}
          {...register("lga")}
        >
          <option value="" disabled>
            Select your LGA
          </option>
          {EKITI_LGAS.map((lga) => (
            <option key={lga} value={lga}>
              {lga}
            </option>
          ))}
        </select>
        <FieldError id="lga-error" message={errors.lga?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="waste_type">
          Waste Type <span aria-hidden="true">*</span>
        </Label>
        <select
          id="waste_type"
          aria-required="true"
          aria-invalid={!!errors.waste_type}
          aria-describedby={errors.waste_type ? "waste_type-error" : undefined}
          className={`${SELECT_CLASS} ${invalid("waste_type")}`}
          {...register("waste_type")}
        >
          <option value="" disabled>
            Select waste type
          </option>
          {WASTE_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <FieldError id="waste_type-error" message={errors.waste_type?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="estimated_quantity">
          Estimated Quantity <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="estimated_quantity"
          type="text"
          placeholder="e.g. 3 bags, 1 truckload"
          className={`h-11 ${errors.estimated_quantity ? "border-red-500" : ""}`}
          aria-required="true"
          aria-invalid={!!errors.estimated_quantity}
          aria-describedby={
            errors.estimated_quantity ? "estimated_quantity-error" : undefined
          }
          {...register("estimated_quantity")}
        />
        <FieldError
          id="estimated_quantity-error"
          message={errors.estimated_quantity?.message}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="bin_bag_count">Number of Bins / Bags (optional)</Label>
        <Input
          id="bin_bag_count"
          type="number"
          min={0}
          placeholder="e.g. 5"
          className={`h-11 ${errors.bin_bag_count ? "border-red-500" : ""}`}
          aria-invalid={!!errors.bin_bag_count}
          aria-describedby={
            errors.bin_bag_count ? "bin_bag_count-error" : undefined
          }
          {...register("bin_bag_count")}
        />
        <FieldError
          id="bin_bag_count-error"
          message={errors.bin_bag_count?.message}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="preferred_pickup_date">
          Preferred Pickup Date <span aria-hidden="true">*</span>
        </Label>
        <Input
          id="preferred_pickup_date"
          type="date"
          className={`h-11 ${errors.preferred_pickup_date ? "border-red-500" : ""}`}
          aria-required="true"
          aria-invalid={!!errors.preferred_pickup_date}
          aria-describedby={
            errors.preferred_pickup_date
              ? "preferred_pickup_date-error"
              : undefined
          }
          {...register("preferred_pickup_date")}
        />
        <FieldError
          id="preferred_pickup_date-error"
          message={errors.preferred_pickup_date?.message}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="preferred_pickup_time">
          Preferred Pickup Time <span aria-hidden="true">*</span>
        </Label>
        <select
          id="preferred_pickup_time"
          aria-required="true"
          aria-invalid={!!errors.preferred_pickup_time}
          aria-describedby={
            errors.preferred_pickup_time
              ? "preferred_pickup_time-error"
              : undefined
          }
          className={`${SELECT_CLASS} ${invalid("preferred_pickup_time")}`}
          {...register("preferred_pickup_time")}
        >
          <option value="" disabled>
            Select a preferred time
          </option>
          {PICKUP_TIME_SLOTS.map((slot) => (
            <option key={slot} value={slot}>
              {slot}
            </option>
          ))}
        </select>
        <FieldError
          id="preferred_pickup_time-error"
          message={errors.preferred_pickup_time?.message}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="additional_notes">Additional Notes (optional)</Label>
        <textarea
          id="additional_notes"
          rows={3}
          placeholder="Anything else we should know?"
          aria-invalid={!!errors.additional_notes}
          aria-describedby={
            errors.additional_notes ? "additional_notes-error" : undefined
          }
          className={`${TEXTAREA_CLASS} ${invalid("additional_notes")}`}
          {...register("additional_notes")}
        />
        <FieldError
          id="additional_notes-error"
          message={errors.additional_notes?.message}
        />
      </div>

      <fieldset className="space-y-6 rounded-md border border-input p-4">
        <legend className="px-1 text-sm font-medium">
          Optional: Help us understand demand
        </legend>
        <p className="-mt-2 text-xs text-muted-foreground">
          These questions are optional and for market research only. Nothing
          here is a quote and no payment is taken.
        </p>
        <div className="space-y-2">
          <Label htmlFor="willingness_to_pay">
            Would you be willing to pay for a reliable waste pickup service?
          </Label>
          <select
            id="willingness_to_pay"
            aria-invalid={!!errors.willingness_to_pay}
            aria-describedby={
              errors.willingness_to_pay ? "willingness_to_pay-error" : undefined
            }
            className={`${SELECT_CLASS} ${invalid("willingness_to_pay")}`}
            {...register("willingness_to_pay", { setValueAs: (v) => v || undefined })}
          >
            <option value="">Prefer not to say</option>
            {WILLINGNESS_TO_PAY.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <FieldError
            id="willingness_to_pay-error"
            message={errors.willingness_to_pay?.message}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="price_range">
            What would you consider a reasonable amount? (optional)
          </Label>
          <select
            id="price_range"
            aria-invalid={!!errors.price_range}
            aria-describedby={
              errors.price_range ? "price_range-error" : undefined
            }
            className={`${SELECT_CLASS} ${invalid("price_range")}`}
            {...register("price_range", { setValueAs: (v) => v || undefined })}
          >
            <option value="">Prefer not to say</option>
            {PRICE_RANGES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <FieldError
            id="price_range-error"
            message={errors.price_range?.message}
          />
        </div>
      </fieldset>

      <Button
        type="submit"
        className="h-11 w-full"
        size="lg"
        disabled={isPending}
      >
        {isPending ? "Submitting..." : "Submit Request"}
      </Button>
    </form>
  );
}
