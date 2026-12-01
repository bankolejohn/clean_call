import type { ReactNode } from 'react';
import type { Notification } from '@/types';

/** Relative time for recent items, otherwise a readable date. */
export function formatNotificationTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = now.getTime() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} day${day === 1 ? '' : 's'} ago`;
  return d.toLocaleDateString('en-NG', { dateStyle: 'medium' });
}

export interface NotificationListProps {
  notifications: Notification[];
  /** Renders a per-item action (e.g. a 44px "Mark read" button), only for unread items. */
  renderMarkRead?: (notification: Notification) => ReactNode;
  /** Renders extra content (e.g. a request link) for every item, read or unread. */
  renderExtra?: (notification: Notification) => ReactNode;
  /** Reference time for relative formatting (testing). */
  now?: Date;
  emptyMessage?: string;
  className?: string;
}

/** Presentational list of in-app notifications with read/unread styling. */
export function NotificationList({
  notifications,
  renderMarkRead,
  renderExtra,
  now,
  emptyMessage = 'You have no notifications.',
  className,
}: NotificationListProps) {
  if (notifications.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <ul className={`space-y-3 ${className ?? ''}`} aria-label="Notifications">
      {notifications.map((n) => {
        const unread = n.read_at === null;
        return (
          <li
            key={n.id}
            data-read={unread ? 'false' : 'true'}
            className={`min-w-0 rounded-lg border p-4 ${
              unread ? 'border-primary/40 bg-primary/5' : 'border-border bg-background'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3
                className={`min-w-0 break-words text-sm ${
                  unread ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground'
                }`}
              >
                {unread && <span className="mr-2 text-xs font-semibold text-primary">Unread</span>}
                {n.title}
              </h3>
              <time dateTime={n.created_at} className="text-xs text-muted-foreground">
                {formatNotificationTime(n.created_at, now)}
              </time>
            </div>
            <p className="mt-1 break-words text-sm text-muted-foreground">{n.message}</p>
            {renderExtra && <div className="mt-2">{renderExtra(n)}</div>}
            {unread && renderMarkRead && <div className="mt-3">{renderMarkRead(n)}</div>}
          </li>
        );
      })}
    </ul>
  );
}
