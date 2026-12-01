"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { MESSAGES } from "@/lib/constants/messages";
import { CustomerAccountForm } from "./customer-account-form";
import { WasteManagerAccountForm } from "./waste-manager-account-form";

type Role = "CUSTOMER" | "WASTE_MANAGER";

const ROLES: { value: Role; label: string; description: string }[] = [
  { value: "CUSTOMER", label: "Customer", description: "Request waste collection" },
  { value: "WASTE_MANAGER", label: "Waste Manager", description: "Offer collection services" },
];

export function RegisterAccount() {
  const [role, setRole] = useState<Role | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (done !== null) {
    return (
      <section role="status" aria-live="polite" className="space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-6 text-center">
        <h2 className="text-xl font-semibold">Check your inbox</h2>
        <p className="text-sm text-muted-foreground">{done || MESSAGES.REGISTRATION_GENERIC}</p>
        <p className="text-sm text-muted-foreground">
          Open the link in the email to finish setting up your account, then{" "}
          <Link href="/login" className="font-medium text-primary underline">
            sign in
          </Link>
          .
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">I am registering as a</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ROLES.map((r) => (
            <label
              key={r.value}
              className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-md border p-3 text-sm focus-within:ring-2 focus-within:ring-ring ${
                role === r.value ? "border-primary bg-primary/5" : "border-input"
              }`}
            >
              <input
                type="radio"
                name="account_role"
                value={r.value}
                checked={role === r.value}
                onChange={() => setRole(r.value)}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block font-medium">{r.label}</span>
                <span className="block text-xs text-muted-foreground">{r.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {role === "WASTE_MANAGER" && (
        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Waste Manager accounts require admin approval before you can accept collection requests.
        </p>
      )}

      {role === "CUSTOMER" && <CustomerAccountForm onSuccess={(m) => setDone(m ?? "")} />}
      {role === "WASTE_MANAGER" && <WasteManagerAccountForm onSuccess={(m) => setDone(m ?? "")} />}

      {role === null && (
        <Button type="button" className="w-full" size="lg" disabled>
          Choose an account type to continue
        </Button>
      )}
    </div>
  );
}
