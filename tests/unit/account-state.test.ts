import { describe, it, expect, vi } from "vitest";
import fc from "fast-check";
import {
  deriveAccountState,
  deriveCollectorAccountPhase,
  fetchLinkedIds,
} from "@/lib/utils/account-state";
import { PROVIDER_STATUSES } from "@/lib/constants/provider-status";

describe("account-state", () => {
  it("derives state from the link only (Requirements 21.1)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("CUSTOMER" as const, "COLLECTOR" as const),
        fc.boolean(),
        fc.option(fc.constantFrom(...PROVIDER_STATUSES), { nil: null }),
        (kind, hasLink, status) => {
          expect(deriveAccountState(kind, hasLink, status)).toBe(
            hasLink ? "ACCOUNT_ACTIVATED" : "REGISTERED_WITHOUT_ACCOUNT"
          );
        }
      )
    );
  });

  it("derives the Waste Manager approval phase (Requirement 21.2)", () => {
    expect(deriveCollectorAccountPhase(false, "Active")).toBeNull();
    expect(deriveCollectorAccountPhase(true, "Pending")).toBe("PENDING_APPROVAL");
    expect(deriveCollectorAccountPhase(true, "Verified")).toBe("VERIFIED_ACTIVE");
    expect(deriveCollectorAccountPhase(true, "Active")).toBe("VERIFIED_ACTIVE");
  });

  it("performs one batched lookup and exposes only ids", async () => {
    const inFn = vi.fn(() =>
      Promise.resolve({ data: [{ customer_id: "a" }], error: null })
    );
    const select = vi.fn(() => ({ in: inFn }));
    const from = vi.fn(() => ({ select }));
    const set = await fetchLinkedIds(() => ({ from }), "CUSTOMER", ["a", "b"]);
    expect(from).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledWith("customer_id");
    expect([...set]).toEqual(["a"]);
  });

  it("defaults to no account when the lookup throws or errors", async () => {
    expect((await fetchLinkedIds(() => ({}), "COLLECTOR", ["x"])).size).toBe(0);
    const failing = {
      from: () => ({
        select: () => ({
          in: () => Promise.resolve({ data: null, error: { message: "boom" } }),
        }),
      }),
    };
    expect((await fetchLinkedIds(() => failing, "COLLECTOR", ["x"])).size).toBe(0);
  });
});
