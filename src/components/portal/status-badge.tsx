import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { RequestStatus } from '@/types';

/** Human-friendly, distinct label for each request status (DISPUTED is neutral). */
export const STATUS_LABELS: Record<RequestStatus, string> = {
  PENDING: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  ASSIGNED: 'Assigned',
  ACCEPTED: 'Accepted',
  EN_ROUTE: 'En Route',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  DISPUTED: 'Disputed',
};

/** Small leading glyph so meaning never relies on color alone. */
const STATUS_GLYPHS: Record<RequestStatus, string> = {
  PENDING: '○',
  UNDER_REVIEW: '◔',
  ASSIGNED: '◑',
  ACCEPTED: '◕',
  EN_ROUTE: '➜',
  COMPLETED: '✓',
  CANCELLED: '✕',
  DISPUTED: '!',
};

const STATUS_STYLES: Record<RequestStatus, string> = {
  PENDING: 'border-border bg-muted text-muted-foreground',
  UNDER_REVIEW: 'border-primary/30 bg-primary/10 text-primary',
  ASSIGNED: 'border-primary/30 bg-primary/10 text-primary',
  ACCEPTED: 'border-primary/30 bg-primary/10 text-primary',
  EN_ROUTE: 'border-transparent bg-primary text-primary-foreground',
  COMPLETED: 'border-transparent bg-primary text-primary-foreground',
  CANCELLED: 'border-destructive/40 bg-destructive/10 text-destructive',
  DISPUTED: 'border-border bg-secondary text-secondary-foreground',
};

export interface StatusBadgeProps {
  status: RequestStatus;
  className?: string;
}

/** Status pill with a text label and glyph (not color-only). */
export function StatusBadge({ status, className }: StatusBadgeProps) {
  const label = STATUS_LABELS[status];
  return (
    <Badge
      data-status={status}
      className={cn('max-w-full gap-1 whitespace-normal break-words', STATUS_STYLES[status], className)}
    >
      <span aria-hidden="true">{STATUS_GLYPHS[status]}</span>
      <span>
        <span className="sr-only">Status: </span>
        {label}
      </span>
    </Badge>
  );
}
