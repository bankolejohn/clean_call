import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { RequestTimeline } from '@/components/portal/request-timeline';
import { StatusBadge } from '@/components/portal/status-badge';
import { Card, CardContent } from '@/components/ui/card';
import { CancelRequestButton } from '@/components/customer/cancel-request-button';
import { getCustomerRequestDetail } from '@/lib/customer/queries';
import { isCancellable } from '@/lib/utils/request-status';

interface PageProps {
  params: Promise<{ id: string }>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function fmt(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

export default async function CustomerRequestDetailPage({ params }: PageProps) {
  const { id } = await params;
  const r = await getCustomerRequestDetail(id);
  if (!r) notFound();

  const quantity = [r.estimated_quantity, r.bin_bag_count != null ? `${r.bin_bag_count} bin bags` : null]
    .filter(Boolean)
    .join(' · ');
  const created = fmt(r.created_at);
  const completed = fmt(r.completed_at);

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <Link href="/customer/requests" className="inline-flex min-h-11 items-center text-sm text-primary underline">
        Back to My Requests
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="min-w-0 break-words text-2xl font-semibold">{r.request_number}</h1>
        <StatusBadge status={r.status} />
      </div>

      <Card>
        <CardContent className="p-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Waste type">{r.waste_type}</Field>
            <Field label="Quantity">{quantity}</Field>
            <Field label="Location">{[r.pickup_address, r.lga].filter(Boolean).join(', ')}</Field>
            <Field label="Preferred pickup">
              {[r.preferred_pickup_date, r.preferred_pickup_time].filter(Boolean).join(' · ')}
            </Field>
            {r.additional_notes && <Field label="Notes">{r.additional_notes}</Field>}
            {r.waste_manager_business_name && (
              <Field label="Waste Manager">{r.waste_manager_business_name}</Field>
            )}
            {created && <Field label="Created">{created}</Field>}
            {completed && <Field label="Completed">{completed}</Field>}
          </dl>
        </CardContent>
      </Card>

      <section aria-labelledby="timeline-heading" className="space-y-3">
        <h2 id="timeline-heading" className="text-lg font-semibold">
          Progress
        </h2>
        <RequestTimeline status={r.status} timestamps={r} />
      </section>

      {isCancellable(r.status) && <CancelRequestButton requestId={r.id} />}
    </div>
  );
}
