"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { cx } from "@/lib/cx";
import { isMarketOpen } from "@/lib/market/calendar";
import { formatPercent } from "@/lib/format";
import type { IndexQuote } from "@/lib/market/types";
import { useMarketData } from "@/lib/market/use-market-data";
import { Change } from "../ui/change";
import { Sparkline } from "../ui/sparkline";

const POLL_MS = 60_000;
const levels = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * How the market did in its last session: the NIFTY 50, and how many of the tracked stocks rose and fell.
 * It is beside the heading, under the time the prices carry. While NSE is open it asks for a newer
 * index value every minute, so that this line is never older than the stocks next to it.
 */
export function MarketLine() {
  const { dataset } = useMarketData();
  const [quote, setQuote] = useState<IndexQuote | null>(null);

  const trades = dataset !== null && dataset.status !== "SAMPLE";
  useEffect(() => {
    if (!trades) return;
    let active = true;
    const refresh = () =>
      fetch("/api/market/index", { cache: "no-cache" })
        .then((response) => (response.ok ? (response.json() as Promise<IndexQuote | null>) : null))
        .then((next) => active && next && setQuote(next))
        // The value on screen keeps the time the whole page carries, so a missed refresh is safe to skip.
        .catch(() => undefined);
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && isMarketOpen(new Date())) void refresh();
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [trades]);

  const market = useMemo(() => {
    if (!dataset) return null;
    const stocks = dataset.stocks.map(({ close }) => close);
    const last = dataset.dates.length - 1;
    // A newer index value than the stored closes is used as it is; it brings its own previous close.
    const fresh = quote && quote.session >= dataset.dates[last] ? quote : null;
    const closes = dataset.indices.find(({ id }) => id === "NIFTY 50" && !fresh)?.close;
    const value = fresh?.value ?? closes?.[closes.length - 1];
    const before = fresh?.previousClose ?? closes?.[closes.length - 2];
    const year = closes?.slice(-253).filter((_, i, all) => (all.length - 1 - i) % 5 === 0);
    return {
      value,
      day: value !== undefined && before ? (value / before - 1) * 100 : null,
      year,
      // A session without prices yet, just after the open, is not counted as a day on which nothing moved.
      counted: stocks.every((close) => close.length === dataset.dates.length),
      rising: stocks.filter((close) => close[last] > close[last - 1]).length,
      falling: stocks.filter((close) => close[last] < close[last - 1]).length,
      total: stocks.length,
    };
  }, [dataset, quote]);

  if (!market) return null;
  const { value, day, year, counted, rising, falling, total } = market;
  if (value === undefined && !counted) return null;

  return (
    <Link
      href="/dashboard"
      className="group pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-x-6 gap-y-1.5 rounded-control border-l-2 border-line-strong pl-3.5 transition-colors hover:border-accent hover:text-accent max-md:mt-5"
    >
      {value !== undefined && (
        <span className="flex items-center gap-3">
          <span className="text-sm text-ink-2 group-hover:text-inherit">NIFTY 50</span>
          <span className="num text-lg font-medium">{levels.format(value)}</span>
          {day !== null && <Change value={day} className="font-medium" />}
          {year && year.length > 1 && <Sparkline values={year} className="h-7 w-20 max-sm:hidden" />}
        </span>
      )}
      {counted && (
        <span className="text-sm text-ink-2 group-hover:text-inherit">
          <span className="num text-up">{rising}</span> of {total} tracked stocks rose,{" "}
          <span className={cx("num", falling > 0 && "text-down")}>{falling}</span> fell
        </span>
      )}
      <span className="sr-only">{value !== undefined && day !== null ? `, ${formatPercent(day, 2)} in the last session` : ""}. Open the dashboard</span>
    </Link>
  );
}
