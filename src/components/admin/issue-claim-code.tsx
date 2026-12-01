"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface IssueClaimCodeProps {
  entity: "customer" | "collector";
  id: string;
  /** True when the record already has a linked account. */
  hasAccount: boolean;
}

interface IssuedCode {
  code: string;
  expiresAt: string;
}

function errorMessage(status: number): string {
  if (status === 409) return "Account already activated. No claim code is needed.";
  if (status === 404) return "This record could not be found. It may have been removed.";
  return "Something went wrong while issuing the claim code. Please try again.";
}

/**
 * Admin control that issues a one-time claim code (Requirements 2.9, 21.4, 22.4).
 *
 * The plaintext code lives only in component state: it is never written to
 * storage, the URL, or the console, and it is cleared on close or unmount.
 */
export function IssueClaimCode({ entity, id, hasAccount }: IssueClaimCodeProps) {
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [hasIssuedBefore, setHasIssuedBefore] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (hasAccount) {
    return <p className="text-sm text-muted-foreground">Account already activated</p>;
  }

  async function issue() {
    setConfirming(false);
    setError(null);
    setCopied(false);
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/${entity}s/${encodeURIComponent(id)}/claim-code`, {
        method: "POST",
      });
      if (res.status !== 201) {
        setIssued(null);
        setError(errorMessage(res.status));
        return;
      }
      const body = (await res.json()) as Partial<IssuedCode>;
      if (typeof body.code !== "string" || typeof body.expiresAt !== "string") {
        setError(errorMessage(500));
        return;
      }
      setIssued({ code: body.code, expiresAt: body.expiresAt });
      setHasIssuedBefore(true);
    } catch {
      setError(errorMessage(500));
    } finally {
      setLoading(false);
    }
  }

  function onPress() {
    if (hasIssuedBefore) {
      setConfirming(true);
      return;
    }
    void issue();
  }

  async function copy() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied(true);
    } catch {
      setError("Could not copy the code. Select it and copy it manually.");
    }
  }

  function close() {
    setIssued(null);
    setCopied(false);
  }

  const expiry = issued ? new Date(issued.expiresAt) : null;
  const expiryText =
    expiry && !Number.isNaN(expiry.getTime()) ? expiry.toLocaleString() : issued?.expiresAt;

  return (
    <div className="space-y-3">
      <Button type="button" variant="outline" onClick={onPress} disabled={loading}>
        {loading ? "Issuing…" : "Issue claim code"}
      </Button>

      {confirming && (
        <div role="alertdialog" aria-label="Confirm reissue" className="space-y-2 rounded-md border p-3">
          <p className="text-sm">
            Issuing a new code invalidates any earlier claim codes for this record. Continue?
          </p>
          <div className="flex gap-2">
            <Button type="button" onClick={() => void issue()}>
              Yes, issue new code
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {issued && (
        <div role="status" className="space-y-3 rounded-md border bg-muted/40 p-4">
          <p className="break-all font-mono text-2xl font-bold tracking-wider" data-testid="claim-code">
            {issued.code}
          </p>
          <p className="text-sm">Expires: {expiryText}</p>
          <p className="text-sm text-muted-foreground">
            This code is shown only once. Share it with the customer through a trusted channel
            such as a phone call. It expires in 72 hours.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy code"}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
