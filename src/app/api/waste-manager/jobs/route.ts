import { NextRequest, NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { listJobsForCollector } from '@/lib/waste-manager/jobs';

/** GET /api/waste-manager/jobs?view=&page= (Requirements 16.1, 16.2, 16.4). */
export async function GET(request: NextRequest) {
  const guard = await guardApi('WASTE_MANAGER');
  if (!guard.ok) return guard.response;
  const sp = request.nextUrl.searchParams;
  const page = Number(sp.get('page') ?? '1');
  return NextResponse.json(await listJobsForCollector(guard.ctx.collectorId ?? '', sp.get('view') ?? 'Accepted', page));
}
