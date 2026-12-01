import { NextRequest, NextResponse } from 'next/server';
import { guardApi, notFoundResponse } from '@/lib/auth/guard';
import { getJobDetailForCollector } from '@/lib/waste-manager/jobs';

/** GET /api/waste-manager/jobs/[id]: own job only; foreign, unassigned and missing ids share one 404. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardApi('WASTE_MANAGER');
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const job = await getJobDetailForCollector(guard.ctx.collectorId ?? '', id);
  if (!job) return notFoundResponse();
  return NextResponse.json(job);
}
