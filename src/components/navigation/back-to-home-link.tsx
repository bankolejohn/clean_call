import Link from "next/link";

/** Understated "Back to home" link shared by public pages. */
export function BackToHomeLink({ className = "mb-6" }: { className?: string }) {
  return (
    <div className={className}>
      <Link
        href="/"
        className="text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline"
      >
        &larr; Back to home
      </Link>
    </div>
  );
}
