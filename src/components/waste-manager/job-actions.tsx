'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { acceptRequest } from '@/lib/actions/accept-collection-request';
import { markEnRoute, markCompleted } from '@/lib/actions/update-job-status';
import { MESSAGES } from '@/lib/constants/messages';
import type { RequestStatus } from '@/types';
export interface JobActionsProps {
  requestId: string;
  status: RequestStatus;
  /** False when the Waste Manager is not Active: actions are hidden and the approval message shown. */
  canAct: boolean;
}
/** Status-driven job controls. Sends only the request id; the server re-checks everything. */
export function JobActions({ requestId, status, canAct }: JobActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actionable = status === 'ASSIGNED' || status === 'ACCEPTED' || status === 'EN_ROUTE';
  if (!actionable) return null;
  if (!canAct) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {MESSAGES.WASTE_MANAGER_NOT_APPROVED}
      </p>
    );
  }
  function run(fn: (id: string) => Promise<{ success: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await fn(requestId);
      if (result.success) {
        setConfirming(false);
        router.refresh();
        return;
      }
      setConfirming(false);
      setError(result.error ?? 'Something went wrong. Please try again.');
    });
  }
  const big = 'min-h-12 w-full text-base sm:w-auto';
  return (
    <div className="w-full space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        {status === 'ASSIGNED' && (
          <Button type="button" className={big} disabled={pending} onClick={() => run(acceptRequest)}>
            Accept job
          </Button>
        )}
        {status === 'ACCEPTED' && (
          <Button type="button" className={big} disabled={pending} onClick={() => run(markEnRoute)}>
            I&apos;m on my way
          </Button>
        )}
        {status === 'EN_ROUTE' &&
          (confirming ? (
            <>
              <p className="text-sm text-foreground sm:flex-1 sm:self-center">
                Confirm that this collection has been completed?
              </p>
              <Button type="button" className={big} disabled={pending} onClick={() => run(markCompleted)}>
                Yes, mark completed
              </Button>
              <Button
                type="button"
                variant="outline"
                className={big}
                disabled={pending}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button type="button" className={big} disabled={pending} onClick={() => setConfirming(true)}>
              Mark as completed
            </Button>
          ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
