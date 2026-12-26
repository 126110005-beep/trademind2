"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Notice, Field } from "@/components/account/form-parts";
import { Button } from "@/components/ui/button";
import { DataStamp } from "@/components/ui/data-stamp";
import { Dialog } from "@/components/ui/dialog";
import { alertStatus } from "@/lib/alerts/types";
import type { PriceAlert } from "@/lib/alerts/types";
import { checkAlerts, createAlert, deleteAlert, setAlertEnabled } from "@/lib/alerts/actions";
import { formatDate, formatPrice, formatTimestamp } from "@/lib/format";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import { stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { useSaving } from "../use-saving";

export function AlertCenter({
  initial,
  stocks,
  stamp,
  initialSymbol,
}: {
  initial: PriceAlert[];
  stocks: StockSummary[];
  stamp: Stamp;
  initialSymbol?: string;
}) {
  const router = useRouter();
  const { dataset } = useMarketData();
  const currentStocks = useMemo(() => (dataset ? summarise(dataset) : stocks), [dataset, stocks]);
  const current = dataset ? stampOf(dataset) : stamp;
  const first = initialSymbol && currentStocks.some((stock) => stock.symbol === initialSymbol) ? initialSymbol : currentStocks[0]?.symbol;
  const [symbol, setSymbol] = useState(first ?? "");
  const [direction, setDirection] = useState<"above" | "below">("above");
  const [target, setTarget] = useState("");
  const selectedStock = currentStocks.find((stock) => stock.symbol === symbol);
  const [done, setDone] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const creating = useSaving();
  const checking = useSaving();
  const changing = useSaving();

  // Check once for each daily session. The action reads the server's dataset, so a browser cannot
  // choose the price that triggers an alert, and quote polling does not cause repeated checks.
  const checkRun = useRef(checking.run);
  const checked = useRef<string | null>(null);
  const session = dataset?.dates.at(-1);
  useEffect(() => {
    checkRun.current = checking.run;
  }, [checking.run]);
  useEffect(() => {
    if (!session || checked.current === session) return;
    checked.current = session;
    void checkRun.current(
      () => checkAlerts(),
      ({ triggered }) => {
        if (triggered) router.refresh();
      },
    );
  }, [session, router]);

  const chooseSymbol = (next: string) => {
    setSymbol(next);
    setTarget("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setDone("");
    if (!symbol || !Number.isFinite(Number(target)) || Number(target) <= 0) return;
    creating.run(
      () => createAlert({ symbol, direction, targetPrice: Number(target) }),
      () => {
        setDone(`Alert created for ${symbol}.`);
        router.refresh();
      },
    );
  };
  const change = (id: string, enabled: boolean) =>
    changing.run(
      () => setAlertEnabled(id, enabled),
      () => router.refresh(),
    );
  const removing = deleteId ? initial.find((alert) => alert.id === deleteId) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h1 className="text-3xl">Alerts</h1>
          <p className="mt-2 max-w-2xl text-ink-2">
            Get an in-app alert when a delayed daily close reaches your target. These are not emails or real-time notifications.
          </p>
        </div>
        <DataStamp status={current.status} asOf={current.asOf} />
      </div>

      {done && (
        <div className="mt-5 max-w-2xl">
          <Notice tone="good">{done}</Notice>
        </div>
      )}
      {(creating.problem || checking.problem || changing.problem) && (
        <div className="mt-5 max-w-2xl">
          <Notice tone="problem">{creating.problem ?? checking.problem ?? changing.problem}</Notice>
        </div>
      )}

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
        <section aria-labelledby="new-alert" className="panel p-5">
          <h2 id="new-alert" className="text-xl">New price alert</h2>
          <p className="mt-1.5 text-sm text-ink-2">The target is checked against the latest available close.</p>
          <form onSubmit={submit} className="mt-5 grid gap-4">
            <div>
              <label htmlFor="alert-stock" className="mb-1.5 block text-sm font-medium">Stock</label>
              <select
                id="alert-stock"
                value={symbol}
                onChange={(event) => chooseSymbol(event.target.value)}
                className="h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base"
              >
                {currentStocks.map((stock) => (
                  <option key={stock.symbol} value={stock.symbol}>{stock.symbol} — {stock.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="alert-direction" className="mb-1.5 block text-sm font-medium">Alert direction</label>
              <select
                id="alert-direction"
                value={direction}
                onChange={(event) => setDirection(event.target.value as "above" | "below")}
                className="h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base"
              >
                <option value="above">Rises to or above target</option>
                <option value="below">Falls to or below target</option>
              </select>
            </div>
            <Field
              label="Target price"
              name="targetPrice"
              hint="In Indian rupees"
              type="number"
              min={0.01}
              max={1_000_000}
              step={0.01}
              inputMode="decimal"
              placeholder={selectedStock ? `Latest: ${selectedStock.price.toFixed(2)}` : undefined}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              required
            />
            <Button type="submit" disabled={creating.pending || !symbol || !Number.isFinite(Number(target)) || Number(target) <= 0}>
              {creating.pending ? "Creating…" : "Create alert"}
            </Button>
          </form>
        </section>

        <section aria-labelledby="your-alerts" className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="your-alerts" className="text-xl">Your alerts</h2>
              <p className="mt-1.5 text-sm text-ink-2">Checked when this page opens and whenever you ask.</p>
            </div>
            <Button
              look="quiet"
              className="h-10 px-3 text-sm"
              disabled={checking.pending}
              onClick={() => {
                setDone("");
                checking.run(
                  () => checkAlerts(),
                  ({ triggered }) => {
                    setDone(triggered ? `${triggered} alert${triggered === 1 ? "" : "s"} triggered.` : "No new alerts triggered.");
                    router.refresh();
                  },
                );
              }}
            >
              <RefreshCw aria-hidden className={checking.pending ? "animate-spin" : undefined} />
              {checking.pending ? "Checking…" : "Check now"}
            </Button>
          </div>
          <p role="status" className="sr-only">{checking.pending ? "Checking your alerts" : ""}</p>

          {initial.length ? (
            <ul className="mt-5 grid gap-3">
              {initial.map((alert) => {
                const status = alertStatus(alert);
                const stock = currentStocks.find((entry) => entry.symbol === alert.symbol);
                return (
                  <li key={alert.id} className="rounded-panel border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                      <div>
                        <Link href={stockPath(alert.symbol)} className="ticker text-lg hover:text-accent">{alert.symbol}</Link>
                        <p className="mt-1 text-sm text-ink-2">
                          {alert.direction === "above" ? "Above" : "Below"} {formatPrice(alert.target_price)}
                          {stock ? ` · latest ${formatPrice(stock.price)}` : " · price unavailable"}
                        </p>
                      </div>
                      <span className="rounded-full border border-line-strong px-2.5 py-1 text-xs text-ink-2">{status}</span>
                    </div>
                    {alert.triggered_at && (
                      <p className="mt-3 text-sm text-ink-2">
                        Triggered at {formatPrice(alert.triggered_price ?? alert.target_price)} on {formatDate(alert.triggered_session ?? "")} · {formatTimestamp(alert.triggered_at)}
                      </p>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button look="quiet" className="h-9 px-3 text-sm" disabled={changing.pending} onClick={() => change(alert.id, !alert.enabled)}>
                        {alert.enabled ? "Turn off" : "Turn on"}
                      </Button>
                      <Button look="quiet" className="h-9 px-3 text-sm" disabled={changing.pending} onClick={() => setDeleteId(alert.id)}>
                        Delete
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-5 border-t border-line pt-5 text-ink-2">No alerts yet. Choose a stock and target to create one.</p>
          )}
        </section>
      </div>
      <p className="mt-6 text-sm text-ink-2">{current.sourceNote}</p>

      <Dialog open={deleteId !== null} onClose={() => setDeleteId(null)} title="Delete this alert?">
        <p className="text-ink-2">{removing ? `${removing.symbol} will no longer be checked.` : "This alert will be removed."}</p>
        {changing.problem && <div className="mt-4"><Notice tone="problem">{changing.problem}</Notice></div>}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button
            look="danger"
            disabled={changing.pending}
            onClick={() =>
              deleteId &&
              changing.run(
                () => deleteAlert(deleteId),
                () => {
                  setDeleteId(null);
                  router.refresh();
                },
              )
            }
          >
            {changing.pending ? "Deleting…" : "Delete alert"}
          </Button>
          <Button look="quiet" onClick={() => setDeleteId(null)}>Keep alert</Button>
        </div>
      </Dialog>
    </>
  );
}
