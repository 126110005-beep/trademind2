"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { isMarketOpen } from "./calendar";
import { applyQuotes } from "./terrain";
import type { MarketDataset, QuoteBoard } from "./types";

const POLL_MS = 60_000;
const KEEP_MS = 10 * 60_000;

/** Several components show the same data, so requests are shared and briefly remembered. */
const memory = new Map<string, { at: number; reply: Promise<unknown> }>();

function load<T>(url: string, keepFor: number): Promise<T> {
  const known = memory.get(url);
  if (known && Date.now() - known.at < keepFor) return known.reply as Promise<T>;
  // "no-cache" still uses the browser cache, but asks the server first. The server's own caching
  // headers would otherwise let the browser show an old copy while it refreshes in the background.
  const reply = fetch(url, { cache: "no-cache" }).then((response) => {
    if (!response.ok) throw new Error(`${url} replied with ${response.status}`);
    return response.json() as Promise<T>;
  });
  memory.set(url, { at: Date.now(), reply });
  reply.catch(() => memory.delete(url));
  return reply;
}

/** Delayed quotes. While NSE is open and the tab is visible, asks this server every minute for newer ones. */
export function useQuotes(enabled: boolean): QuoteBoard | null {
  const [board, setBoard] = useState<QuoteBoard | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () =>
      load<QuoteBoard | null>("/api/market/quotes", POLL_MS - 5_000)
        .then((next) => active && setBoard(next))
        // The prices on screen keep their own timestamp, so a missed refresh is safe to skip.
        .catch(() => undefined);
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && isMarketOpen(new Date())) void refresh();
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [enabled]);
  return board;
}

/** Full daily history with the newest quotes laid over it. */
export function useMarketData() {
  const [history, setHistory] = useState<MarketDataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    load<MarketDataset>("/api/market/terrain", KEEP_MS)
      .then((dataset) => {
        if (!active) return;
        setHistory(dataset);
        setFailed(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn("Market history did not load:", error);
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const board = useQuotes(history !== null && history.status !== "SAMPLE");
  const dataset = useMemo(() => history && applyQuotes(history, board), [history, board]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((count) => count + 1);
  }, []);
  return { dataset, failed: failed && history === null, retry };
}
