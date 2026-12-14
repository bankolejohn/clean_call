// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  AccountStateBadge,
  accountStateLabel,
} from "@/components/admin/account-state-badge";
import { RegistrationTable } from "@/components/admin/registration-table";

describe("accountStateLabel (Requirements 21.1-21.3, 21.6)", () => {
  it("defaults to 'No account' when absent or unregistered", () => {
    expect(accountStateLabel(undefined)).toBe("No account");
    expect(accountStateLabel(null, "VERIFIED_ACTIVE")).toBe("No account");
    expect(accountStateLabel("REGISTERED_WITHOUT_ACCOUNT")).toBe("No account");
  });
  it("labels activated accounts, with collector phase", () => {
    expect(accountStateLabel("ACCOUNT_ACTIVATED")).toBe("Account activated");
    expect(accountStateLabel("ACCOUNT_ACTIVATED", null)).toBe("Account activated");
    expect(accountStateLabel("ACCOUNT_ACTIVATED", "PENDING_APPROVAL")).toBe(
      "Activated, awaiting approval"
    );
    expect(accountStateLabel("ACCOUNT_ACTIVATED", "VERIFIED_ACTIVE")).toBe(
      "Activated, verified/active"
    );
  });
});

describe("Account column via ColumnDef render", () => {
  it("renders badges per row and 'No account' for legacy rows", () => {
    render(
      <RegistrationTable
        columns={[
          { key: "name", header: "Name" },
          {
            key: "account_state",
            header: "Account",
            render: (v, row) => (
              <AccountStateBadge accountState={v} accountPhase={row.account_phase} />
            ),
          },
        ]}
        data={[
          { id: "1", name: "A", account_state: "ACCOUNT_ACTIVATED", account_phase: "PENDING_APPROVAL" },
          { id: "2", name: "B" },
        ]}
      />
    );
    expect(screen.getByText("Account")).toBeTruthy();
    expect(screen.getByText("Activated, awaiting approval")).toBeTruthy();
    expect(screen.getByText("No account")).toBeTruthy();
  });
});
