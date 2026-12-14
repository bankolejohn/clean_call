import type { RequestStatus } from '@/types';
import { STATUS_LABELS } from './status-badge';

/** Lifecycle timestamps (all optional; missing means not reached). */
export interface TimelineTimestamps {
  created_at?: string | null;
  reviewed_at?: string | null;
  assigned_at?: string | null;
  accepted_at?: string | null;
  en_route_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
}

export interface PortalTimelineStep {
  status: RequestStatus;
  label: string;
  state: 'done' | 'current' | 'upcoming';
  at: string | null;
}

const SEQUENCE: readonly { status: RequestStatus; field: keyof TimelineTimestamps }[] = [
  { status: 'PENDING', field: 'created_at' },
  { status: 'UNDER_REVIEW', field: 'reviewed_at' },
  { status: 'ASSIGNED', field: 'assigned_at' },
  { status: 'ACCEPTED', field: 'accepted_at' },
  { status: 'EN_ROUTE', field: 'en_route_at' },
  { status: 'COMPLETED', field: 'completed_at' },
];

/**
 * Derive steps from lifecycle timestamps. A step is done when it or a later
 * step has a timestamp (or the status is already past it); the next step is
 * current. CANCELLED appends a terminal step; DISPUTED is shown as current
 * on top of the steps reached so far.
 */
export function buildPortalTimeline(
  status: RequestStatus,
  ts: TimelineTimestamps,
): PortalTimelineStep[] {
  const stamps = SEQUENCE.map((s) => ts[s.field] ?? null);
  let last = -1;
  stamps.forEach((v, i) => {
    if (v) last = i;
  });
  const statusIndex = SEQUENCE.findIndex((s) => s.status === status);
  if (statusIndex > last) last = statusIndex;
  if (status === 'PENDING' && last < 0) last = 0;
  const finished = status === 'COMPLETED';
  const ended = status === 'CANCELLED' || status === 'DISPUTED';

  const steps: PortalTimelineStep[] = SEQUENCE.map((s, i) => {
    let state: PortalTimelineStep['state'];
    if (i < last || (i === last && finished)) state = 'done';
    else if (i === last) state = ended ? 'done' : 'current';
    else state = 'upcoming';
    if (ended && i > last) state = 'upcoming';
    return { status: s.status, label: STATUS_LABELS[s.status], state, at: stamps[i] };
  });

  if (status === 'CANCELLED') {
    steps.push({
      status: 'CANCELLED',
      label: STATUS_LABELS.CANCELLED,
      state: 'current',
      at: ts.cancelled_at ?? null,
    });
  } else if (status === 'DISPUTED') {
    steps.push({ status: 'DISPUTED', label: STATUS_LABELS.DISPUTED, state: 'current', at: null });
  }
  return steps;
}

function formatDateTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

export interface RequestTimelineProps {
  status: RequestStatus;
  timestamps: TimelineTimestamps;
  className?: string;
}

/** Accessible lifecycle timeline using the same visual language as StatusTimeline. */
export function RequestTimeline({ status, timestamps, className }: RequestTimelineProps) {
  const steps = buildPortalTimeline(status, timestamps);
  return (
    <ol
      className={`relative space-y-6 border-l border-border pl-6 ${className ?? ''}`}
      aria-label="Request status timeline"
    >
      {steps.map((step) => {
        const isCancel = step.status === 'CANCELLED';
        const dot = isCancel
          ? 'bg-destructive border-destructive'
          : step.state === 'done'
            ? 'bg-primary border-primary'
            : step.state === 'current'
              ? 'bg-background border-primary ring-2 ring-primary'
              : 'bg-background border-border';
        const text = isCancel
          ? 'text-destructive font-semibold'
          : step.state === 'upcoming'
            ? 'text-muted-foreground'
            : 'text-foreground font-medium';
        const when = formatDateTime(step.at);
        const stateText =
          step.state === 'done' ? 'completed' : step.state === 'current' ? 'current' : 'upcoming';
        return (
          <li
            key={step.status}
            data-state={step.state}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className="relative min-w-0"
          >
            <span
              className={`absolute -left-[1.9rem] mt-1 h-3.5 w-3.5 rounded-full border-2 ${dot}`}
              aria-hidden="true"
            />
            <div className="flex min-w-0 flex-col">
              <span className={`break-words text-sm ${text}`}>
                {step.label}
                <span className="sr-only"> ({stateText})</span>
                {step.state === 'current' && !isCancel && (
                  <span aria-hidden="true" className="ml-2 text-xs font-normal text-primary">
                    (current)
                  </span>
                )}
              </span>
              {when && <time className="text-xs text-muted-foreground">{when}</time>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
