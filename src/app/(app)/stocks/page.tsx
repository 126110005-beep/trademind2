import type { Metadata } from "next";
import { Suspense } from "react";
import { StockTable } from "@/components/stocks/stock-table";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";

export const metadata: Metadata = {
  title: "Stocks",
  description: "Returns, volume and estimated market cap for the NSE stocks tracked here. Sort by any column or filter by sector.",
};

export default async function StocksPage() {
  const dataset = await getMarketDataset();
  return (
    <Suspense fallback={<TableSkeleton />}>
      <StockTable initial={summarise(dataset)} stamp={stampOf(dataset)} />
    </Suspense>
  );
}

function TableSkeleton() {
  return (
    <div role="status">
      <h1 className="text-3xl">Stocks</h1>
      <span className="sr-only">Loading stocks</span>
      <div aria-hidden className="mt-10 grid gap-5">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="skeleton h-6" />
        ))}
      </div>
    </div>
  );
}
