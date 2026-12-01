import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}));

const previewEmailClaim = vi.fn();
const confirmEmailClaim = vi.fn();
const redeemClaimCode = vi.fn();
vi.mock("@/lib/actions/claim-by-verified-email", () => ({
  previewEmailClaim: (...a: unknown[]) => previewEmailClaim(...a),
  confirmEmailClaim: (...a: unknown[]) => confirmEmailClaim(...a),
}));
vi.mock("@/lib/actions/claim-by-code", () => ({
  redeemClaimCode: (...a: unknown[]) => redeemClaimCode(...a),
}));

const getUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: () => getUser() } }),
}));

import ClaimPage from "@/app/claim/page";
import { ClaimFlow } from "@/components/auth/claim-flow";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  process.env.SELF_SERVICE_ENABLED = "true";
});

async function renderPage() {
  render(await ClaimPage());
}

describe("/claim page states", () => {
  it("explains sign-in is needed when unauthenticated", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await renderPage();
    expect(screen.getByText(/signed in with a verified email/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /create an account/i }).getAttribute("href")).toBe(
      "/register/account"
    );
    expect(screen.getByRole("link", { name: /sign in/i }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: /back to home/i }).getAttribute("href")).toBe("/");
  });

  it("asks to verify email first when unverified", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u", email: "a@b.co", email_confirmed_at: null } } });
    await renderPage();
    expect(screen.getByText(/verify your email before claiming/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /find my record/i })).toBeNull();
  });

  it("shows a friendly note when the Self_Service_Switch is off", async () => {
    process.env.SELF_SERVICE_ENABLED = "false";
    await renderPage();
    expect(screen.getByText(/not available yet/i, { selector: "p" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /back to home/i })).toBeTruthy();
    expect(getUser).not.toHaveBeenCalled();
  });

  it("renders the claim form for a verified user", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "u", email: "a@b.co", email_confirmed_at: "2026-01-01" } },
    });
    await renderPage();
    expect(screen.getByRole("button", { name: /find my record/i })).toBeTruthy();
  });
});

describe("ClaimFlow interactions", () => {
  it("previews a masked record and links only after explicit confirmation", async () => {
    previewEmailClaim.mockResolvedValue({
      success: true,
      preview: { recordId: "rec-1", maskedName: "A*** O***", maskedEmail: "a***@b***.com" },
    });
    confirmEmailClaim.mockResolvedValue({ success: true, redirectTo: "/waste-manager/dashboard" });
    render(<ClaimFlow access="ready" />);

    fireEvent.click(screen.getByLabelText("Waste Manager"));
    fireEvent.click(screen.getByRole("button", { name: /find my record/i }));
    expect(previewEmailClaim).toHaveBeenCalledWith("WASTE_MANAGER");
    expect(await screen.findByText("A*** O***")).toBeTruthy();
    expect(screen.getByText("a***@b***.com")).toBeTruthy();
    expect(confirmEmailClaim).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: /yes, this is me/i }));
    expect(confirmEmailClaim).toHaveBeenCalledWith("WASTE_MANAGER", "rec-1");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/waste-manager/dashboard"));
  });

  it("redeems an uppercased claim code and redirects", async () => {
    redeemClaimCode.mockResolvedValue({ success: true, redirectTo: "/customer/dashboard" });
    render(<ClaimFlow access="ready" />);

    fireEvent.click(screen.getByRole("button", { name: /i have a claim code/i }));
    const input = screen.getByLabelText(/claim code/i) as HTMLInputElement;
    expect(input.className).toContain("font-mono");
    fireEvent.change(input, { target: { value: "abcd-2345" } });
    expect(input.value).toBe("ABCD-2345");
    fireEvent.click(screen.getByRole("button", { name: /claim account/i }));
    expect(redeemClaimCode).toHaveBeenCalledWith("ABCD-2345", "CUSTOMER");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/customer/dashboard"));
  });

  it("shows the generic failure message without extra detail", async () => {
    previewEmailClaim.mockResolvedValue({ success: false, error: "We couldn't find a matching account." });
    render(<ClaimFlow access="ready" />);
    fireEvent.click(screen.getByRole("button", { name: /find my record/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We couldn't find a matching account.");
    expect(alert.textContent).not.toMatch(/Contact CleanCall and we will help/);
    expect(push).not.toHaveBeenCalled();
  });

  it("shows Contact CleanCall guidance for admin-assisted results", async () => {
    previewEmailClaim.mockResolvedValue({
      success: false,
      error: "Please contact the Admin to activate your account.",
      adminAssisted: true,
    });
    render(<ClaimFlow access="ready" />);
    fireEvent.click(screen.getByRole("button", { name: /find my record/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Contact CleanCall/);
  });

  it("shows the rate limit message from a failed code redemption", async () => {
    redeemClaimCode.mockResolvedValue({ success: false, error: "Too many attempts. Please try again later." });
    render(<ClaimFlow access="ready" />);
    fireEvent.click(screen.getByRole("button", { name: /i have a claim code/i }));
    fireEvent.change(screen.getByLabelText(/claim code/i), { target: { value: "x1" } });
    fireEvent.click(screen.getByRole("button", { name: /claim account/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many attempts");
  });
});
