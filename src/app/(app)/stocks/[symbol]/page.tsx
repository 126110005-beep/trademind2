import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StockView } from "@/components/stocks/stock-view";
import { getMarketDataset } from "@/lib/market/service";
import { findStock } from "@/lib/market/universe";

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
  const dataset = await getMarketDataset();

  if (!dataset.stocks.some(({ symbol }) => symbol === stock.symbol)) {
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
  return <StockView symbol={stock.symbol} history={{ ...dataset, stocks }} />;
}
