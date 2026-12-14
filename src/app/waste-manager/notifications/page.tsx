import Link from 'next/link';
import { NotificationList } from '@/components/portal/notification-list';
import { MarkReadButton, MarkAllReadButton } from '@/components/waste-manager/wm-notification-actions';
import { listMyNotifications } from '@/lib/notifications/queries';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';

export const dynamic = 'force-dynamic';

const EMPTY_NOTIFICATIONS_MESSAGE = 'You have no notifications yet.';

function parsePage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export default async function WasteManagerNotificationsPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string | string[] }>;
}) {
  const params = (await searchParams) ?? {};
  const result = await listMyNotifications(parsePage(params.page));
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Notifications</h1>
        {result.unread > 0 && <MarkAllReadButton />}
      </div>

      {result.items.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">
          {EMPTY_NOTIFICATIONS_MESSAGE}
        </p>
      ) : (
        <div className="space-y-3">
          {result.items.map((n) => (
            <div key={n.id} className="min-w-0">
              <NotificationList
                notifications={[n]}
                renderMarkRead={(item) => <MarkReadButton notificationId={item.id} />}
              />
              {n.request_id && (
                <Link
                  href={`${WASTE_MANAGER_ROUTES.jobs}/${n.request_id}`}
                  className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
                >
                  View job
                </Link>
              )}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
          {result.page > 1 ? (
            <Link
              href={`${WASTE_MANAGER_ROUTES.notifications}?page=${result.page - 1}`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
            >
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            Page {result.page} of {totalPages}
          </span>
          {result.page < totalPages ? (
            <Link
              href={`${WASTE_MANAGER_ROUTES.notifications}?page=${result.page + 1}`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
            >
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
