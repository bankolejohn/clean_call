import Link from "next/link";
import { FooterSelfServiceLinks } from "@/components/landing/self-service-links";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="w-full border-t border-border bg-background px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-4xl text-center">
        <p className="text-base font-medium text-foreground">CleanCall</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Building a cleaner Ekiti State, one registration at a time.
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          &copy; {currentYear} CleanCall. All rights reserved.
        </p>
        {/* Subtle admin entry point — intentionally understated. */}
        <p className="mt-4 text-xs text-muted-foreground/70">
          <Link
            href="/admin/login"
            className="transition-colors hover:text-foreground hover:underline"
          >
            Admin
          </Link>
        </p>
        <FooterSelfServiceLinks />
      </div>
    </footer>
  );
}
