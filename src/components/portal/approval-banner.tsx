import type { ProviderStatus } from '@/types';

export type ApprovalBannerTone = 'info' | 'danger';

export interface ApprovalBannerContent {
  tone: ApprovalBannerTone;
  message: string;
}

export const AWAITING_APPROVAL_MESSAGE =
  'Your account is awaiting approval. You can update your profile, but you cannot accept collection requests yet.';

/**
 * Pure helper: the banner (if any) for a Waste Manager's approval state
 * (Requirements 4.5, 4.6, 26.1, 26.3). Active shows nothing. An unknown or
 * missing status is treated as not approved.
 */
export function approvalBannerFor(
  status: ProviderStatus | null | undefined,
): ApprovalBannerContent | null {
  switch (status) {
    case 'Active':
      return null;
    case 'Suspended':
      return {
        tone: 'danger',
        message:
          'Your account is suspended. All request operations are unavailable. Please contact CleanCall support.',
      };
    case 'Rejected':
      return {
        tone: 'danger',
        message:
          'Your registration was not approved. All request operations are unavailable. Please contact CleanCall support.',
      };
    default:
      return { tone: 'info', message: AWAITING_APPROVAL_MESSAGE };
  }
}

export function ApprovalBanner({ status }: { status: ProviderStatus | null | undefined }) {
  const banner = approvalBannerFor(status);
  if (!banner) return null;
  const color =
    banner.tone === 'danger'
      ? 'border-destructive/40 bg-destructive/10 text-destructive'
      : 'border-amber-300 bg-amber-50 text-amber-900';
  return (
    <div role="status" data-testid="approval-banner" className={`mb-4 rounded-md border px-4 py-3 text-sm ${color}`}>
      {banner.message}
    </div>
  );
}
