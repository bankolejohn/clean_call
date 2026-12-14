'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { markNotificationRead, markAllNotificationsRead } from '@/lib/actions/notifications';

/** Per-item "Mark as read" control (44px target). Refreshes the server page on success. */
export function MarkReadButton({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function onClick() {
    setError(null);
    startTransition(async () => {
      const result = await markNotificationRead(id);
      if (result.success) router.refresh();
      else setError(result.error ?? 'We could not update this notification. Please try again.');
    });
  }
  return (
    <div>
      <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={onClick}>
        {pending ? 'Marking...' : 'Mark as read'}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** "Mark all as read" control. */
export function MarkAllReadButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function onClick() {
    setError(null);
    startTransition(async () => {
      const result = await markAllNotificationsRead();
      if (result.success) router.refresh();
      else setError(result.error ?? 'We could not update your notifications. Please try again.');
    });
  }
  return (
    <div>
      <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={onClick}>
        {pending ? 'Marking...' : 'Mark all as read'}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
