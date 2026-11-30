// Server-side session identity (Requirements 1.3-1.6, 5.2, 5.3, 25.6).
//
// The ONLY place role, customerId and collectorId are computed. Inputs are:
//   1. the user verified by supabase.auth.getUser() (a network-verified JWT,
//      never the unverified cookie session),
//   2. that user's verified app_metadata.role claim,
//   3. the account_links row (and collectors.status) keyed by the verified user id.
// user_metadata, request bodies, query strings and headers are never read.

import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';
import { deriveRole } from '@/lib/auth/derive-role';
import type { ProviderStatus, SessionContext } from '@/types';

const NO_ROLE = (userId: string): SessionContext => ({
  userId,
  role: null,
  customerId: null,
  collectorId: null,
  collectorStatus: null,
});

/**
 * Returns the server-verified session context, or null when there is no
 * valid authenticated user. A verified user without a determinable role gets
 * `role = null`.
 */
export async function getSessionContext(): Promise<SessionContext | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  const user = data?.user;
  if (error || !user) return null;

  const userId = user.id;

  // ADMIN comes only from the verified app_metadata claim, never account_links.
  if (deriveRole(user.app_metadata?.role, null) === 'ADMIN') {
    return { userId, role: 'ADMIN', customerId: null, collectorId: null, collectorStatus: null };
  }

  // Service client bypasses RLS; the predicate is the verified user id only.
  const service = createServiceClient();
  const { data: link, error: linkError } = await service
    .from('account_links')
    .select('role, customer_id, collector_id')
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (linkError || !link) return NO_ROLE(userId);

  const role = deriveRole(undefined, link);

  if (role === 'CUSTOMER' && link.customer_id) {
    return {
      userId,
      role: 'CUSTOMER',
      customerId: link.customer_id,
      collectorId: null,
      collectorStatus: null,
    };
  }

  if (role === 'WASTE_MANAGER' && link.collector_id) {
    const { data: collector, error: collectorError } = await service
      .from('collectors')
      .select('status')
      .eq('id', link.collector_id)
      .maybeSingle();
    if (collectorError) return NO_ROLE(userId);
    return {
      userId,
      role: 'WASTE_MANAGER',
      customerId: null,
      collectorId: link.collector_id,
      collectorStatus: (collector?.status ?? null) as ProviderStatus | null,
    };
  }

  return NO_ROLE(userId);
}
