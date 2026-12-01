import { NextRequest } from 'next/server';
import { issueClaimCode } from '@/lib/auth/issue-claim-code';

/**
 * POST /api/admin/customers/[id]/claim-code
 * Issues a single-use 72h Claim_Code for an unlinked customer record.
 * _Requirements: 2.9, 2.17, 21.4, 22.3, 22.4_
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return issueClaimCode('CUSTOMER', id);
}
