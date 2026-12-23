"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="content" className="grid flex-1 place-content-center gap-4 px-4 py-24">
      <h1 className="text-3xl">This page didn&apos;t load</h1>
      <p className="max-w-md text-ink-2">Market data may be unavailable for a moment. Nothing you did was lost.</p>
      <button
        type="button"
        onClick={reset}
        className="h-11 w-fit rounded-control bg-accent px-5 font-medium text-accent-ink"
      >
        Try again
      </button>
    </main>
  );
}
