"use client";

/**
 * Shared building blocks for the /register/account forms (Task 18.2).
 * Reuses the Phase 1 validators; only the account credentials are new.
 */
import type { ReactNode } from "react";
import type { FieldValues, Resolver, UseFormRegisterReturn } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginSchema } from "@/lib/validators/auth";

export const PASSWORD_MISMATCH_MESSAGE = "Passwords do not match";

/** Email (required), password and confirmation for a new account. */
export const accountCredentialsSchema = z.object({
  email: loginSchema.shape.email,
  password: loginSchema.shape.password,
  confirm_password: z.string().min(1, "Please confirm your password"),
});

export type AccountCredentials = z.infer<typeof accountCredentialsSchema>;

/**
 * zodResolver plus a password-match check that still runs when other fields
 * are invalid (a ZodEffects refinement would be skipped in that case).
 */
export function accountResolver<T extends FieldValues>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: z.ZodType<any, any, any>
): Resolver<T> {
  const base = zodResolver(schema) as unknown as Resolver<T>;
  return async (values, context, options) => {
    const result = await base(values, context, options);
    const v = values as unknown as AccountCredentials;
    if (
      v.password !== v.confirm_password &&
      v.confirm_password &&
      !(result.errors as Record<string, unknown>).confirm_password
    ) {
      return {
        values: {},
        errors: {
          ...result.errors,
          confirm_password: { type: "validate", message: PASSWORD_MISMATCH_MESSAGE },
        },
      } as ReturnType<Resolver<T>> extends Promise<infer R> ? R : never;
    }
    return result;
  };
}

/** Optional enum selects: "Prefer not to say" ("") must validate as unanswered. */
export const OPTIONAL_SELECT = {
  setValueAs: (v: string) => (v === "" ? undefined : v),
};

export const SELECT_CLASS =
  "flex h-9 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";
export const TEXTAREA_CLASS =
  "flex w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={`${id}-error`} role="alert" aria-live="polite" className="text-sm text-red-600">
      <span aria-hidden="true">⚠ </span>
      {message}
    </p>
  );
}

interface FieldProps {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: (a11y: {
    id: string;
    "aria-required"?: "true";
    "aria-invalid": boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}

/** Label + control + inline error wired together for assistive tech. */
export function Field({ id, label, required, error, hint, children }: FieldProps) {
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {label}{" "}
        {required ? (
          <>
            <span aria-hidden="true" className="text-red-600">*</span>
            <span className="sr-only">(required)</span>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">(optional)</span>
        )}
      </Label>
      {children({
        id,
        ...(required ? { "aria-required": "true" as const } : {}),
        "aria-invalid": !!error,
        "aria-describedby": describedBy,
      })}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError id={id} message={error} />
    </div>
  );
}

interface CredentialFieldsProps {
  registerPassword: UseFormRegisterReturn;
  registerConfirm: UseFormRegisterReturn;
  passwordError?: string;
  confirmError?: string;
}

export function PasswordFields({
  registerPassword,
  registerConfirm,
  passwordError,
  confirmError,
}: CredentialFieldsProps) {
  return (
    <>
      <Field
        id="password"
        label="Password"
        required
        error={passwordError}
        hint="At least 8 characters."
      >
        {(a11y) => (
          <Input type="password" autoComplete="new-password" {...a11y} {...registerPassword} />
        )}
      </Field>
      <Field id="confirm_password" label="Confirm password" required error={confirmError}>
        {(a11y) => (
          <Input type="password" autoComplete="new-password" {...a11y} {...registerConfirm} />
        )}
      </Field>
    </>
  );
}

export function FormAlert({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-700"
    >
      {message}
    </div>
  );
}
