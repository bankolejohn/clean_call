import { Badge } from "@/components/ui/badge";

/** Account state label for Admin lists/details (Requirements 21.1-21.3, 21.6). */
export function accountStateLabel(
  accountState: unknown,
  accountPhase?: unknown
): string {
  if (accountState !== "ACCOUNT_ACTIVATED") return "No account";
  if (accountPhase === "PENDING_APPROVAL") return "Activated, awaiting approval";
  if (accountPhase === "VERIFIED_ACTIVE") return "Activated, verified/active";
  return "Account activated";
}

export function AccountStateBadge({
  accountState,
  accountPhase,
}: {
  accountState?: unknown;
  accountPhase?: unknown;
}) {
  const activated = accountState === "ACCOUNT_ACTIVATED";
  return (
    <Badge variant={activated ? "default" : "secondary"} data-testid="account-state">
      {accountStateLabel(accountState, accountPhase)}
    </Badge>
  );
}
