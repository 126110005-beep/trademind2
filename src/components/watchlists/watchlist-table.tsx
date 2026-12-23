"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { formatPrice } from "@/lib/format";
import type { StockSummary } from "@/lib/market/summary";
import { findStock, stockPath } from "@/lib/market/universe";
import { Change } from "../ui/change";
import { IconButton } from "../ui/icon-button";
import { Sparkline } from "../ui/sparkline";

const COLUMNS = [
  { key: "day", label: "Day" },
  { key: "1M", label: "1M", hide: "max-md:hidden" },
  { key: "1Y", label: "1Y", hide: "max-md:hidden" },
] as const;

export function WatchlistTable({
  name,
  symbols,
  stocks,
  onRemove,
}: {
  name: string;
  symbols: string[];
  stocks: StockSummary[];
  /** Leave out for a table that only shows the list. */
  onRemove?: (symbol: string) => void;
}) {
  return (
    <table className="num w-full text-sm">
      <caption className="sr-only">Stocks on the list {name}</caption>
      <thead>
        <tr className="border-b border-line-strong text-ink-2 [&>th]:h-10 [&>th]:font-normal">
          <th scope="col" className="text-left">
            Stock
          </th>
          <th scope="col" className="px-3 text-left max-sm:hidden">
            Past year
          </th>
          <th scope="col" className="px-3 text-right">
            Price
          </th>
          {COLUMNS.map((column) => (
            <th key={column.key} scope="col" className={cx("px-3 text-right last:pr-0", "hide" in column && column.hide)}>
              {column.label}
            </th>
          ))}
          {onRemove && (
            <th scope="col" className="w-10">
              <span className="sr-only">Remove</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {symbols.map((symbol) => {
          const stock = stocks.find((entry) => entry.symbol === symbol);
          return (
            <tr key={symbol} className="relative border-b border-line transition-colors hover:bg-surface">
              <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                {findStock(symbol) ? (
                  <Link href={stockPath(symbol)} className="ticker text-[0.9375rem] after:absolute after:inset-0">
                    {symbol}
                  </Link>
                ) : (
                  <span className="ticker text-[0.9375rem]">{symbol}</span>
                )}
                <span className="block max-w-[11rem] truncate text-ink-2 max-sm:max-w-[8rem]">
                  {findStock(symbol)?.name ?? "No longer tracked here"}
                </span>
              </th>
              {stock ? (
                <>
                  <td className="px-3 max-sm:hidden">
                    <Sparkline values={stock.spark} className="h-7 w-20" />
                  </td>
                  <td className="px-3 text-right whitespace-nowrap">{formatPrice(stock.price)}</td>
                  {COLUMNS.map((column) => (
                    <td key={column.key} className={cx("px-3 text-right last:pr-0", "hide" in column && column.hide)}>
                      <Change value={column.key === "day" ? stock.dayChange : stock.changes[column.key]} digits={1} />
                    </td>
                  ))}
                </>
              ) : (
                <>
                  <td className="max-sm:hidden" />
                  <td colSpan={2} className="px-3 text-right text-ink-2">
                    No price at the moment
                  </td>
                  <td colSpan={2} className="max-md:hidden" />
                </>
              )}
              {onRemove && (
                <td>
                  <IconButton label={`Remove ${symbol}`} onClick={() => onRemove(symbol)} className="relative z-10">
                    <X aria-hidden />
                  </IconButton>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
