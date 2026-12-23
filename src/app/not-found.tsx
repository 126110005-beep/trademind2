import Link from "next/link";

export default function NotFound() {
  return (
    <main id="content" className="grid flex-1 place-content-center gap-4 px-4 py-24">
      <h1 className="text-3xl">There is nothing at this address</h1>
      <p className="max-w-md text-ink-2">If you were looking for a stock, it may not be one of the companies tracked here yet.</p>
      <Link
        href="/stocks"
        className="inline-flex h-11 w-fit items-center rounded-control bg-accent px-5 font-medium text-accent-ink"
      >
        See all stocks
      </Link>
    </main>
  );
}
