import Link from 'next/link';

export default function CustomerNotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-12 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted-foreground">We could not find what you were looking for.</p>
      <Link href="/customer/dashboard" className="mt-4 inline-flex min-h-11 items-center text-primary underline">
        Back to dashboard
      </Link>
    </div>
  );
}
