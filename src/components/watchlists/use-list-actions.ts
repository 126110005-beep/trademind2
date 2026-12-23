"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { setListed, type ListResult } from "@/lib/watchlists/actions";
import type { Watchlist } from "@/lib/watchlists/data";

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
  const [problem, setProblem] = useState<string>();
  const [pending, start] = useTransition();

  const run = (action: () => Promise<ListResult>, onSaved?: (result: ListResult) => void) =>
    start(async () => {
      setProblem(undefined);
      try {
        const result = await action();
        if (result.problem) setProblem(result.problem);
        else onSaved?.(result);
      } catch (error) {
        // Being sent to the sign-in page also arrives here as an error.
        unstable_rethrow(error);
        setProblem("That was not saved. Check your connection, then try again.");
      }
    });

  const toggle = (change: Toggle) =>
    run(() => {
      show(change);
      return setListed(change.id, change.symbol, change.listed);
    });

  return { lists, problem, clearProblem: () => setProblem(undefined), pending, run, toggle };
}
