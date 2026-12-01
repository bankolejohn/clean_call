import type { AccountState, ProviderStatus } from "@/types";

export type AccountRecordKind = "CUSTOMER" | "COLLECTOR";

/** Waste Manager approval phase, only meaningful when an account is linked. */
export type CollectorAccountPhase = "PENDING_APPROVAL" | "VERIFIED_ACTIVE";

/**
 * Derives the account state of a legacy record (Requirement 21.1).
 * The state depends only on whether an account_links row exists; the
 * collector status never changes it (see deriveCollectorAccountPhase).
 */
export function deriveAccountState(
  _kind: AccountRecordKind,
  hasLink: boolean,
  _collectorStatus?: ProviderStatus | null
): AccountState {
  return hasLink ? "ACCOUNT_ACTIVATED" : "REGISTERED_WITHOUT_ACCOUNT";
}

/**
 * For an account-activated Waste Manager: Verified/Active with an account, or
 * activated and pending approval (Requirement 21.2). Null without an account.
 */
export function deriveCollectorAccountPhase(
  hasLink: boolean,
  collectorStatus: ProviderStatus | null | undefined
): CollectorAccountPhase | null {
  if (!hasLink) return null;
  return collectorStatus === "Verified" || collectorStatus === "Active"
    ? "VERIFIED_ACTIVE"
    : "PENDING_APPROVAL";
}

/** Minimal structural type for the Supabase client used by the lookup. */
interface LinkLookupClient {
  from(table: string): {
    select(columns: string): {
      in(
        column: string,
        values: string[]
      ): PromiseLike<{
        data: Record<string, string | null>[] | null;
        error: unknown;
      }>;
    };
  };
}

/**
 * ONE batched account_links lookup for a page of records. Returns the set of
 * record ids that have a linked account. Only record ids are read (never the
 * auth user id). Any failure yields an empty set (treated as "no account").
 */
export async function fetchLinkedIds(
  getClient: () => unknown,
  kind: AccountRecordKind,
  ids: string[]
): Promise<Set<string>> {
  const linked = new Set<string>();
  if (ids.length === 0) return linked;
  const column = kind === "CUSTOMER" ? "customer_id" : "collector_id";
  try {
    const { data, error } = await (getClient() as LinkLookupClient)
      .from("account_links")
      .select(column)
      .in(column, ids);
    if (error || !data) return linked;
    for (const row of data) {
      const v = row[column];
      if (v) linked.add(v);
    }
  } catch {
    // Absent/failed lookup: default to "no account" without failing the request.
  }
  return linked;
}
