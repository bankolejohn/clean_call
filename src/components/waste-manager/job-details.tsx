import type { ReactNode } from 'react';
import type { WasteManagerJobView } from '@/types';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

/** Quantity, notes and (only when the job view provides them) customer contact details. */
export function JobDetails({ job }: { job: WasteManagerJobView }) {
  return (
    <dl className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
      <Detail label="Quantity">{job.estimated_quantity}</Detail>
      {job.bin_bag_count !== null && job.bin_bag_count !== undefined && (
        <Detail label="Bins / bags">{job.bin_bag_count}</Detail>
      )}
      {job.additional_notes && <Detail label="Notes">{job.additional_notes}</Detail>}
      {job.full_name && <Detail label="Customer">{job.full_name}</Detail>}
      {job.phone && (
        <Detail label="Phone">
          <a
            href={`tel:${job.phone}`}
            className="inline-flex min-h-11 items-center font-medium text-primary underline"
          >
            {job.phone}
          </a>
        </Detail>
      )}
    </dl>
  );
}
