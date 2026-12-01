'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { acceptRequest } from '@/lib/actions/accept-collection-request';
import { declineRequest } from '@/lib/actions/decline-collection-request';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';

export interface RequestActionsProps {
  requestId: string;
}

/** Accept / Decline controls for one available request. Sends only the request id. */
export function RequestActions({ requestId }: RequestActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function run(kind: 'accept' | 'decline') {
    setError(null);
    startTransition(async () => {
      const result =
        kind === 'accept' ? await acceptRequest(requestId) : await declineRequest(requestId);
      if (result.success) {
        if (kind === 'accept') {
          router.push(WASTE_MANAGER_ROUTES.jobs);
        } else {
          router.refresh();
        }
        return;
      }
      setConfirming(false);
      setError(result.error ?? 'Something went wrong. Please try again.');
      router.refresh();
    });
  }

  return (
    <div className="w-full space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        {confirming ? (
          <>
            <p className="text-sm text-foreground sm:flex-1 sm:self-center">
              Decline this request? It will be hidden from your list.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11 w-full sm:w-auto"
              disabled={pending}
              onClick={() => run('decline')}
            >
              Confirm decline
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              className="min-h-11 w-full sm:w-auto"
              disabled={pending}
              onClick={() => run('accept')}
            >
              Accept
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full sm:w-auto"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              Decline
            </Button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
