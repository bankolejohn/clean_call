/**
 * Admin Claim_Code issuance shared by the customer and collector routes
 * (Requirements 2.9, 2.17, 21.4, 22.3, 22.4).
 *
 * Only the sha256 hash and expiry are stored. The plaintext is returned to the
 * caller once and is never logged or placed in activity metadata.
 */
import { NextResponse } from 'next/server';
import { guardApi } from '@/lib/auth/guard';
import { createServiceClient } from '@/lib/supabase/service';
import { computeExpiry, generateClaimCode, hashClaimCode } from '@/lib/auth/claim-codes';
import { recordActivity } from '@/lib/utils/activity-log';

export type ClaimRecordKind = 'CUSTOMER' | 'COLLECTOR';

const CONFIG = {
  CUSTOMER: { table: 'customers', column: 'customer_id', label: 'customer' },
  COLLECTOR: { table: 'collectors', column: 'collector_id', label: 'collector' },
} as const;

const ERROR_BODY = { error: 'An unexpected error occurred. Please try again.' };

export async function issueClaimCode(kind: ClaimRecordKind, recordId: string): Promise<NextResponse> {
  const guard = await guardApi('ADMIN');
  if (!guard.ok) return guard.response;

  const { table, column, label } = CONFIG[kind];
  const service = createServiceClient();

  const { data: record, error: recordError } = await service
    .from(table)
    .select('id')
    .eq('id', recordId)
    .maybeSingle();
  if (recordError) return NextResponse.json(ERROR_BODY, { status: 500 });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: link, error: linkError } = await service
    .from('account_links')
    .select('id')
    .eq(column, recordId)
    .maybeSingle();
  if (linkError) return NextResponse.json(ERROR_BODY, { status: 500 });
  if (link) {
    return NextResponse.json(
      { error: `This ${label} record is already linked to an account.` },
      { status: 409 }
    );
  }

  const now = new Date();
  const expiresAt = computeExpiry(now);

  // Reissue invalidates every earlier unused code for this record (Req 2.17).
  const { error: invalidateError } = await service
    .from('claim_codes')
    .update({ used_at: now.toISOString() })
    .eq(column, recordId)
    .is('used_at', null);
  if (invalidateError) return NextResponse.json(ERROR_BODY, { status: 500 });

  const code = generateClaimCode();
  const { error: insertError } = await service.from('claim_codes').insert({
    record_kind: kind,
    [column]: recordId,
    code_hash: hashClaimCode(code),
    expires_at: expiresAt.toISOString(),
  });
  if (insertError) return NextResponse.json(ERROR_BODY, { status: 500 });

  await recordActivity(
    service,
    'claim_code_issued',
    `Claim code issued for ${label} record`,
    { record_kind: kind, record_id: recordId, expires_at: expiresAt.toISOString() },
    { actorUserId: guard.ctx.userId, actorRole: 'ADMIN' }
  );

  return NextResponse.json(
    { code, expiresAt: expiresAt.toISOString() },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
