import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StockView } from "@/components/stocks/stock-view";
import { WatchSlot } from "@/components/watchlists/watch-slot";
import { getMarketDataset, getMarketHistory } from "@/lib/market/service";
import { findStock } from "@/lib/market/universe";
import { accountsEnabled } from "@/lib/supabase/config";

type Props = { params: Promise<{ symbol: string }> };

export async function generateStaticParams() {
  const { stocks } = await getMarketDataset();
  return stocks.map(({ symbol }) => ({ symbol }));
}

const readSymbol = async (params: Props["params"]) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const stock = findStock(await readSymbol(params));
  if (!stock) return { title: "Stock not found" };
  return {
    title: `${stock.symbol} (${stock.name})`,
    description: `${stock.name} on NSE: price history, returns over five periods, trading volume and sector peers.`,
  };
}

export default async function StockPage({ params }: Props) {
  const stock = findStock(await readSymbol(params));
  if (!stock) notFound();
  const [dataset, { stocks: histories }] = await Promise.all([getMarketDataset(), getMarketHistory()]);
  const bars = histories.find(({ symbol }) => symbol === stock.symbol);

  if (!bars) {
    return (
      <>
        <h1 className="text-3xl">{stock.symbol}</h1>
        <p className="mt-3 max-w-xl text-ink-2">
          {stock.name} is tracked here, but {dataset.status === "SAMPLE" ? "the bundled sample" : "NSE"} has no prices for
          it at the moment.
        </p>
        <Link href="/stocks" className="mt-6 inline-flex h-11 items-center font-medium text-accent">
          See all stocks
        </Link>
      </>
    );
  }

  // The page needs this stock and its peers, not the whole market.
  const stocks = dataset.stocks.filter(({ symbol }) => findStock(symbol)?.sector === stock.sector);
  return (
    <StockView
      symbol={stock.symbol}
      history={{ ...dataset, stocks }}
      bars={bars}
      watch={
        accountsEnabled && (
          <Suspense fallback={<span aria-hidden className="skeleton block h-11 w-28" />}>
            <WatchSlot symbol={stock.symbol} />
          </Suspense>
        )
      }
    />
  );
}
