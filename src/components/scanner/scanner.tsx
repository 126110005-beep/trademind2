"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScanReply } from "@/app/api/scanner/route";
import { Notice } from "@/components/account/form-parts";
import { SavedRow, type SavedPromise } from "@/components/strategies/saved-bar";
import { Button, buttonClass } from "@/components/ui/button";
import { Change } from "@/components/ui/change";
import { DataStamp } from "@/components/ui/data-stamp";
import { formatPrice } from "@/lib/format";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import type { SectorId } from "@/lib/market/types";
import { SECTORS, stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { EXAMPLES } from "@/lib/strategy/examples";
import { describeBuying, describeSelling, type Strategy } from "@/lib/strategy/schema";
import type { SavedStrategy } from "@/lib/strategy/saved";

type Universe = "strategy" | "all" | SectorId;
interface Choice {
  key: string;
  name: string;
  strategy: Strategy;
}

const FIRST: Choice = { key: `example:${EXAMPLES[0].id}`, name: EXAMPLES[0].name, strategy: EXAMPLES[0].strategy };

export function Scanner({ stocks, stamp, saved }: { stocks: StockSummary[]; stamp: Stamp; saved?: SavedPromise }) {
  const { dataset } = useMarketData();
  const currentStocks = useMemo(() => (dataset ? summarise(dataset) : stocks), [dataset, stocks]);
  const current = dataset ? stampOf(dataset) : stamp;
  const [choice, setChoice] = useState<Choice>(FIRST);
  const [universe, setUniverse] = useState<Universe>("strategy");
  const [result, setResult] = useState<ScanReply | null>(null);
  const [running, setRunning] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>(null);

  const strategy = useMemo<Strategy>(() => {
    if (universe === "strategy") return choice.strategy;
    if (universe === "all") return { ...choice.strategy, stocks: { in: "all" } };
    return { ...choice.strategy, stocks: { in: "sector", sector: universe } };
  }, [choice, universe]);

  const run = useCallback(async (next: Strategy) => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setRunning(true);
    setFailed(false);
    setResult(null);
    try {
      const response = await fetch("/api/scanner", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next),
        signal: mine.signal,
      });
      if (!response.ok) throw new Error(`The scanner answered with ${response.status}`);
      const reply = (await response.json()) as ScanReply;
      if (mine.signal.aborted) return;
      setResult(reply);
      setRunning(false);
    } catch (error) {
      if (mine.signal.aborted) return;
      console.warn("The scanner did not run:", error);
      setFailed(true);
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    // Start in a microtask: the effect subscribes to strategy changes without a cascading render.
    void Promise.resolve().then(() => {
      if (active) void run(strategy);
    });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [run, strategy]);

  const choose = (next: Choice) => setChoice(next);
  const openSaved = ({ id, name, strategy: next }: SavedStrategy) => choose({ key: `saved:${id}`, name, strategy: next });
  const displayStamp = result ? { status: result.status, asOf: result.asOf } : current;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h1 className="text-3xl">Scanner</h1>
          <p className="mt-2 max-w-2xl text-ink-2">
            Find stocks whose latest close satisfies a strategy&apos;s buy rules. Scanning is read-only and never places an order.
          </p>
        </div>
        <DataStamp status={displayStamp.status} asOf={displayStamp.asOf} />
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-2" role="group" aria-label="Example strategies">
        <span className="mr-1 w-20 text-sm text-ink-2">Examples</span>
        {EXAMPLES.map((example) => (
          <button
            key={example.id}
            type="button"
            aria-pressed={choice.key === `example:${example.id}`}
            onClick={() => choose({ key: `example:${example.id}`, name: example.name, strategy: example.strategy })}
            className="h-9 max-w-64 truncate rounded-control border border-line px-3 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-ink aria-pressed:border-line-strong aria-pressed:bg-surface-2 aria-pressed:text-ink"
          >
            {example.name}
          </button>
        ))}
      </div>
      {saved && (
        <Suspense fallback={null}>
          <SavedRow saved={saved} openId={choice.key.startsWith("saved:") ? choice.key.slice(6) : undefined} onOpen={openSaved} />
        </Suspense>
      )}

      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="scan-universe" className="mb-1.5 block text-sm font-medium">Universe</label>
          <select
            id="scan-universe"
            value={universe}
            onChange={(event) => setUniverse(event.target.value as Universe)}
            className="h-11 min-w-52 rounded-control border border-line-strong bg-surface px-3 text-base"
          >
            <option value="strategy">Strategy&apos;s stocks</option>
            <option value="all">All tracked stocks</option>
            {SECTORS.map((sector) => (
              <option key={sector.id} value={sector.id}>{sector.name}</option>
            ))}
          </select>
        </div>
        <Button look="quiet" disabled={running} onClick={() => void run(strategy)}>
          <RefreshCw aria-hidden className={running ? "animate-spin" : undefined} />
          {running ? "Scanning…" : "Scan now"}
        </Button>
      </div>
      <p className="mt-4 max-w-3xl text-sm text-ink-2" data-testid="scan-words">
        {describeBuying(strategy)} {describeSelling(strategy)}
      </p>

      <section aria-labelledby="scan-results" aria-busy={running} className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="scan-results" className="text-xl">Matches</h2>
            <p className="mt-1.5 text-sm text-ink-2">{choice.name} · latest available close</p>
          </div>
          {result && <p className="num text-sm text-ink-2">{result.matches.length} match{result.matches.length === 1 ? "" : "es"}</p>}
        </div>
        <p role="status" className="sr-only">{running ? "Scanning stocks" : result ? "Scan complete" : ""}</p>
        {failed && (
          <div className="mt-5 max-w-xl">
            <Notice tone="problem">The scanner did not run. Check your connection, then try again.</Notice>
            <Button className="mt-4" onClick={() => void run(strategy)}>Try again</Button>
          </div>
        )}
        {running && !failed && (
          <div aria-hidden className="mt-5 grid gap-4">
            <span className="skeleton h-5 w-40" />
            <span className="skeleton h-40 w-full" />
          </div>
        )}
        {!running && !failed && result && result.matches.length === 0 && (
          <p className="mt-5 border-t border-line pt-5 text-ink-2">No stocks match these buy rules on the latest close. Try another strategy or universe.</p>
        )}
        {!running && !failed && result && result.matches.length > 0 && (
          <div className="mt-5 overflow-x-auto border-y border-line">
            <table className="num w-full min-w-[43rem] text-sm">
              <caption className="sr-only">Stocks matching the selected buy rules at the latest close</caption>
              <thead>
                <tr className="border-b border-line text-left text-ink-2">
                  <th scope="col" className="py-3 pr-4 font-normal">Stock</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Latest close</th>
                  <th scope="col" className="px-3 py-3 text-right font-normal">Last session</th>
                  <th scope="col" className="px-3 py-3 font-normal">Sector</th>
                  <th scope="col" className="px-3 py-3 font-normal">Next</th>
                </tr>
              </thead>
              <tbody>
                {result.matches.map((match) => {
                  const stock = currentStocks.find((entry) => entry.symbol === match.symbol);
                  return (
                    <tr key={match.symbol} className="border-b border-line last:border-0">
                      <th scope="row" className="py-3 pr-4 text-left font-normal">
                        <Link href={stockPath(match.symbol)} className="ticker hover:text-accent">{match.symbol}</Link>
                        <span className="block max-w-52 truncate text-ink-2">{stock?.name ?? "Tracked stock"}</span>
                      </th>
                      <td className="px-3 py-3 text-right">{formatPrice(match.price)}</td>
                      <td className="px-3 py-3 text-right"><Change value={match.change} digits={2} /></td>
                      <td className="px-3 py-3 text-ink-2">{stock ? SECTORS.find((sector) => sector.id === stock.sector)?.name : "—"}</td>
                      <td className="py-3 pl-3">
                        <div className="flex flex-wrap gap-2">
                          <Link href={`/alerts?symbol=${match.symbol}`} className={buttonClass("quiet", "h-9 px-3 text-xs")}>Set alert</Link>
                          <Link href={`/paper?symbol=${match.symbol}`} className={buttonClass("quiet", "h-9 px-3 text-xs")}>Paper trade</Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-6 text-sm text-ink-2">{current.sourceNote} Signals use daily closes, not real-time prices.</p>
    </>
  );
}
