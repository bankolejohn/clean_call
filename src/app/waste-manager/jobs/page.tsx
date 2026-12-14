// Waste Manager My Jobs (Requirements 16.2, 16.4, 17.1, 17.2). Server component.
import Link from 'next/link';
import { RequestCard } from '@/components/portal/request-card';
import { JobActions } from '@/components/waste-manager/job-actions';
import { JobDetails } from '@/components/waste-manager/job-details';
import { getSessionContext } from '@/lib/auth/session-context';
import { listMyJobs, JOB_VIEWS, type JobView } from '@/lib/waste-manager/jobs';
import { WASTE_MANAGER_ROUTES } from '@/lib/constants/routes';

export const dynamic = 'force-dynamic';

function parseView(value: string | string[] | undefined): JobView {
  const raw = Array.isArray(value) ? value[0] : value;
  return (JOB_VIEWS as readonly string[]).includes(raw ?? '') ? (raw as JobView) : 'Accepted';
}

function parsePage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export default async function MyJobsPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string | string[]; page?: string | string[] }>;
}) {
  const params = (await searchParams) ?? {};
  const view = parseView(params.view);
  const [result, ctx] = await Promise.all([listMyJobs(view, parsePage(params.page)), getSessionContext()]);
  const canAct = ctx?.collectorStatus === 'Active';
  const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">My Jobs</h1>
      <nav aria-label="Job views" className="flex flex-wrap gap-2">
        {JOB_VIEWS.map((v) => (
          <Link
            key={v}
            href={`${WASTE_MANAGER_ROUTES.jobs}?view=${v}`}
            aria-current={v === view ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium ${
              v === view ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'
            }`}
          >
            {v}
          </Link>
        ))}
      </nav>
      {result.items.length === 0 ? (
        <p className="rounded-md border p-4 text-sm text-muted-foreground">No {view.toLowerCase()} jobs.</p>
      ) : (
        <ul className="space-y-4">
          {result.items.map((job) => (
            <li key={job.id}>
              <RequestCard
                request={job}
                actions={
                  <>
                    <JobDetails job={job} />
                    <Link
                      href={`${WASTE_MANAGER_ROUTES.jobs}/${job.id}`}
                      className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
                    >
                      View details
                    </Link>
                    <JobActions requestId={job.id} status={job.status} canAct={canAct} />
                  </>
                }
              />
            </li>
          ))}
        </ul>
      )}
      {totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
          {result.page > 1 ? (
            <Link
              href={`${WASTE_MANAGER_ROUTES.jobs}?view=${view}&page=${result.page - 1}`}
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
              href={`${WASTE_MANAGER_ROUTES.jobs}?view=${view}&page=${result.page + 1}`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline"
            >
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
