import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_ATTEMPTS,
  adminLoginKey,
  selfServiceLoginKey,
  claimUserKey,
  claimAddressKey,
  getClientAddress,
  checkClaimRateLimit,
  recordFailedClaimAttempt,
  resetClaimAttempts,
  checkRateLimitByKey,
} from "@/lib/auth/rate-limit";
import {
  checkRateLimit,
  incrementFailedAttempts,
} from "@/lib/utils/rate-limit";

type Row = { attempt_count: number; locked_until: string | null };

function mockClient(store: Map<string, Row>): SupabaseClient {
  return {
    from: (table: string) => {
      if (table !== "login_attempts") throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => ({
          eq: (_c: string, key: string) => ({
            single: async () => {
              const row = store.get(key);
              return row
                ? { data: row, error: null }
                : { data: null, error: { message: "none" } };
            },
          }),
        }),
        upsert: async (v: { email: string } & Row) => {
          store.set(v.email, { attempt_count: v.attempt_count, locked_until: v.locked_until });
          return { error: null };
        },
      };
    },
  } as unknown as SupabaseClient;
}

describe("rate-limit key namespacing", () => {
  it("keeps the admin key as the bare email and namespaces the rest", () => {
    expect(adminLoginKey("a@b.com")).toBe("a@b.com");
    const keys = new Set([
      adminLoginKey("x"),
      selfServiceLoginKey("x"),
      claimUserKey("x"),
      claimAddressKey("x"),
    ]);
    expect(keys.size).toBe(4);
  });

  it("normalizes email case for self-service login and address for claims", () => {
    expect(selfServiceLoginKey(" A@B.com ")).toBe("login:a@b.com");
    expect(claimAddressKey(" 1.2.3.4 ")).toBe("claim:ip:1.2.3.4");
  });

  it("extracts client address from headers", () => {
    const h = (m: Record<string, string>) => ({ get: (n: string) => m[n] ?? null });
    expect(getClientAddress(h({ "x-forwarded-for": "9.9.9.9, 1.1.1.1" }))).toBe("9.9.9.9");
    expect(getClientAddress(h({ "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(getClientAddress(h({}))).toBe("unknown");
  });
});

describe("claim rate limiting", () => {
  const subject = { authUserId: "user-1", clientAddress: "1.2.3.4" };

  it("locks after 5 failures for the same Auth_User, even from a new address", async () => {
    const client = mockClient(new Map());
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      await recordFailedClaimAttempt(subject, client);
    }
    expect((await checkClaimRateLimit(subject, client)).allowed).toBe(true);
    await recordFailedClaimAttempt(subject, client);
    expect((await checkClaimRateLimit(subject, client)).allowed).toBe(false);
    expect(
      (await checkClaimRateLimit({ authUserId: "user-1", clientAddress: "5.5.5.5" }, client)).allowed
    ).toBe(false);
  });

  it("locks a client address across different Auth_Users", async () => {
    const client = mockClient(new Map());
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailedClaimAttempt({ authUserId: `u${i}`, clientAddress: "1.2.3.4" }, client);
    }
    expect(
      (await checkClaimRateLimit({ authUserId: "fresh", clientAddress: "1.2.3.4" }, client)).allowed
    ).toBe(false);
    expect(
      (await checkClaimRateLimit({ authUserId: "fresh", clientAddress: "2.2.2.2" }, client)).allowed
    ).toBe(true);
  });

  it("does not collide with admin login for an identical identifier", async () => {
    const store = new Map<string, Row>();
    const client = mockClient(store);
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await incrementFailedAttempts("user-1", client);
    }
    expect((await checkRateLimit("user-1", client)).allowed).toBe(false);
    expect((await checkClaimRateLimit(subject, client)).allowed).toBe(true);
    expect((await checkRateLimitByKey(selfServiceLoginKey("user-1"), client)).allowed).toBe(true);
    expect([...store.keys()]).toEqual(["user-1"]);
  });

  it("resets the Auth_User counter after success", async () => {
    const client = mockClient(new Map());
    await recordFailedClaimAttempt(subject, client);
    await resetClaimAttempts("user-1", client);
    const r = await checkRateLimitByKey(claimUserKey("user-1"), client);
    expect(r.remainingAttempts).toBe(MAX_ATTEMPTS);
  });
});
