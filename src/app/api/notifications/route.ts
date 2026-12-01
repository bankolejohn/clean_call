import { NextRequest, NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { listNotificationsForUser } from '@/lib/notifications/queries';

/** GET /api/notifications?page=1: the session user's own notifications only (Requirement 19.6). */
export async function GET(request: NextRequest) {
  const guard = await guardApi('CUSTOMER', 'WASTE_MANAGER');
  if (!guard.ok) return guard.response;
  const page = parseInt(request.nextUrl.searchParams.get('page') || '1', 10);
  const result = await listNotificationsForUser(guard.ctx.userId, page);
  return NextResponse.json(result);
}
