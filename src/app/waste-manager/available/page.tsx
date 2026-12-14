import Link from 'next/link';
import { RequestCard } from '@/components/portal/request-card';
import { RequestActions } from '@/components/waste-manager/request-actions';
import { listAvailableRequests } from '@/lib/waste-manager/available-requests';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';
import type { EligibleRequestView } from '@/types';

export const dynamic = 'force-dynamic';

const EMPTY_AVAILABLE_MESSAGE = 'No requests match your service areas right now';

function parsePage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function RequestDetails({ request }: { request: EligibleRequestView }) {
  return (
    <dl className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
      <Detail label="Quantity">{request.estimated_quantity}</Detail>
      {request.bin_bag_count !== null && request.bin_bag_count !== undefined && (
        <Detail label="Bins / bags">{request.bin_bag_count}</Detail>
      )}
      {request.additional_notes && <Detail label="Notes">{request.additional_notes}</Detail>}
    </dl>
  );
}

export default async function AvailableRequestsPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string | string[] }>;
}) {
  const params = (await searchParams) ?? {};
  const result = await listAvailableRequests(parsePage(params.page));
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Available Requests</h1>

      {result.message ? (
        <div role="status" className="space-y-2 rounded-md border bg-muted p-4">
          <p className="text-sm text-foreground">{result.message}</p>
          <Link
            href={WASTE_MANAGER_ROUTES.profile}
            className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
          >
            Go to your profile
          </Link>
        </div>
      ) : result.items.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">
          {EMPTY_AVAILABLE_MESSAGE}
        </p>
      ) : (
        <>
          <ul className="space-y-4">
            {result.items.map((request) => (
              <li key={request.id}>
                <RequestCard
                  request={request}
                  actions={
                    <>
                      <RequestDetails request={request} />
                      <RequestActions requestId={request.id} />
                    </>
                  }
                />
              </li>
            ))}
          </ul>
          {totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
              {result.page > 1 ? (
                <Link
                  href={`${WASTE_MANAGER_ROUTES.available}?page=${result.page - 1}`}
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
                  href={`${WASTE_MANAGER_ROUTES.available}?page=${result.page + 1}`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
                >
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
