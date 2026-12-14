import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { NotificationList } from '@/components/portal/notification-list';
import { RequestCard } from '@/components/portal/request-card';
import { CUSTOMER_ROUTES } from '@/lib/constants/routes';
import { getCustomerDashboard, type CustomerDashboard } from '@/lib/customer/queries';

export const dynamic = 'force-dynamic';

const CTA_CLASS =
  'inline-flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-6 py-3 text-base font-semibold text-primary-foreground shadow hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto';

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-3xl font-semibold text-foreground" data-testid={testId}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

export default async function CustomerDashboardPage() {
  let data: CustomerDashboard;
  try {
    data = await getCustomerDashboard();
  } catch {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <div role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          We couldn&apos;t load your dashboard right now. Please refresh the page or try again shortly.
        </div>
        <div className="mt-4">
          <Link href={CUSTOMER_ROUTES.requestPickup} className={CTA_CLASS}>
            Request Waste Pickup
          </Link>
        </div>
      </div>
    );
  }

  const upcoming = data.currentCollection ?? data.nextCollection;
  const upcomingTitle = data.currentCollection ? 'Current collection' : 'Next collection';

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 space-y-6 px-4 py-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link href={CUSTOMER_ROUTES.requestPickup} className={CTA_CLASS}>
          Request Waste Pickup
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Stat label="Active requests" value={data.activeCount} testId="active-count" />
        <Stat label="Pending requests" value={data.pendingCount} testId="pending-count" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="upcoming-heading" className="min-w-0 space-y-3">
          <h2 id="upcoming-heading" className="text-lg font-semibold">
            {upcoming ? upcomingTitle : 'Current / next collection'}
          </h2>
          {upcoming ? (
            <RequestCard request={upcoming} assignedWasteManagerName={upcoming.waste_manager_business_name} />
          ) : (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                No upcoming collection yet. Request a pickup to get started.
              </CardContent>
            </Card>
          )}
        </section>

        <section aria-labelledby="completed-heading" className="min-w-0 space-y-3">
          <h2 id="completed-heading" className="text-lg font-semibold">
            Recently completed
          </h2>
          {data.recentlyCompleted.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-sm text-muted-foreground">
                No completed pickups yet.
              </CardContent>
            </Card>
          ) : (
            <ul className="space-y-3">
              {data.recentlyCompleted.map((r) => (
                <li key={r.id}>
                  <RequestCard request={r} assignedWasteManagerName={r.waste_manager_business_name} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-lg">Recent notifications</CardTitle>
          <Link
            href={CUSTOMER_ROUTES.notifications}
            className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </CardHeader>
        <CardContent>
          <NotificationList
            notifications={data.recentNotifications}
            emptyMessage="You have no notifications yet."
          />
        </CardContent>
      </Card>
    </div>
  );
}
