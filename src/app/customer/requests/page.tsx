import Link from 'next/link';
import { RequestCard } from '@/components/portal/request-card';
import { CUSTOMER_VIEWS, listCustomerRequests, type CustomerView } from '@/lib/customer/queries';

interface PageProps {
  searchParams?: Promise<{ view?: string; page?: string; created?: string }>;
}

const EMPTY_TEXT: Record<CustomerView, string> = {
  All: "You haven't made any requests yet.",
  Pending: 'You have no pending requests.',
  Active: 'You have no active requests.',
  Completed: 'You have no completed requests.',
  Cancelled: 'You have no cancelled requests.',
};

function href(view: CustomerView, page: number): string {
  const p = new URLSearchParams();
  if (view !== 'All') p.set('view', view);
  if (page > 1) p.set('page', String(page));
  const qs = p.toString();
  return qs ? `/customer/requests?${qs}` : '/customer/requests';
}

export default async function CustomerRequestsPage({ searchParams }: PageProps) {
  const sp = (await searchParams) ?? {};
  const view = (CUSTOMER_VIEWS as readonly string[]).includes(sp.view ?? '') ? (sp.view as CustomerView) : 'All';
  const pageNum = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const data = await listCustomerRequests(view, pageNum);
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <h1 className="text-2xl font-semibold">My Requests</h1>

      {sp.created && (
        <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
          Your request has been created.
        </p>
      )}

      <nav aria-label="Request views" className="-mx-1 flex gap-1 overflow-x-auto px-1">
        {CUSTOMER_VIEWS.map((v) => (
          <Link
            key={v}
            href={href(v, 1)}
            aria-current={v === data.view ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-4 text-sm ${
              v === data.view ? 'bg-primary text-primary-foreground' : 'border border-border text-foreground'
            }`}
          >
            {v}
          </Link>
        ))}
      </nav>

      {data.items.length === 0 ? (
        <div className="rounded-md border border-border p-6 text-center">
          <p className="text-muted-foreground">{EMPTY_TEXT[data.view]}</p>
          {data.view === 'All' && (
            <Link
              href="/customer/request-pickup"
              className="mt-3 inline-flex min-h-11 items-center text-primary underline"
            >
              Request a pickup
            </Link>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {data.items.map((item) => (
            <li key={item.id} className="space-y-2">
              <RequestCard request={item} assignedWasteManagerName={item.waste_manager_business_name} />
              <Link
                href={`/customer/requests/${item.id}`}
                className="inline-flex min-h-11 items-center text-sm text-primary underline"
              >
                View details
                <span className="sr-only"> for {item.request_number}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
          {data.page > 1 ? (
            <Link href={href(data.view, data.page - 1)} className="inline-flex min-h-11 items-center text-primary underline">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            Page {data.page} of {totalPages}
          </span>
          {data.page < totalPages ? (
            <Link href={href(data.view, data.page + 1)} className="inline-flex min-h-11 items-center text-primary underline">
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
