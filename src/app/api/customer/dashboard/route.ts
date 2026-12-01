import { NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { getDashboardForCustomer } from '@/lib/customer/queries';

/** GET /api/customer/dashboard (Requirements 6.2, 6.3). */
export async function GET() {
  const guard = await guardApi('CUSTOMER');
  if (!guard.ok) return guard.response;
  return NextResponse.json(await getDashboardForCustomer(guard.ctx.customerId ?? '', guard.ctx.userId));
}
