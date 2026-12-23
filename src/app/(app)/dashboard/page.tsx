import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Overview } from "@/components/dashboard/overview";
import { YourList } from "@/components/dashboard/your-list";
import { buttonClass } from "@/components/ui/button";
import { summariseIndices } from "@/lib/market/overview";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { accountsEnabled } from "@/lib/supabase/config";
import { tryWatchlists } from "@/lib/watchlists/data";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "NSE indices, the strongest and weakest stocks and sectors, and your own watchlist on one page.",
};

export default async function DashboardPage() {
  const dataset = await getMarketDataset();
  return (
    <Overview
      initial={{ stocks: summarise(dataset), indices: summariseIndices(dataset) }}
      stamp={stampOf(dataset)}
    >
      {accountsEnabled && (
        <Suspense fallback={<ListSkeleton />}>
          <Yours />
        </Suspense>
      )}
    </Overview>
  );
}

async function Yours() {
  const lists = await tryWatchlists();
  if (lists === "failed") return <p className="mt-12 text-ink-2">Your watchlists did not load. Try again in a minute.</p>;
  if (lists) return <YourList lists={lists} />;
  return (
    <section aria-labelledby="invite" className="mt-12 flex flex-wrap items-center justify-between gap-x-10 gap-y-5">
      <div className="max-w-xl">
        <h2 id="invite" className="text-2xl">
          Your watchlist goes here
        </h2>
        <p className="mt-1.5 text-ink-2">A free account keeps the stocks you follow, on every device you sign in on.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/sign-up" className={buttonClass()}>
          Create an account
        </Link>
        <Link href="/sign-in" className={buttonClass("quiet")}>
          Sign in
        </Link>
      </div>
    </section>
  );
}

function ListSkeleton() {
  return (
    <div role="status" className="mt-12 grid gap-5">
      <span className="sr-only">Loading your watchlist</span>
      <span aria-hidden className="skeleton h-7 max-w-48" />
      <span aria-hidden className="skeleton h-6" />
      <span aria-hidden className="skeleton h-6" />
    </div>
  );
}
