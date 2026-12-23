"use client";

import { useOptimistic } from "react";
import { setListed } from "@/lib/watchlists/actions";
import type { Watchlist } from "@/lib/watchlists/data";
import { useSaving } from "../use-saving";

interface Toggle {
  id: string;
  symbol: string;
  listed: boolean;
}

const apply = (lists: Watchlist[], { id, symbol, listed }: Toggle) =>
  lists.map((list) => {
    if (list.id !== id) return list;
    const others = list.symbols.filter((entry) => entry !== symbol);
    return { ...list, symbols: listed ? [...others, symbol] : others };
  });

/** Runs changes to watchlists. Adding and removing show at once, and are undone if the server refuses. */
export function useListActions(saved: Watchlist[]) {
  const [lists, show] = useOptimistic(saved, apply);
  const { run, ...saving } = useSaving();

  const toggle = (change: Toggle) =>
    run(() => {
      show(change);
      return setListed(change.id, change.symbol, change.listed);
    });

  return { lists, ...saving, run, toggle };
}
