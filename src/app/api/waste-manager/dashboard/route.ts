import { NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { getDashboardForCollector } from '@/lib/waste-manager/jobs';

/** GET /api/waste-manager/dashboard (Requirements 12.2, 12.3). */
export async function GET() {
  const guard = await guardApi('WASTE_MANAGER');
  if (!guard.ok) return guard.response;
  return NextResponse.json(await getDashboardForCollector(guard.ctx.collectorId ?? '', undefined, guard.ctx.userId));
}
