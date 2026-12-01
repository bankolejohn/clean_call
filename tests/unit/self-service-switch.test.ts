import { describe, it, expect, afterEach, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import {
  isSelfServiceEnabled,
  parseSelfServiceFlag,
  guardSelfServiceAction,
  requireSelfServiceEnabledForPage,
  SELF_SERVICE_UNAVAILABLE_MESSAGE,
} from "@/lib/config/self-service";
import { SELF_SERVICE_SWITCH_ENV_VAR } from "@/lib/constants/auth";

const original = process.env[SELF_SERVICE_SWITCH_ENV_VAR];
afterEach(() => {
  if (original === undefined) delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
  else process.env[SELF_SERVICE_SWITCH_ENV_VAR] = original;
});

describe("Self_Service_Switch", () => {
  it("is off when the variable is unset", () => {
    delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
    expect(isSelfServiceEnabled()).toBe(false);
  });

  it("is on only for the exact string 'true'", () => {
    process.env[SELF_SERVICE_SWITCH_ENV_VAR] = "true";
    expect(isSelfServiceEnabled()).toBe(true);
  });

  it.each(["", "false", "TRUE", "True", " true", "true ", "1", "yes", "on", "truee"])(
    "stays off for %j",
    (value) => {
      expect(parseSelfServiceFlag(value)).toBe(false);
      process.env[SELF_SERVICE_SWITCH_ENV_VAR] = value;
      expect(isSelfServiceEnabled()).toBe(false);
    }
  );

  it("action guard returns a generic result when off and null when on", () => {
    delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
    expect(guardSelfServiceAction()).toEqual({
      success: false,
      error: SELF_SERVICE_UNAVAILABLE_MESSAGE,
    });
    process.env[SELF_SERVICE_SWITCH_ENV_VAR] = "true";
    expect(guardSelfServiceAction()).toBeNull();
  });

  it("page guard calls notFound when off and passes when on", () => {
    delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
    expect(() => requireSelfServiceEnabledForPage()).toThrow("NEXT_NOT_FOUND");
    process.env[SELF_SERVICE_SWITCH_ENV_VAR] = "true";
    expect(() => requireSelfServiceEnabledForPage()).not.toThrow();
  });

  it("is not exposed under a NEXT_PUBLIC name", () => {
    expect(SELF_SERVICE_SWITCH_ENV_VAR.startsWith("NEXT_PUBLIC_")).toBe(false);
  });
});
