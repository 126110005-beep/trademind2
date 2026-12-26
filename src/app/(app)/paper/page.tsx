import type { Metadata } from "next";
import { Suspense } from "react";
import { PaperDashboard } from "@/components/paper/paper-dashboard";
import { requireViewer } from "@/lib/account/viewer";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { getPaperState } from "@/lib/paper/data";
import { buildPortfolioHistory } from "@/lib/paper/engine";
import { processDuePaperLimits, syncPaperHistory } from "@/lib/paper/execution";
import { accountsEnabled } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Paper trading", robots: { index: false } };

export default function PaperPage({ searchParams }: { searchParams: Promise<{ symbol?: string }> }) {
  if (!accountsEnabled) {
    return (
      <>
        <h1 className="text-3xl">Paper trading</h1>
        <p className="mt-3 max-w-xl text-ink-2">Paper trading needs accounts, which are not connected on this copy of the site.</p>
      </>
    );
  }
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

async function Board({ searchParams }: { searchParams: Promise<{ symbol?: string }> }) {
  const { symbol } = await searchParams;
  const viewer = await requireViewer("/paper");
  const dataset = await getMarketDataset();
  // Limit orders are checked on demand. The processor visits sessions in order and is safe to retry.
  await processDuePaperLimits(viewer.id, dataset);
  await syncPaperHistory(viewer.id, dataset);
  const state = await getPaperState();
  if (!state) return <p className="mt-8 text-ink-2">Your paper portfolio is not ready yet. Reload the page to try again.</p>;
  const history = state.snapshots?.length === dataset.dates.length
    ? state.snapshots
    : buildPortfolioHistory(state.orders, state.portfolio, dataset);
  return <PaperDashboard initial={state} stocks={summarise(dataset)} stamp={stampOf(dataset)} initialSymbol={symbol} history={history} />;
}

function BoardSkeleton() {
  return (
    <div role="status">
      <h1 className="text-3xl">Paper trading</h1>
      <span className="sr-only">Loading your paper portfolio</span>
      <div aria-hidden className="mt-10 grid gap-5">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className="skeleton h-6" />
        ))}
      </div>
    </div>
  );
}
