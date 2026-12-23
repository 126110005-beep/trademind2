"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { cx } from "@/lib/cx";
import { formatPercent } from "@/lib/format";
import { summarise, type StockSummary } from "@/lib/market/summary";
import { PERIODS, type PeriodId } from "@/lib/market/terrain";
import { SECTORS, stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { Change } from "../ui/change";
import { Segmented } from "../ui/segmented";

/** One line per sector with a dot per stock, so you can see whether a sector moved together. */
export function SectorSpread({ initial }: { initial: StockSummary[] }) {
  const { dataset } = useMarketData();
  const stocks = useMemo(() => (dataset ? summarise(dataset) : initial), [dataset, initial]);
  const [period, setPeriod] = useState<PeriodId>("1M");
  const reach = Math.max(...stocks.map((stock) => Math.abs(stock.changes[period])), 1);
  const place = (change: number) => 50 + (change / reach) * 48;

  const rows = SECTORS.map((sector) => {
    const members = stocks
      .filter((stock) => stock.sector === sector.id)
      .sort((a, b) => b.changes[period] - a.changes[period]);
    const average = members.reduce((sum, stock) => sum + stock.changes[period], 0) / members.length;
    return { ...sector, members, average };
  })
    .filter(({ members }) => members.length > 0)
    .sort((a, b) => b.average - a.average);

  return (
    <section aria-labelledby="spread" className="px-4 py-16 md:px-8 md:py-24">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div className="max-w-xl">
            <h2 id="spread" className="text-2xl md:text-3xl">
              Did the whole sector move, or one stock?
            </h2>
            <p className="mt-2.5 text-ink-2">
              Each dot is a stock, placed by its return. Dots bunched together mean the sector moved as one.
            </p>
          </div>
          <Segmented legend="Period for the sector comparison" options={PERIODS} value={period} onChange={setPeriod} className="max-sm:w-full" />
        </div>

        <p aria-hidden className="mt-8 grid grid-cols-[6rem_4.5rem_1fr_9rem_9rem] gap-x-6 pb-2 text-sm text-ink-2 max-md:hidden">
          <span>Sector</span>
          <span className="text-right">Average</span>
          <span />
          <span>Strongest</span>
          <span>Weakest</span>
        </p>
        <ul className="divide-y divide-line border-y border-line max-md:mt-8">
          {rows.map(({ id, name, members, average }) => (
            <li
              key={id}
              className="grid items-center gap-x-6 gap-y-1 py-3 max-md:grid-cols-[1fr_auto] md:grid-cols-[6rem_4.5rem_1fr_9rem_9rem]"
            >
              <Link href={`/stocks?sector=${id}`} className="font-medium hover:text-accent">
                {name}
              </Link>
              <Change value={average} digits={1} className="text-right max-md:col-start-2" />
              <div className="relative h-9 max-md:col-span-2">
                <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-line" />
                <span aria-hidden className="absolute inset-y-1.5 left-1/2 w-px bg-line-strong" />
                {members.map((stock) => {
                  const change = stock.changes[period];
                  return (
                    <Link
                      key={stock.symbol}
                      href={stockPath(stock.symbol)}
                      aria-label={`${stock.name}, ${formatPercent(change, 1)}`}
                      style={{ left: `${place(change)}%` }}
                      className="group absolute top-1/2 grid size-6 -translate-1/2 place-items-center transition-[left] duration-500 ease-out hover:z-10 focus-visible:z-10"
                    >
                      <span
                        className={cx(
                          "size-3 rounded-full border-2 border-bg transition-transform group-hover:scale-140",
                          change >= 0 ? "bg-up" : "bg-down",
                        )}
                      />
                      <span className="panel num pointer-events-none absolute bottom-full hidden px-2 py-1 text-xs whitespace-nowrap group-hover:block group-focus-visible:block">
                        <span className="ticker">{stock.symbol}</span> {formatPercent(change, 1)}
                      </span>
                    </Link>
                  );
                })}
              </div>
              <p className="flex justify-between gap-4 text-sm max-md:col-span-2 md:contents">
                <Extreme label="Strongest" stock={members[0]} change={members[0].changes[period]} />
                {members.length > 1 && (
                  <Extreme label="Weakest" stock={members[members.length - 1]} change={members[members.length - 1].changes[period]} />
                )}
              </p>
            </li>
          ))}
        </ul>
        <p className="num mt-3 flex justify-between text-xs text-ink-2 md:mr-[21rem] md:ml-[13.5rem]">
          <span>{formatPercent(-reach, 0)}</span>
          <span>0%</span>
          <span>{formatPercent(reach, 0)}</span>
        </p>
      </div>
    </section>
  );
}

function Extreme({ label, stock, change }: { label: string; stock: StockSummary; change: number }) {
  return (
    <Link
      href={stockPath(stock.symbol)}
      className="flex items-baseline gap-1.5 hover:text-accent md:justify-between md:text-sm"
    >
      <span className="sr-only">{label}: </span>
      <span className="ticker">{stock.symbol}</span>
      <Change value={change} digits={1} />
    </Link>
  );
}
