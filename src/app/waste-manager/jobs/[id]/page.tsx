// Waste Manager job detail (Requirements 16, 17, 31). Server component.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RequestCard } from '@/components/portal/request-card';
import { RequestTimeline } from '@/components/portal/request-timeline';
import { JobActions } from '@/components/waste-manager/job-actions';
import { JobDetails } from '@/components/waste-manager/job-details';
import { getSessionContext } from '@/lib/auth/session-context';
import { getMyJobDetail } from '@/lib/waste-manager/jobs';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';

export const dynamic = 'force-dynamic';

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getMyJobDetail(id);
  if (!job) notFound();
  const ctx = await getSessionContext();
  const canAct = ctx?.collectorStatus === 'Active';

  return (
    <div className="space-y-4">
      <Link
        href={WASTE_MANAGER_ROUTES.jobs}
        className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
      >
        Back to My Jobs
      </Link>
      <RequestCard
        request={job}
        actions={
          <>
            <JobDetails job={job} />
            <JobActions requestId={job.id} status={job.status} canAct={canAct} />
          </>
        }
      />
      <section aria-labelledby="timeline-heading" className="space-y-3">
        <h2 id="timeline-heading" className="text-lg font-semibold">
          Progress
        </h2>
        <RequestTimeline
          status={job.status}
          timestamps={{
            assigned_at: job.assigned_at,
            accepted_at: job.accepted_at,
            en_route_at: job.en_route_at,
            completed_at: job.completed_at,
            cancelled_at: job.cancelled_at,
          }}
        />
      </section>
    </div>
  );
}
