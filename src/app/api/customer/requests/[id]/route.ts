import { NextRequest, NextResponse } from 'next/server';
import { guardApi, notFoundResponse } from '@/lib/auth/guard';
import { getRequestDetailForCustomer } from '@/lib/customer/queries';

/** GET /api/customer/requests/[id]: own request only; foreign, guest and missing ids share one 404. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardApi('CUSTOMER');
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const detail = await getRequestDetailForCustomer(guard.ctx.customerId ?? '', id);
  if (!detail) return notFoundResponse();
  return NextResponse.json(detail);
}
