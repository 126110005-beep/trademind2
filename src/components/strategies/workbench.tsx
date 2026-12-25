"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import type { BacktestReply } from "@/app/api/backtest/route";
import type { StockSummary } from "@/lib/market/summary";
import { EXAMPLES, START } from "@/lib/strategy/examples";
import { sameStrategy, type Strategy } from "@/lib/strategy/schema";
import { Notice } from "../account/form-parts";
import { Button } from "../ui/button";
import { Builder } from "./builder";
import { readDraft, writeDraft, type Draft } from "./draft";
import { Results } from "./results";
import { pill, SaveButtons, SavedRow, type SavedPromise } from "./saved-bar";
import { ResultSummary } from "./summary";

interface Tested {
  strategy: Strategy;
  result: BacktestReply;
}

const FIRST: Draft = { strategy: START, source: null };

async function ask(strategy: Strategy, signal: AbortSignal): Promise<BacktestReply> {
  const response = await fetch("/api/backtest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(strategy),
    signal,
  });
  if (!response.ok) throw new Error(`The test answered with ${response.status}`);
  return (await response.json()) as BacktestReply;
}

/** Builder on one side, the newest test on the other. `saved` is left out when this copy has no accounts. */
export function Workbench({ stocks, saved }: { stocks: StockSummary[]; saved?: SavedPromise }) {
  const [draft, setDraft] = useState<Draft>(FIRST);
  const [tested, setTested] = useState<Tested | null>(null);
  const [running, setRunning] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>(null);
  const { strategy, source } = draft;

  const run = async (next: Strategy): Promise<boolean> => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setRunning(true);
    setFailed(false);
    try {
      const result = await ask(next, mine.signal);
      if (mine.signal.aborted) return false;
      setTested({ strategy: next, result });
      setRunning(false);
      return true;
    } catch (error) {
      if (mine.signal.aborted) return false;
      console.warn("The test did not run:", error);
      setFailed(true);
      setRunning(false);
      return false;
    }
  };

  // The first test runs by itself, so that the page shows at once what a result looks like.
  const begin = useRef(run);
  useEffect(() => {
    const kept = readDraft() ?? FIRST;
    const first = begin.current;
    void Promise.resolve().then(() => {
      setDraft(kept);
      return first(kept.strategy);
    });
    return () => request.current?.abort();
  }, []);

  const keep = (next: Draft) => {
    setDraft(next);
    writeDraft(next);
  };
  const open = (next: Draft) => {
    keep(next);
    void run(next.strategy);
  };
  const show = () => {
    const heading = document.getElementById("results");
    // Where the results are below the form, they are out of sight.
    if (!heading || !window.matchMedia("(width < 64rem)").matches) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    heading.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    heading.focus({ preventScroll: true });
  };
  const runAndShow = async () => {
    if (running && tested) return;
    if (await run(strategy)) show();
  };

  const example = source?.kind === "example" ? EXAMPLES.find(({ id }) => id === source.id) : undefined;
  const untouched = example && sameStrategy(example.strategy, strategy);
  const stale = tested && !sameStrategy(tested.strategy, strategy);

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-2" role="group" aria-label="Examples">
        <span className="mr-1 w-20 text-sm text-ink-2">Examples</span>
        {EXAMPLES.map(({ id, name, strategy: next }) => (
          <button
            key={id}
            type="button"
            aria-pressed={example?.id === id}
            onClick={() => open({ strategy: next, source: { kind: "example", id, name } })}
            className={pill}
          >
            {name}
          </button>
        ))}
      </div>
      {saved && (
        <Suspense fallback={null}>
          <SavedRow
            saved={saved}
            openId={source?.kind === "saved" ? source.id : undefined}
            onOpen={({ id, name, strategy: next }) => open({ strategy: next, source: { kind: "saved", id, name } })}
          />
        </Suspense>
      )}

      {/* Narrow screens read top to bottom: the short result, the form, then everything the test found. */}
      <ResultSummary result={tested?.result ?? null} running={running} stale={Boolean(stale)} failed={failed} onShow={show} />

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-12 lg:grid-cols-[23rem_minmax(0,1fr)] xl:grid-cols-[25rem_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <h2 className="text-xl break-words">{source ? source.name : "New strategy"}</h2>
              {example && <p className="mt-1.5 text-ink-2">{untouched ? example.idea : "Changed from the example."}</p>}
            </div>
            {saved && (
              <Suspense fallback={<span aria-hidden className="skeleton h-10 w-28" />}>
                <SaveButtons
                  saved={saved}
                  openId={source?.kind === "saved" ? source.id : undefined}
                  strategy={strategy}
                  suggestion={source?.kind === "example" ? source.name : ""}
                  onKept={(kept) => keep({ strategy, source: kept && { kind: "saved", ...kept } })}
                />
              </Suspense>
            )}
          </div>
          <Builder
            strategy={strategy}
            onChange={(next) => keep({ strategy: next, source })}
            onRun={() => void runAndShow()}
            running={running}
            stocks={stocks}
          />
        </div>

        <section
          aria-label="Test results"
          aria-busy={running}
          className="min-w-0 max-lg:mt-0 max-lg:border-t max-lg:border-line max-lg:pt-10"
        >
          <p role="status" className="sr-only">
            {running ? "Testing" : tested && !failed ? "The test is done." : ""}
          </p>
          {failed && (
            <div className="mb-6 max-w-xl">
              <Notice tone="problem">The test did not run. Check your connection, then try again.</Notice>
              {!tested && (
                <Button onClick={() => void runAndShow()} className="mt-4">
                  Try again
                </Button>
              )}
            </div>
          )}
          {stale && !running && !failed && (
            <p className="mb-6 border-l-2 border-line-strong pl-3.5 text-ink-2">
              You have changed the strategy since. These results are from before that.
            </p>
          )}
          {tested ? (
            <div className={running ? "opacity-50 transition-opacity delay-150" : undefined}>
              <Results key={JSON.stringify(tested.strategy)} result={tested.result} strategy={tested.strategy} />
            </div>
          ) : (
            !failed && <ResultSkeleton />
          )}
        </section>
      </div>
    </>
  );
}

function ResultSkeleton() {
  return (
    <div aria-hidden className="grid gap-5">
      <span className="skeleton h-9 w-3/4" />
      <span className="skeleton h-5 w-full" />
      <span className="skeleton mt-4 h-72" />
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className="skeleton h-6" />
      ))}
    </div>
  );
}
