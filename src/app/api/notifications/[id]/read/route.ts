import { NextRequest, NextResponse } from 'next/server';
import { guardApi, notFoundResponse } from '@/lib/auth/guard';
import { markReadForUser } from '@/lib/notifications/queries';

/**
 * POST /api/notifications/[id]/read: sets read_at on the session user's own
 * notification. Foreign, malformed and missing ids share one 404 (Requirement 19.7).
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardApi('CUSTOMER', 'WASTE_MANAGER');
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const ok = await markReadForUser(guard.ctx.userId, id);
  if (!ok) return notFoundResponse();
  return NextResponse.json({ success: true });
}
