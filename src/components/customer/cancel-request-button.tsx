'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { cancelCustomerRequest } from '@/lib/actions/cancel-customer-request';

export interface CancelRequestButtonProps {
  requestId: string;
}

/**
 * Cancel control with an explicit confirmation step. Rendered only for cancellable
 * statuses by the page; the server action enforces the rule regardless.
 */
export function CancelRequestButton({ requestId }: CancelRequestButtonProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await cancelCustomerRequest(requestId);
      if (result.success) {
        setConfirming(false);
        router.refresh();
      } else {
        setError(result.error ?? 'We could not cancel this request. Please try again.');
        setConfirming(false);
      }
    });
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {confirming ? (
        <div role="group" aria-label="Confirm cancellation" className="space-y-3 rounded-md border border-border p-4">
          <p className="text-sm text-foreground">Are you sure you want to cancel this request?</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="destructive" className="min-h-11" disabled={pending} onClick={confirm}>
              {pending ? 'Cancelling…' : 'Yes, cancel request'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Keep request
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
        >
          Cancel request
        </Button>
      )}
    </div>
  );
}
