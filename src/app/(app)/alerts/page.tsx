import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCenter } from "@/components/alerts/alert-center";
import { getPriceAlerts } from "@/lib/alerts/data";
import { requireViewer } from "@/lib/account/viewer";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { accountsEnabled } from "@/lib/supabase/config";

export const metadata: Metadata = { title: "Alerts", robots: { index: false } };

export default function AlertsPage({ searchParams }: { searchParams: Promise<{ symbol?: string }> }) {
  if (!accountsEnabled) {
    return (
      <>
        <h1 className="text-3xl">Alerts</h1>
        <p className="mt-3 max-w-xl text-ink-2">Alerts need accounts, which are not connected on this copy of the site.</p>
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
  await requireViewer("/alerts");
  const [alerts, dataset] = await Promise.all([getPriceAlerts(), getMarketDataset()]);
  return <AlertCenter initial={alerts} stocks={summarise(dataset)} stamp={stampOf(dataset)} initialSymbol={symbol} />;
}

function BoardSkeleton() {
  return (
    <div role="status">
      <h1 className="text-3xl">Alerts</h1>
      <span className="sr-only">Loading your alerts</span>
      <div aria-hidden className="mt-10 grid gap-5">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className="skeleton h-6" />
        ))}
      </div>
    </div>
  );
}
