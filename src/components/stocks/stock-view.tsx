"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { formatCap, formatDate, formatPrice, formatVolume } from "@/lib/format";
import { dailyCandles } from "@/lib/market/candles";
import { summarise } from "@/lib/market/summary";
import { applyQuotes, PERIODS, usualVolume } from "@/lib/market/terrain";
import type { MarketDataset, StockHistory } from "@/lib/market/types";
import { AMFI_WINDOW, sectorName, stockPath } from "@/lib/market/universe";
import { useQuotes } from "@/lib/market/use-market-data";
import { Change } from "../ui/change";
import { DataStamp } from "../ui/data-stamp";
import { Sparkline } from "../ui/sparkline";
import { PriceChart } from "./price-chart";

interface Props {
  symbol: string;
  /** This stock and its sector peers. */
  history: MarketDataset;
  /** This stock with opens, highs and lows. */
  bars: StockHistory;
  /** The watchlist button, which arrives after the prices. */
  watch?: ReactNode;
}

export function StockView({ symbol, history, bars, watch }: Props) {
  const board = useQuotes(history.status !== "SAMPLE");
  const dataset = useMemo(() => applyQuotes(history, board), [history, board]);
  const daily = useMemo(() => dailyCandles(history, bars, board), [history, bars, board]);
  const all = useMemo(() => summarise(dataset), [dataset]);
  const stock = all.find((entry) => entry.symbol === symbol)!;
  const series = dataset.stocks.find((entry) => entry.symbol === symbol)!;
  const peers = all.filter((entry) => entry.symbol !== symbol).sort((a, b) => b.changes["1Y"] - a.changes["1Y"]);
  const usual = usualVolume(series);
  const lastSession = dataset.dates[dataset.dates.length - 1];
  const inRange = (stock.price - stock.yearLow) / (stock.yearHigh - stock.yearLow || 1);

  return (
    <article>
      <nav aria-label="Breadcrumb" className="text-sm text-ink-2">
        <Link href="/stocks" className="hover:text-ink">
          Stocks
        </Link>
        <span aria-hidden className="px-2 text-ink-3">
          /
        </span>
        <Link href={`/stocks?sector=${stock.sector}`} className="hover:text-ink">
          {sectorName(stock.sector)}
        </Link>
      </nav>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className="text-3xl md:text-4xl">{stock.name}</h1>
          <p className="mt-1.5 text-ink-2">
            <span className="ticker">{stock.symbol}</span> on NSE
          </p>
          {watch && <div className="mt-4 h-11">{watch}</div>}
        </div>
        <div className="md:text-right">
          <p className="flex items-baseline gap-3 md:justify-end">
            <span className="num text-3xl font-semibold" data-testid="price">
              {formatPrice(stock.price)}
            </span>
            <Change value={stock.dayChange} className="text-lg" />
          </p>
          <DataStamp status={dataset.status} asOf={dataset.asOf} className="mt-1.5" />
        </div>
      </header>

      <PriceChart name={stock.name} daily={daily} />

      <dl className="num mt-8 grid grid-cols-3 gap-y-5 border-y border-line py-5 sm:grid-cols-5">
        {PERIODS.map(({ id, name }) => (
          <div key={id}>
            <dt className="text-sm text-ink-2">{name}</dt>
            <dd className="mt-0.5 text-lg font-medium">
              <Change value={stock.changes[id]} digits={1} />
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-10 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <section aria-labelledby="facts">
          <h2 id="facts" className="text-xl">
            Range and size
          </h2>
          <div className="mt-5">
            <p className="flex justify-between text-sm text-ink-2">
              <span>Lowest close in a year</span>
              <span>Highest</span>
            </p>
            <div aria-hidden className="relative my-2.5 h-1 rounded-full bg-line">
              <span
                className="absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-bg bg-accent"
                style={{ left: `${Math.max(1, Math.min(99, inRange * 100))}%` }}
              />
            </div>
            <p className="num flex justify-between">
              <span>{formatPrice(stock.yearLow)}</span>
              <span>{formatPrice(stock.yearHigh)}</span>
            </p>
          </div>
          <dl className="num mt-6 divide-y divide-line border-y border-line [&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:py-3 [&_dt]:text-ink-2">
            <div>
              <dt>Shares traded, {formatDate(lastSession)}</dt>
              <dd>{formatVolume(stock.volume)}</dd>
            </div>
            <div>
              <dt>Against a normal day</dt>
              <dd>{usual ? `${(stock.volume / usual).toFixed(1)}×` : "Not available"}</dd>
            </div>
            <div>
              <dt>Market cap (estimate)</dt>
              <dd>{stock.capCr === null ? "Not in this data" : formatCap(stock.capCr)}</dd>
            </div>
          </dl>
          {stock.capCr !== null && (
            <p className="mt-3 text-sm text-ink-2">
              Estimated from AMFI&apos;s average for {AMFI_WINDOW.label}, scaled by the price since.
            </p>
          )}
        </section>

        <section aria-labelledby="peers">
          <h2 id="peers" className="text-xl">
            Others in {sectorName(stock.sector)}
          </h2>
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {peers.map((peer) => (
              <li key={peer.symbol}>
                <Link
                  href={stockPath(peer.symbol)}
                  className="group grid min-h-12 grid-cols-[1fr_5rem_4.5rem] items-center gap-4 py-2"
                >
                  <span className="min-w-0">
                    <span className="ticker group-hover:text-accent">{peer.symbol}</span>
                    <span className="block truncate text-sm text-ink-2">{peer.name}</span>
                  </span>
                  <Sparkline values={peer.spark} className="h-6 w-full" />
                  <Change value={peer.changes["1Y"]} digits={1} className="text-right" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-2">Return over one year.</p>
        </section>
      </div>

      {series.notes.length > 0 && (
        <section aria-labelledby="notes" className="mt-12 max-w-3xl">
          <h2 id="notes" className="text-xl">
            Adjustments to past prices
          </h2>
          <ul className="mt-3 space-y-2 text-ink-2">
            {series.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
