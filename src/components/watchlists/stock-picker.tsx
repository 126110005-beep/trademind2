"use client";

import { Command } from "cmdk";
import { Check, Plus } from "lucide-react";
import { cx } from "@/lib/cx";
import type { StockSummary } from "@/lib/market/summary";
import { sectorName } from "@/lib/market/universe";

/** Search and tick stocks. It stays open, so several can be added in one go. */
export function StockPicker({
  stocks,
  chosen,
  onToggle,
}: {
  stocks: StockSummary[];
  chosen: string[];
  onToggle: (symbol: string, listed: boolean) => void;
}) {
  return (
    <Command label="Stocks" className="-mx-5 -mb-5 border-t border-line">
      <Command.Input
        autoFocus
        placeholder="Symbol, company or sector"
        className="h-12 w-full border-b border-line bg-transparent px-5 text-base outline-none placeholder:text-ink-3"
      />
      <Command.List className="h-[min(22rem,50dvh)] overflow-y-auto overscroll-contain p-2">
        <Command.Empty className="px-3 py-8 text-sm text-ink-2">
          No match. This version tracks {stocks.length} large NSE stocks.
        </Command.Empty>
        {stocks.map(({ symbol, name, sector }) => {
          const listed = chosen.includes(symbol);
          const Icon = listed ? Check : Plus;
          return (
            <Command.Item
              key={symbol}
              value={symbol}
              keywords={[name, sectorName(sector)]}
              onSelect={() => onToggle(symbol, !listed)}
              className="flex min-h-11 items-center gap-3 rounded-control px-3 text-sm text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink"
            >
              <span className="ticker w-28 shrink-0 text-ink">{symbol}</span>
              <span className="truncate">{name}</span>
              <Icon aria-hidden className={cx("ml-auto size-4 shrink-0", listed ? "text-accent" : "text-ink-3")} />
              <span className="sr-only">{listed ? "On this list. Select to take it off." : "Select to add."}</span>
            </Command.Item>
          );
        })}
      </Command.List>
    </Command>
  );
}
