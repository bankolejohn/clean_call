import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

const isEnabled = vi.fn<() => boolean>();
const signUpCustomer = vi.fn();
const signUpWasteManager = vi.fn();

vi.mock("@/lib/config/self-service", () => ({
  isSelfServiceEnabled: () => isEnabled(),
}));
vi.mock("@/lib/actions/sign-up", () => ({
  signUpCustomer: (fd: FormData) => signUpCustomer(fd),
  signUpWasteManager: (fd: FormData) => signUpWasteManager(fd),
}));

import RegisterAccountPage from "@/app/register/account/page";

const GENERIC = "If this email can be registered, we have sent a verification link. Please check your email.";

beforeEach(() => {
  isEnabled.mockReturnValue(true);
  signUpCustomer.mockReset();
  signUpWasteManager.mockReset();
});
afterEach(cleanup);

/** Select the first real option of a <select>. */
function pick(el: HTMLElement) {
  const options = Array.from((el as HTMLSelectElement).options).filter((o) => o.value);
  fireEvent.change(el, { target: { value: options[0].value } });
}

describe("/register/account", () => {
  it("shows the role chooser with links and no form until a role is picked", () => {
    render(<RegisterAccountPage />);
    expect(screen.getByRole("radio", { name: /customer/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /waste manager/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Password/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: /activate your existing account/i })).toHaveAttribute("href", "/claim");
  });

  it("shows the matching form and the approval note for Waste Manager", async () => {
    render(<RegisterAccountPage />);
    fireEvent.click(screen.getByRole("radio", { name: /waste manager/i }));
    expect(screen.getByLabelText(/business name/i)).toBeInTheDocument();
    expect(screen.getByText(/require admin approval/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /customer/i }));
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/business name/i)).not.toBeInTheDocument();
  });

  it("shows field validation messages and does not call the action", async () => {
    render(<RegisterAccountPage />);
    fireEvent.click(screen.getByRole("radio", { name: /customer/i }));
    fireEvent.click(screen.getByRole("button", { name: /create customer account/i }));
    expect(await screen.findByText("Full name is required")).toBeInTheDocument();
    expect(screen.getByText("Email is required")).toBeInTheDocument();
    expect(screen.getByText("Phone number is required")).toBeInTheDocument();
    expect(screen.getByText("Password must be at least 8 characters")).toBeInTheDocument();
    expect(signUpCustomer).not.toHaveBeenCalled();
  });

  it("reports a password mismatch", async () => {
    render(<RegisterAccountPage />);
    fireEvent.click(screen.getByRole("radio", { name: /customer/i }));
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), { target: { value: "different123" } });
    fireEvent.click(screen.getByRole("button", { name: /create customer account/i }));
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(signUpCustomer).not.toHaveBeenCalled();
  });

  it("shows the generic check-your-inbox state after a valid customer submit", async () => {
    signUpCustomer.mockResolvedValue({ success: true, error: GENERIC });
    render(<RegisterAccountPage />);
    fireEvent.click(screen.getByRole("radio", { name: /customer/i }));
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Ada Obi" } });
    fireEvent.change(screen.getByLabelText(/phone number/i), { target: { value: "08012345678" } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: "ada@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText(/^Confirm password/), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: "12 Ado Road" } });
    fireEvent.change(screen.getByLabelText(/local government area/i), { target: { value: "Ado-Ekiti" } });
    pick(screen.getByLabelText(/^Category/));
    pick(screen.getByLabelText(/disposal method/i));
    pick(screen.getByLabelText(/collection frequency/i));
    fireEvent.click(screen.getByRole("button", { name: /create customer account/i }));

    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
    expect(screen.getByText(GENERIC)).toBeInTheDocument();
    expect(signUpCustomer).toHaveBeenCalledTimes(1);
    const fd = signUpCustomer.mock.calls[0][0] as FormData;
    expect(fd.get("email")).toBe("ada@example.com");
    expect(fd.get("password")).toBe("password123");
    expect(fd.get("confirm_password")).toBeNull();
  });

  it("shows a not-available note instead of the form when the switch is off", () => {
    isEnabled.mockReturnValue(false);
    render(<RegisterAccountPage />);
    expect(screen.getByText(/not available yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to home/i })).toBeInTheDocument();
  });

  it("shows required-field errors for Waste Manager without confirming", async () => {
    render(<RegisterAccountPage />);
    fireEvent.click(screen.getByRole("radio", { name: /waste manager/i }));
    fireEvent.click(screen.getByRole("button", { name: /create waste manager account/i }));
    await waitFor(() => expect(screen.getByText("Business name is required")).toBeInTheDocument());
    expect(screen.queryByText(/check your inbox/i)).not.toBeInTheDocument();
  });
});
