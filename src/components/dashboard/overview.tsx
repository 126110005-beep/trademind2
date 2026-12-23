"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatPrice } from "@/lib/format";
import { movers, moveOver, sectorMoves, SPANS, summariseIndices, type IndexSummary, type Span } from "@/lib/market/overview";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import { stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { Change } from "../ui/change";
import { DataStamp } from "../ui/data-stamp";
import { Segmented } from "../ui/segmented";
import { Sparkline } from "../ui/sparkline";

const Stocks = createContext<StockSummary[]>([]);
/** Current prices for whatever is placed inside the overview. */
export const useStocks = () => use(Stocks);

const levels = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Props {
  initial: { stocks: StockSummary[]; indices: IndexSummary[] };
  stamp: Stamp;
  /** The visitor's watchlist, which arrives after the prices. */
  children?: ReactNode;
}

export function Overview({ initial, stamp, children }: Props) {
  const { dataset } = useMarketData();
  const { stocks, indices } = useMemo(
    () => (dataset ? { stocks: summarise(dataset), indices: summariseIndices(dataset) } : initial),
    [dataset, initial],
  );
  const current = dataset ? stampOf(dataset) : stamp;
  const [span, setSpan] = useState<Span>("1D");
  const { up, down } = movers(stocks, span, 5);
  const sectors = sectorMoves(stocks, span);
  const reach = Math.max(...sectors.map(({ change }) => Math.abs(change)), 0.01);
  const rising = stocks.filter((stock) => moveOver(stock, span) > 0).length;
  const falling = stocks.filter((stock) => moveOver(stock, span) < 0).length;

  return (
    <Stocks value={stocks}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h1 className="text-3xl">Dashboard</h1>
        <DataStamp status={current.status} asOf={current.asOf} />
      </div>

      <section aria-label="Indices" className="mt-6 border-y border-line">
        {indices.length > 0 ? (
          <ul className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-5">
            {indices.map((index) => (
              <li key={index.id} className="py-4 max-sm:nth-[n+3]:border-t max-sm:nth-[n+3]:border-line sm:max-lg:nth-[n+4]:border-t sm:max-lg:nth-[n+4]:border-line">
                <p className="text-sm text-ink-2" title={index.note}>
                  {index.name}
                </p>
                <p className="num mt-0.5 text-lg font-medium">{levels.format(index.value)}</p>
                {/* A rising VIX means more nervous trading, not a gain, so it gets no colour. */}
                <Change value={index.dayChange} className={cx("text-sm", index.id === "INDIA VIX" && "text-ink-2!")} />
                <span className="num ml-2.5 text-sm text-ink-2">
                  1Y <Change value={index.yearChange} digits={1} className={cx(index.id === "INDIA VIX" && "text-ink-2!")} />
                </span>
                <Sparkline values={index.spark} plain={index.id === "INDIA VIX"} className="mt-2 h-8 w-full" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-5 text-ink-2">Index values are not available for these prices.</p>
        )}
      </section>

      {children}

      <section aria-labelledby="moves" className="mt-12">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div>
            <h2 id="moves" className="text-2xl">
              What moved
            </h2>
            <p className="num mt-1.5 text-ink-2">
              {rising} of {stocks.length} tracked stocks rose, {falling} fell.
            </p>
          </div>
          <Segmented legend="Period for moves" options={SPANS} value={span} onChange={setSpan} className="max-sm:w-full" />
        </div>
        <div className="mt-6 grid gap-x-12 gap-y-10 lg:grid-cols-3">
          <Movers title="Strongest" stocks={up} span={span} empty="Nothing rose over this period." />
          <Movers title="Weakest" stocks={down} span={span} empty="Nothing fell over this period." />
          <div>
            <h3 className="text-lg">Sectors</h3>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {sectors.map(({ id, name, change }) => (
                <li key={id}>
                  <Link
                    href={`/sectors?sector=${id}`}
                    className="group grid min-h-10 grid-cols-[4rem_1fr_4rem] items-center gap-3 text-sm"
                  >
                    <span className="group-hover:text-accent">{name}</span>
                    <span aria-hidden className="relative h-2">
                      <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line-strong" />
                      <span
                        className={cx("absolute inset-y-0 rounded-[2px]", change >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")}
                        style={{ width: `${(Math.abs(change) / reach) * 50}%` }}
                      />
                    </span>
                    <Change value={change} digits={1} className="text-right" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/sectors" className="mt-3 inline-flex h-11 items-center gap-2 font-medium text-accent">
              See them as bubbles <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        </div>
      </section>
      <p className="mt-10 text-sm text-ink-2">{current.sourceNote}</p>
    </Stocks>
  );
}

function Movers({ title, stocks, span, empty }: { title: string; stocks: StockSummary[]; span: Span; empty: string }) {
  return (
    <div>
      <h3 className="text-lg">{title}</h3>
      {stocks.length === 0 ? (
        <p className="mt-3 border-t border-line pt-4 text-ink-2">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {stocks.map((stock) => (
            <li key={stock.symbol}>
              <Link href={stockPath(stock.symbol)} className="group grid min-h-[4.05rem] grid-cols-[1fr_auto_4rem] items-center gap-3 py-2">
                <span className="min-w-0">
                  <span className="ticker group-hover:text-accent">{stock.symbol}</span>
                  <span className="block truncate text-sm text-ink-2">{stock.name}</span>
                </span>
                <span className="num text-sm">{formatPrice(stock.price)}</span>
                <Change value={moveOver(stock, span)} digits={1} className="text-right" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
