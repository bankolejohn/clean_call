import Link from 'next/link';
import { NotificationList } from '@/components/portal/notification-list';
import { MarkAllReadButton, MarkReadButton } from '@/components/customer/customer-notification-actions';
import { listMyNotifications } from '@/lib/notifications/queries';

interface PageProps {
  searchParams?: Promise<{ page?: string }>;
}

function href(page: number): string {
  return page > 1 ? `/customer/notifications?page=${page}` : '/customer/notifications';
}

export default async function CustomerNotificationsPage({ searchParams }: PageProps) {
  const sp = (await searchParams) ?? {};
  const pageNum = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const data = await listMyNotifications(pageNum);
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Notifications</h1>
        {data.unread > 0 && <MarkAllReadButton />}
      </div>
      {data.items.length === 0 ? (
        <div className="rounded-md border border-border p-6 text-center">
          <p className="text-muted-foreground">You have no notifications yet.</p>
        </div>
      ) : (
        <NotificationList
          notifications={data.items}
          renderMarkRead={(n) => <MarkReadButton id={n.id} />}
          renderExtra={(n) =>
            n.request_id ? (
              <Link
                href={`/customer/requests/${n.request_id}`}
                className="inline-flex min-h-11 items-center text-sm text-primary underline"
              >
                View request
              </Link>
            ) : null
          }
        />
      )}
      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
          {data.page > 1 ? (
            <Link href={href(data.page - 1)} className="inline-flex min-h-11 items-center text-primary underline">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            Page {data.page} of {totalPages}
          </span>
          {data.page < totalPages ? (
            <Link href={href(data.page + 1)} className="inline-flex min-h-11 items-center text-primary underline">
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
