"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { previewEmailClaim, confirmEmailClaim } from "@/lib/actions/claim-by-verified-email";
import { redeemClaimCode } from "@/lib/actions/claim-by-code";
import type { ClaimKind, ClaimResult } from "@/lib/claims/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ClaimAccess = "unavailable" | "signed-out" | "unverified" | "ready";

type Preview = NonNullable<ClaimResult["preview"]>;

const KIND_OPTIONS: ReadonlyArray<{ value: ClaimKind; label: string }> = [
  { value: "CUSTOMER", label: "Customer" },
  { value: "WASTE_MANAGER", label: "Waste Manager" },
];

const linkClass =
  "font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

function BackHome() {
  return (
    <p className="mt-8 text-center text-sm">
      <Link href="/" className={linkClass}>
        Back to home
      </Link>
    </p>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-5 text-card-foreground shadow-sm">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 space-y-3 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

function Heading() {
  return (
    <div className="mb-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Claim your account</h1>
      <p className="mt-2 text-muted-foreground">
        Link your sign-in to your existing CleanCall record.
      </p>
    </div>
  );
}

export function ClaimFlow({ access }: { access: ClaimAccess }) {
  const router = useRouter();
  const [kind, setKind] = useState<ClaimKind>("CUSTOMER");
  const [method, setMethod] = useState<"email" | "code">("email");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [adminAssisted, setAdminAssisted] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (access === "unavailable") {
    return (
      <>
        <Heading />
        <Notice title="Not available yet">
          <p>Account claiming is not available yet. Please check back soon.</p>
        </Notice>
        <BackHome />
      </>
    );
  }

  if (access === "signed-out") {
    return (
      <>
        <Heading />
        <Notice title="Sign in first">
          <p>
            You need to be signed in with a verified email before you can claim an
            account.
          </p>
          <p>
            <Link href="/register/account" className={linkClass}>
              Create an account
            </Link>{" "}
            or{" "}
            <Link href="/login" className={linkClass}>
              sign in
            </Link>
            .
          </p>
        </Notice>
        <BackHome />
      </>
    );
  }

  if (access === "unverified") {
    return (
      <>
        <Heading />
        <Notice title="Verify your email first">
          <p>
            Please verify your email before claiming an account. Open the verification
            link we sent to your email, then come back to this page.
          </p>
        </Notice>
        <BackHome />
      </>
    );
  }

  function reset() {
    setError(null);
    setAdminAssisted(false);
    setPreview(null);
  }

  function handleResult(result: ClaimResult) {
    if (result.success && result.redirectTo) {
      router.push(result.redirectTo);
      router.refresh();
      return;
    }
    setError(result.error ?? "We couldn't complete that action. Please try again.");
    setAdminAssisted(!!result.adminAssisted);
  }

  function onPreview() {
    reset();
    startTransition(async () => {
      const result = await previewEmailClaim(kind);
      if (result.success && result.preview) {
        setPreview(result.preview);
        return;
      }
      handleResult(result);
    });
  }

  function onConfirm() {
    if (!preview) return;
    const recordId = preview.recordId;
    setError(null);
    startTransition(async () => {
      const result = await confirmEmailClaim(kind, recordId);
      if (!result.success) setPreview(null);
      handleResult(result);
    });
  }

  function onRedeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAdminAssisted(false);
    startTransition(async () => {
      handleResult(await redeemClaimCode(code.trim().toUpperCase(), kind));
    });
  }

  return (
    <>
      <Heading />
      <div className="space-y-6">
        <fieldset className="space-y-2" disabled={isPending}>
          <legend className="text-sm font-medium">I am claiming a</legend>
          <div className="grid grid-cols-2 gap-2">
            {KIND_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/10"
              >
                <input
                  type="radio"
                  name="kind"
                  value={opt.value}
                  checked={kind === opt.value}
                  onChange={() => {
                    setKind(opt.value);
                    reset();
                  }}
                />
                {opt.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div role="group" aria-label="Claim method" className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={method === "email" ? "default" : "outline"}
            aria-pressed={method === "email"}
            onClick={() => {
              setMethod("email");
              reset();
            }}
          >
            Use my verified email
          </Button>
          <Button
            type="button"
            variant={method === "code" ? "default" : "outline"}
            aria-pressed={method === "code"}
            onClick={() => {
              setMethod("code");
              reset();
            }}
          >
            I have a claim code
          </Button>
        </div>

        <div aria-live="polite">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <p>{error}</p>
              {adminAssisted && (
                <p className="mt-2">
                  Contact CleanCall and we will help you activate your account with a
                  claim code.
                </p>
              )}
            </div>
          )}
        </div>

        {method === "email" && !preview && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              We will look for a record that uses the email you verified. You will be
              asked to confirm before anything is linked.
            </p>
            <Button type="button" className="w-full" onClick={onPreview} disabled={isPending}>
              {isPending ? "Checking..." : "Find my record"}
            </Button>
          </div>
        )}

        {method === "email" && preview && (
          <div className="space-y-3 rounded-lg border bg-card p-4 shadow-sm">
            <h2 className="text-base font-semibold">Is this you?</h2>
            <dl className="space-y-1 text-sm">
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">Name:</dt>
                <dd className="break-all font-medium">{preview.maskedName}</dd>
              </div>
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">Email:</dt>
                <dd className="break-all font-medium">{preview.maskedEmail}</dd>
              </div>
            </dl>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="button" onClick={onConfirm} disabled={isPending} className="flex-1">
                {isPending ? "Linking..." : "Yes, this is me"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={reset}
                disabled={isPending}
                className="flex-1"
              >
                No, go back
              </Button>
            </div>
          </div>
        )}

        {method === "code" && (
          <form onSubmit={onRedeem} className="space-y-3" noValidate>
            <div className="space-y-2">
              <Label htmlFor="claim-code">Claim code</Label>
              <Input
                id="claim-code"
                name="claimCode"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={64}
                className="font-mono uppercase tracking-widest"
                aria-describedby="claim-code-help"
              />
              <p id="claim-code-help" className="text-xs text-muted-foreground">
                Enter the code CleanCall gave you. Codes expire after 72 hours.
              </p>
            </div>
            <Button type="submit" className="w-full" disabled={isPending || code.trim() === ""}>
              {isPending ? "Checking..." : "Claim account"}
            </Button>
          </form>
        )}

        <p className="text-center text-xs text-muted-foreground">
          Not sure which to use? Contact CleanCall and we will help you activate your
          account.
        </p>
      </div>
      <BackHome />
    </>
  );
}
