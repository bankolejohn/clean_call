import { NextRequest, NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { listRequestsForCustomer } from '@/lib/customer/queries';

/** GET /api/customer/requests?view=All|Pending|Active|Completed|Cancelled&page=1 (Requirements 9.1-9.5). */
export async function GET(request: NextRequest) {
  const guard = await guardApi('CUSTOMER');
  if (!guard.ok) return guard.response;
  const sp = request.nextUrl.searchParams;
  const page = parseInt(sp.get('page') || '1', 10);
  const result = await listRequestsForCustomer(guard.ctx.customerId ?? '', sp.get('view') || 'All', page);
  return NextResponse.json(result);
}
