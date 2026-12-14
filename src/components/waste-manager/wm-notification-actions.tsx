'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { markNotificationRead, markAllNotificationsRead } from '@/lib/actions/notifications';

const FAILED = 'Something went wrong. Please try again.';

/** "Mark as read" for one notification. Sends only the notification id. */
export function MarkReadButton({ notificationId }: { notificationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    startTransition(async () => {
      const result = await markNotificationRead(notificationId);
      if (result.success) {
        router.refresh();
        return;
      }
      setError(result.error ?? FAILED);
    });
  }

  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={run}>
        Mark as read
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** "Mark all as read" for the signed-in user's notifications. */
export function MarkAllReadButton({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    startTransition(async () => {
      const result = await markAllNotificationsRead();
      if (result.success) {
        router.refresh();
        return;
      }
      setError(result.error ?? FAILED);
    });
  }

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full sm:w-auto"
        disabled={pending || disabled}
        onClick={run}
      >
        Mark all as read
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
