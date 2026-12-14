import { describe, it, expect, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { BackToHomeLink } from "@/components/navigation/back-to-home-link";
import { SELF_SERVICE_SWITCH_ENV_VAR } from "@/lib/constants/auth";

const original = process.env[SELF_SERVICE_SWITCH_ENV_VAR];
afterEach(() => {
  if (original === undefined) delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
  else process.env[SELF_SERVICE_SWITCH_ENV_VAR] = original;
});

describe("landing self-service links", () => {
  it("hides Sign in / Create account while the switch is off, keeps Admin", () => {
    delete process.env[SELF_SERVICE_SWITCH_ENV_VAR];
    render(<><Hero /><Footer /></>);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin/login");
  });

  it("shows the links when the switch is on", () => {
    process.env[SELF_SERVICE_SWITCH_ENV_VAR] = "true";
    render(<><Hero /><Footer /></>);
    const signIn = screen.getAllByRole("link", { name: "Sign in" });
    expect(signIn).toHaveLength(2);
    signIn.forEach((a) => expect(a).toHaveAttribute("href", "/login"));
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/register/account");
    expect(screen.getByRole("link", { name: "Admin" })).toBeInTheDocument();
  });
});

describe("BackToHomeLink", () => {
  it("links to /", () => {
    render(<BackToHomeLink />);
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute("href", "/");
  });
});
