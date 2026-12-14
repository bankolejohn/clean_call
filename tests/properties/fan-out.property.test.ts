/**
 * Feature: cleancall-phase-4-auth-self-service, Property 12
 * Property 12: Notification fan-out never exceeds the cap
 *
 * buildFanOutList returns the full list unchanged when its length is at most
 * 50, and an empty list when it exceeds 50. Never a truncated non-empty subset.
 *
 * **Validates: Requirements 19.5, 19.10**
 */
import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { buildFanOutList } from "@/lib/notifications/fan-out";
import { NOTIFICATION_FANOUT_CAP } from "@/lib/constants/auth";

const listOfLength = (n: number) =>
  fc.array(fc.uuid(), { minLength: n, maxLength: n });

describe("Property 12: Notification fan-out never exceeds the cap", () => {
  it("returns the full list when length <= cap", () => {
    fc.assert(
      fc.property(
        fc.array(fc.uuid(), { maxLength: NOTIFICATION_FANOUT_CAP }),
        (list) => {
          expect(buildFanOutList(list)).toEqual(list);
        }
      ),
      { numRuns: 100 }
    );
  });

  it("returns an empty list when length > cap", () => {
    fc.assert(
      fc.property(
        fc.array(fc.uuid(), {
          minLength: NOTIFICATION_FANOUT_CAP + 1,
          maxLength: 200,
        }),
        (list) => {
          expect(buildFanOutList(list)).toEqual([]);
        }
      ),
      { numRuns: 100 }
    );
  });

  it("result is always either empty or the full input, and never exceeds the cap", () => {
    fc.assert(
      fc.property(fc.array(fc.uuid(), { maxLength: 200 }), (list) => {
        const out = buildFanOutList(list);
        expect(out.length <= NOTIFICATION_FANOUT_CAP).toBe(true);
        expect(out.length === 0 || out.length === list.length).toBe(true);
      }),
      { numRuns: 100 }
    );
  });

  it.each([
    [0, 0],
    [1, 1],
    [49, 49],
    [50, 50],
    [51, 0],
    [500, 0],
  ])("length %i yields %i recipients", (n, expected) => {
    const list = fc.sample(listOfLength(n), 1)[0];
    expect(buildFanOutList(list)).toHaveLength(expected);
  });

  it("does not mutate the input", () => {
    const list = ["a", "b"];
    buildFanOutList(list);
    expect(list).toEqual(["a", "b"]);
  });
});
