"use client";

import { ArrowDown, ArrowUp, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { cx } from "@/lib/cx";
import { formatCap, formatPrice, formatVolume } from "@/lib/format";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import { PERIODS, type PeriodId } from "@/lib/market/terrain";
import type { SectorId } from "@/lib/market/types";
import { isSectorId, SECTORS, sectorName, stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { Change } from "../ui/change";
import { DataStamp } from "../ui/data-stamp";
import { Segmented } from "../ui/segmented";
import { Sparkline } from "../ui/sparkline";

type SortKey = "symbol" | "price" | "day" | PeriodId | "volume" | "cap";

const COLUMNS: { key: SortKey; label: string; long: string; hide?: string }[] = [
  { key: "price", label: "Price", long: "Price" },
  { key: "day", label: "Day", long: "Return, last session" },
  ...PERIODS.map(({ id, name }) => ({ key: id, label: id, long: `Return, ${name}`, hide: id === "6M" ? "max-xl:hidden" : undefined })),
  { key: "volume", label: "Volume", long: "Shares traded, last session", hide: "max-lg:hidden" },
  { key: "cap", label: "Mkt cap (est.)", long: "Estimated market cap", hide: "max-xl:hidden" },
];

const read = (stock: StockSummary, key: SortKey): number | string => {
  switch (key) {
    case "symbol":
      return stock.symbol;
    case "price":
      return stock.price;
    case "day":
      return stock.dayChange;
    case "volume":
      return stock.volume;
    case "cap":
      return stock.capCr ?? 0;
    default:
      return stock.changes[key];
  }
};

export function StockTable({ initial, stamp }: { initial: StockSummary[]; stamp: Stamp }) {
  const router = useRouter();
  const params = useSearchParams();
  const { dataset } = useMarketData();
  const stocks = useMemo(() => (dataset ? summarise(dataset) : initial), [dataset, initial]);
  const current = dataset ? stampOf(dataset) : stamp;

  const requested = params.get("sector");
  const sector: SectorId | "all" = isSectorId(requested) ? requested : "all";
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: "1Y", ascending: false });

  const sectors = [
    { id: "all" as const, label: "All" },
    ...SECTORS.filter(({ id }) => stocks.some((stock) => stock.sector === id)).map(({ id, name }) => ({ id, label: name })),
  ];
  const columns = COLUMNS.filter(({ key }) => key !== "cap" || stocks.some((stock) => stock.capCr !== null));

  const needle = query.trim().toLowerCase();
  const rows = stocks
    .filter((stock) => sector === "all" || stock.sector === sector)
    .filter((stock) => !needle || stock.symbol.toLowerCase().includes(needle) || stock.name.toLowerCase().includes(needle))
    .sort((a, b) => {
      const [left, right] = [read(a, sort.key), read(b, sort.key)];
      const order = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right);
      return sort.ascending ? order : -order;
    });

  const sortBy = (key: SortKey) =>
    setSort((now) => (now.key === key ? { key, ascending: !now.ascending } : { key, ascending: key === "symbol" }));

  // Phones have room for one return column, so it follows the chosen sort.
  const phoneColumn: SortKey = sort.key === "symbol" || sort.key === "price" ? "day" : sort.key;
  const phone = (key: SortKey) => key !== "price" && key !== phoneColumn && "max-md:hidden";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h1 className="text-3xl">{sector === "all" ? "Stocks" : `${sectorName(sector)} stocks`}</h1>
        <DataStamp status={current.status} asOf={current.asOf} />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <label className="flex h-11 items-center gap-2.5 rounded-control border border-line-strong bg-surface px-3 focus-within:outline-2 focus-within:outline-accent max-sm:w-full sm:w-60 md:h-10">
          <Search aria-hidden className="size-4 text-ink-3" />
          <span className="sr-only">Filter by symbol or company</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Symbol or company"
            className="w-full bg-transparent text-base outline-none placeholder:text-ink-3 md:text-sm"
          />
        </label>
        <div className="no-scrollbar overflow-x-auto max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:px-4">
          <Segmented
            legend="Sector"
            options={sectors}
            value={sector}
            onChange={(next) => router.replace(next === "all" ? "/stocks" : `/stocks?sector=${next}`, { scroll: false })}
            className="max-md:w-max"
          />
        </div>
        <label className="flex h-11 w-full items-center gap-3 md:hidden">
          <span className="text-sm text-ink-2">Sort by</span>
          <select
            value={sort.key}
            onChange={(event) => setSort({ key: event.target.value as SortKey, ascending: event.target.value === "symbol" })}
            className="h-11 flex-1 rounded-control border border-line-strong bg-surface px-3 text-base"
          >
            <option value="symbol">Symbol</option>
            {columns.map(({ key, long }) => (
              <option key={key} value={key}>
                {long}
              </option>
            ))}
          </select>
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="mt-10 border-y border-line py-14 text-center">
          <p>Nothing here matches “{query}”.</p>
          <button type="button" onClick={() => setQuery("")} className="mt-3 h-11 px-4 font-medium text-accent">
            Clear the filter
          </button>
        </div>
      ) : (
        <table className="num mt-6 w-full text-sm">
          <caption className="sr-only">
            {rows.length} stocks. Column headings sort the table.
          </caption>
          <thead>
            <tr className="border-b border-line-strong text-ink-2">
              <SortHeader label="Stock" long="Symbol" column="symbol" sort={sort} onSort={sortBy} align="left" />
              <th scope="col" className="px-3 text-left font-normal max-sm:hidden">
                Past year
              </th>
              {columns.map(({ key, label, long, hide }) => (
                <SortHeader
                  key={key}
                  label={label}
                  long={long}
                  column={key}
                  sort={sort}
                  onSort={sortBy}
                  className={cx(hide, phone(key))}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((stock) => (
              <tr key={stock.symbol} className="relative border-b border-line transition-colors hover:bg-surface">
                <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                  {/* The link stretches over the whole row. */}
                  <Link href={stockPath(stock.symbol)} className="ticker text-[0.9375rem] after:absolute after:inset-0">
                    {stock.symbol}
                  </Link>
                  <span className="block max-w-[11rem] truncate text-ink-2">{stock.name}</span>
                </th>
                <td className="px-3 max-sm:hidden">
                  <Sparkline values={stock.spark} className="h-7 w-20" />
                </td>
                {columns.map(({ key, hide }) => (
                  <td key={key} className={cx("px-3 text-right whitespace-nowrap last:pr-0", hide, phone(key))}>
                    <Cell stock={stock} column={key} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-4 text-sm text-ink-2">{current.sourceNote}</p>
    </>
  );
}

function Cell({ stock, column }: { stock: StockSummary; column: SortKey }) {
  if (column === "price") return formatPrice(stock.price);
  if (column === "volume") return formatVolume(stock.volume);
  if (column === "cap") return stock.capCr === null ? "Not available" : formatCap(stock.capCr);
  return <Change value={Number(read(stock, column))} digits={1} />;
}

function SortHeader({
  label,
  long,
  column,
  sort,
  onSort,
  align = "right",
  className,
}: {
  label: string;
  long: string;
  column: SortKey;
  sort: { key: SortKey; ascending: boolean };
  onSort: (key: SortKey) => void;
  align?: "left" | "right";
  className?: string | false;
}) {
  const active = sort.key === column;
  const Icon = sort.ascending ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}
      className={cx("font-normal", align === "right" ? "px-3 text-right last:pr-0" : "text-left", className)}
    >
      <button
        type="button"
        title={long}
        onClick={() => onSort(column)}
        className={cx("inline-flex h-10 items-center gap-1 whitespace-nowrap hover:text-ink", active && "text-ink")}
      >
        {label}
        {active && <Icon aria-hidden className="size-3.5" />}
      </button>
    </th>
  );
}
