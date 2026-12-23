import type { Metadata } from "next";
import { Suspense } from "react";
import { WatchlistBoard } from "@/components/watchlists/watchlist-board";
import { requireViewer } from "@/lib/account/viewer";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { accountsEnabled } from "@/lib/supabase/config";
import { getWatchlists } from "@/lib/watchlists/data";

export const metadata: Metadata = { title: "Watchlists", robots: { index: false } };

export default function WatchlistsPage() {
  if (!accountsEnabled) {
    return (
      <>
        <h1 className="text-3xl">Watchlists</h1>
        <p className="mt-3 max-w-xl text-ink-2">
          Watchlists need accounts, which are not connected on this copy of the site.
        </p>
      </>
    );
  }
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <Board />
    </Suspense>
  );
}

async function Board() {
  await requireViewer("/watchlists");
  const [lists, dataset] = await Promise.all([getWatchlists(), getMarketDataset()]);
  return <WatchlistBoard saved={lists ?? []} initial={summarise(dataset)} stamp={stampOf(dataset)} />;
}

function BoardSkeleton() {
  return (
    <div role="status">
      <h1 className="text-3xl">Watchlists</h1>
      <span className="sr-only">Loading your watchlists</span>
      <div aria-hidden className="mt-10 grid gap-5">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="skeleton h-6" />
        ))}
      </div>
    </div>
  );
}
