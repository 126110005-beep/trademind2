"use client";

import { Command } from "cmdk";
import { Moon, Search, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SectorId } from "@/lib/market/types";
import { SECTORS, sectorName, stockPath } from "@/lib/market/universe";
import type { navItems } from "./nav-items";
import { setTheme, useTheme } from "./preferences";

export interface SearchStock {
  symbol: string;
  name: string;
  sector: SectorId;
}

const item =
  "flex min-h-11 items-center gap-3 rounded-control px-3 text-sm text-ink-2 data-[selected=true]:bg-surface-2 data-[selected=true]:text-ink [&_svg]:size-4 [&_svg]:shrink-0";
const group =
  "p-1.5 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-ink-3";

export function StockSearch({ stocks, pages }: { stocks: SearchStock[]; pages: ReturnType<typeof navItems> }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const theme = useTheme();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
      const shortcut = event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
      if (shortcut || (event.key === "/" && !typing)) {
        event.preventDefault();
        setOpen((current) => (shortcut ? !current : true));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 items-center gap-2.5 rounded-control border border-line bg-surface px-3 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-ink max-sm:size-10 max-sm:justify-center max-sm:border-transparent max-sm:bg-transparent max-sm:px-0 sm:w-56 lg:w-44 xl:w-56"
      >
        <Search aria-hidden className="size-4 max-sm:size-[18px]" />
        <span className="max-sm:sr-only">Search stocks</span>
        <kbd className="ml-auto rounded border border-line px-1.5 font-sans text-xs text-ink-3 max-sm:hidden">/</kbd>
      </button>

      <Command.Dialog
        open={open}
        onOpenChange={setOpen}
        label="Search stocks and pages"
        overlayClassName="fixed inset-0 z-[60] bg-[#060c16]/60"
        contentClassName="fixed inset-x-3 top-[12dvh] z-[61] mx-auto max-w-xl"
        className="panel overflow-hidden shadow-(--shadow)"
      >
        <Command.Input
          placeholder="Symbol, company or sector"
          className="h-14 w-full border-b border-line bg-transparent px-5 text-base outline-none placeholder:text-ink-3"
        />
        <Command.List className="max-h-[min(24rem,60dvh)] overflow-y-auto overscroll-contain">
          <Command.Empty className="px-5 py-8 text-sm text-ink-2">
            No match. This version tracks {stocks.length} large NSE stocks.
          </Command.Empty>
          <Command.Group heading="Stocks" className={group}>
            {stocks.map((stock) => (
              <Command.Item
                key={stock.symbol}
                value={stock.symbol}
                keywords={[stock.name, sectorName(stock.sector)]}
                onSelect={run(() => router.push(stockPath(stock.symbol)))}
                className={item}
              >
                <span className="ticker w-28 shrink-0 text-ink">{stock.symbol}</span>
                <span className="truncate">{stock.name}</span>
                <span className="ml-auto text-xs text-ink-3 max-sm:hidden">{sectorName(stock.sector)}</span>
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Sectors" className={group}>
            {SECTORS.filter(({ id }) => stocks.some((stock) => stock.sector === id)).map(({ id, name }) => (
              <Command.Item
                key={id}
                value={`sector-${id}`}
                keywords={[name, "sector"]}
                onSelect={run(() => router.push(`/stocks?sector=${id}`))}
                className={item}
              >
                {name}
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Go to" className={group}>
            {pages.map(({ href, label, icon: Icon }) => (
              <Command.Item key={href} value={`page-${label}`} onSelect={run(() => router.push(href))} className={item}>
                <Icon aria-hidden />
                {label}
              </Command.Item>
            ))}
            <Command.Item
              value="theme"
              keywords={["dark", "light", "appearance"]}
              onSelect={run(() => setTheme(theme === "dark" ? "light" : "dark"))}
              className={item}
            >
              {theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}
              Switch to {theme === "dark" ? "light" : "dark"} theme
            </Command.Item>
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </>
  );
}
