"use client";

import Link from "next/link";
import { useState } from "react";
import type { Watchlist } from "@/lib/watchlists/data";
import { buttonClass } from "../ui/button";
import { WatchlistTable } from "../watchlists/watchlist-table";
import { useStocks } from "./overview";

export function YourList({ lists }: { lists: Watchlist[] }) {
  const stocks = useStocks();
  // Opens on a list with something in it.
  const [chosen, choose] = useState(() => (lists.find(({ symbols }) => symbols.length > 0) ?? lists.at(0))?.id);
  const list = lists.find(({ id }) => id === chosen) ?? lists.at(0);

  return (
    <section aria-labelledby="your-list" className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <h2 id="your-list" className="text-2xl">
          {lists.length === 1 ? lists[0].name : "Your watchlists"}
        </h2>
        <div className="flex items-center gap-4 max-sm:w-full">
          {lists.length > 1 && (
            <label className="min-w-0 max-sm:flex-1">
              <span className="sr-only">List to show</span>
              <select
                value={list?.id}
                onChange={(event) => choose(event.target.value)}
                className="h-11 w-full max-w-60 rounded-control border border-line-strong bg-surface px-3 text-base max-sm:max-w-none"
              >
                {lists.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Link
            href={list ? `/watchlists?list=${list.id}` : "/watchlists"}
            className="inline-flex h-11 items-center font-medium text-accent"
          >
            Edit
          </Link>
        </div>
      </div>
      {list && list.symbols.length > 0 ? (
        <div className="mt-3">
          <WatchlistTable name={list.name} symbols={list.symbols} stocks={stocks} />
        </div>
      ) : (
        <div className="mt-4 border-y border-line py-6">
          <p className="text-ink-2">{list ? "Nothing on this list yet." : "You have no lists yet."}</p>
          <Link href={list ? `/watchlists?list=${list.id}` : "/watchlists"} className={buttonClass("quiet", "mt-4")}>
            {list ? "Add stocks" : "Make a list"}
          </Link>
        </div>
      )}
    </section>
  );
}
