import type { ReactNode } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import type {
  CustomerRequestView,
  EligibleRequestView,
  RequestStatus,
  WasteManagerJobView,
} from '@/types';
import { StatusBadge } from './status-badge';

export type RequestCardData =
  | CustomerRequestView
  | WasteManagerJobView
  | EligibleRequestView
  | (Pick<CustomerRequestView, 'id' | 'request_number' | 'status'> &
      Partial<CustomerRequestView>);

export interface RequestCardProps {
  request: RequestCardData;
  /** Assigned Waste Manager's display name, shown only when provided. */
  assignedWasteManagerName?: string | null;
  /** Slot for action buttons (use min-h-11 touch targets). */
  actions?: ReactNode;
  className?: string;
}

interface Whitelisted {
  request_number: string;
  status: RequestStatus;
  waste_type?: string;
  lga?: string;
  pickup_address?: string;
  preferred_pickup_date?: string;
  preferred_pickup_time?: string;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

/** Copy only the whitelisted display fields; anything else on the object is ignored. */
function pick(r: RequestCardData): Whitelisted {
  const o = r as unknown as Record<string, unknown>;
  return {
    request_number: String(o.request_number ?? ''),
    status: o.status as RequestStatus,
    waste_type: str(o.waste_type),
    lga: str(o.lga),
    pickup_address: str(o.pickup_address),
    preferred_pickup_date: str(o.preferred_pickup_date),
    preferred_pickup_time: str(o.preferred_pickup_time),
  };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Mobile-first request card for customer and Waste Manager lists. Renders only
 * whitelisted fields that are present on the supplied object.
 */
export function RequestCard({ request, assignedWasteManagerName, actions, className }: RequestCardProps) {
  const r = pick(request);
  const location = [r.pickup_address, r.lga].filter(Boolean).join(', ');
  const when = [r.preferred_pickup_date, r.preferred_pickup_time].filter(Boolean).join(' · ');
  const manager = str(assignedWasteManagerName);

  return (
    <Card className={className} data-testid="request-card">
      <CardContent className="min-w-0 space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-base font-semibold text-foreground">
            {r.request_number}
          </h3>
          <StatusBadge status={r.status} />
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {r.waste_type && <Field label="Waste type">{r.waste_type}</Field>}
          {location && <Field label="Location">{location}</Field>}
          {when && <Field label="Preferred pickup">{when}</Field>}
          {manager && <Field label="Waste Manager">{manager}</Field>}
        </dl>
        {actions && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{actions}</div>}
      </CardContent>
    </Card>
  );
}
