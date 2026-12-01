import type { ReactNode } from "react";

export const authLinkClass = "font-medium text-primary underline-offset-4 hover:underline";

/** Shared mobile-first card layout for the public recovery pages. */
export function AuthPageShell({
  subtitle,
  children,
  footer,
}: {
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-bold tracking-tight">CleanCall</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="space-y-5 rounded-lg border bg-card p-6 shadow-sm">{children}</div>
        <div className="space-y-2 text-center text-sm text-muted-foreground">{footer}</div>
      </div>
    </div>
  );
}
