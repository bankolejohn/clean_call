// Waste Manager dashboard (Requirements 12.2, 12.3). Server component.
// Counts and activity are scoped to the signed-in Waste Manager by the loader.
// Nothing about money is shown here (Requirement 12.3).
import Link from 'next/link';
import { getSessionContext } from '@/lib/auth/session-context';
import { getWasteManagerDashboard, type WasteManagerDashboard } from '@/lib/waste-manager/jobs';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';
import { NotificationList, formatNotificationTime } from '@/components/portal/notification-list';
import { StatusBadge } from '@/components/portal/status-badge';

const CARD = 'flex min-h-[44px] min-w-0 flex-col justify-between rounded-lg border p-4';

function StatCard({
  label,
  value,
  href,
  emphasized = false,
  hint,
}: {
  label: string;
  value: number;
  href?: string;
  emphasized?: boolean;
  hint?: string;
}) {
  const tone = emphasized ? 'border-primary bg-primary/5' : 'border-border bg-background';
  const body = (
    <>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="mt-1 text-3xl font-semibold">{value}</span>
      {hint && <span className="mt-1 text-xs text-muted-foreground">{hint}</span>}
    </>
  );
  if (!href) return <div className={`${CARD} ${tone}`}>{body}</div>;
  return (
    <Link href={href} className={`${CARD} ${tone} hover:bg-muted focus-visible:outline focus-visible:outline-2`}>
      {body}
    </Link>
  );
}

export default async function WasteManagerDashboardPage() {
  const ctx = await getSessionContext();
  const isActive = ctx?.collectorStatus === 'Active';

  let data: WasteManagerDashboard | null = null;
  try {
    data = await getWasteManagerDashboard();
  } catch {
    data = null;
  }

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          We could not load your dashboard right now. Please refresh the page or try again shortly.
        </p>
      </div>
    );
  }

  const notifications = data.notifications ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 space-y-6 px-4 py-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>

      <section aria-label="Summary" className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
        <StatCard
          label="Available requests"
          value={data.eligibleCount}
          href={WASTE_MANAGER_ROUTES.available}
          emphasized={isActive}
        />
        <StatCard
          label="Active jobs"
          value={data.activeJobs}
          href={`${WASTE_MANAGER_ROUTES.jobs}?view=Active`}
        />
        <StatCard label="Completed jobs" value={data.completedJobs} />
      </section>

      {!isActive && (
        <p className="rounded-lg border border-border bg-muted p-4 text-sm" data-testid="pending-approval-note">
          Available requests can be accepted once your account is approved. Until then, you can keep your
          profile up to date.
        </p>
      )}

      <section aria-labelledby="recent-activity" className="space-y-3">
        <h2 id="recent-activity" className="text-lg font-semibold">
          Recent activity
        </h2>
        {data.recentActivity.length === 0 ? (
          <p className="text-sm text-muted-foreground">No recent activity yet.</p>
        ) : (
          <ul className="space-y-2">
            {data.recentActivity.map((a) => (
              <li
                key={`${a.request_id}-${a.at}`}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
              >
                <span className="min-w-0 break-words text-sm font-medium">{a.request_number}</span>
                <StatusBadge status={a.status} />
                <time dateTime={a.at} className="text-xs text-muted-foreground">
                  {formatNotificationTime(a.at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="recent-notifications" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="recent-notifications" className="text-lg font-semibold">
            Recent notifications
          </h2>
          <Link
            href={WASTE_MANAGER_ROUTES.notifications}
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </div>
        <NotificationList notifications={notifications} emptyMessage="You have no notifications yet." />
      </section>
    </div>
  );
}
