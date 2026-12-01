// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { IssueClaimCode } from "@/components/admin/issue-claim-code";

const EXPIRES = "2030-01-04T10:00:00.000Z";

function mockFetch(status: number, body: unknown = {}) {
  const fn = vi.fn().mockResolvedValue({ status, json: async () => body });
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("IssueClaimCode (Requirements 2.9, 21.4, 22.4)", () => {
  it("shows the control only when there is no account", () => {
    const { unmount } = render(<IssueClaimCode entity="customer" id="c1" hasAccount={false} />);
    expect(screen.getByRole("button", { name: "Issue claim code" })).toBeTruthy();
    unmount();
    render(<IssueClaimCode entity="customer" id="c1" hasAccount />);
    expect(screen.queryByRole("button", { name: "Issue claim code" })).toBeNull();
    expect(screen.getByText("Account already activated")).toBeTruthy();
  });

  it("issues a code, displays it once with copy and expiry, and clears on close", async () => {
    const fetchFn = mockFetch(201, { code: "ABCD-1234", expiresAt: EXPIRES });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const log = vi.spyOn(console, "log");
    render(<IssueClaimCode entity="collector" id="w9" hasAccount={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Issue claim code" }));
    expect((await screen.findByTestId("claim-code")).textContent).toBe("ABCD-1234");
    expect(fetchFn).toHaveBeenCalledWith("/api/admin/collectors/w9/claim-code", { method: "POST" });
    expect(screen.getByText(/shown only once/)).toBeTruthy();
    expect(screen.getByText(/72 hours/)).toBeTruthy();
    expect(screen.getByText(/Expires:/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ABCD-1234"));
    // nothing persisted or logged
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(log).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("ABCD-1234")).toBeNull();
  });

  it("asks for confirmation before reissuing", async () => {
    const fetchFn = mockFetch(201, { code: "AAAA", expiresAt: EXPIRES });
    render(<IssueClaimCode entity="customer" id="c1" hasAccount={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Issue claim code" }));
    await screen.findByText("AAAA");
    fireEvent.click(screen.getByRole("button", { name: "Issue claim code" }));
    expect(screen.getByText(/invalidates any earlier claim codes/)).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    fetchFn.mockResolvedValue({ status: 201, json: async () => ({ code: "BBBB", expiresAt: EXPIRES }) });
    fireEvent.click(screen.getByRole("button", { name: "Yes, issue new code" }));
    await screen.findByText("BBBB");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("AAAA")).toBeNull();
  });

  it.each([
    [409, /already activated/i],
    [404, /could not be found/i],
    [500, /something went wrong/i],
  ])("shows a friendly message for %s", async (status, pattern) => {
    mockFetch(status);
    render(<IssueClaimCode entity="customer" id="c1" hasAccount={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Issue claim code" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(pattern);
    expect(screen.queryByTestId("claim-code")).toBeNull();
  });
});
