"use client";

import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Notice, Field } from "@/components/account/form-parts";
import { Button } from "@/components/ui/button";
import { DataStamp } from "@/components/ui/data-stamp";
import { Dialog } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import {
  cashEffect,
  buildClosedPositions,
  buildPositions,
  paperTotals,
} from "@/lib/paper/engine";
import {
  cancelPaperLimitOrder,
  checkPaperLimitOrders,
  placePaperOrder,
  resetPaperPortfolio,
  updatePaperRiskSettings,
} from "@/lib/paper/actions";
import type { OrderSide, PaperOrderType, PaperSnapshot, PaperState } from "@/lib/paper/types";
import { formatDate, formatPrice, formatRupees } from "@/lib/format";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import { stockPath } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { chargesFor, totalCosts } from "@/lib/strategy/costs";
import { useSaving } from "../use-saving";

const money = (value: number) => Math.round(value * 100) / 100;
const pnlClass = (value: number) => (value > 0 ? "text-up" : value < 0 ? "text-down" : "text-ink-2");

export function PaperDashboard({
  initial,
  stocks,
  stamp,
  initialSymbol,
  history,
}: {
  initial: PaperState;
  stocks: StockSummary[];
  stamp: Stamp;
  initialSymbol?: string;
  history: PaperSnapshot[];
}) {
  const router = useRouter();
  const { dataset } = useMarketData();
  const currentStocks = useMemo(() => (dataset ? summarise(dataset) : stocks), [dataset, stocks]);
  const current = dataset ? stampOf(dataset) : stamp;
  const prices = useMemo(() => Object.fromEntries(currentStocks.map((stock) => [stock.symbol, stock.price])), [currentStocks]);
  const positions = useMemo(() => buildPositions(initial.orders, prices), [initial.orders, prices]);
  const closedPositions = useMemo(() => buildClosedPositions(initial.orders), [initial.orders]);
  const totals = paperTotals(initial, positions);
  const first = initialSymbol && currentStocks.some((stock) => stock.symbol === initialSymbol) ? initialSymbol : currentStocks[0]?.symbol;
  const [symbol, setSymbol] = useState(first ?? "");
  const [side, setSide] = useState<OrderSide>("buy");
  const [orderType, setOrderType] = useState<PaperOrderType>("market");
  const [quantity, setQuantity] = useState("1");
  const [limitPrice, setLimitPrice] = useState("");
  const [maxPosition, setMaxPosition] = useState(String(initial.portfolio.max_position_value ?? 25_000));
  const [dailyLoss, setDailyLoss] = useState(String(initial.portfolio.daily_loss_limit ?? 5_000));
  const [done, setDone] = useState("");
  const [validationProblem, setValidationProblem] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const requestId = useRef<string | null>(null);
  const requestKey = useRef("");
  const order = useSaving();
  const reset = useSaving();
  const check = useSaving();
  const risk = useSaving();
  const cancel = useSaving();

  const selected = currentStocks.find((stock) => stock.symbol === symbol);
  const shares = Number(quantity);
  const validShares = Number.isInteger(shares) && shares >= 1 && shares <= 1_000_000;
  const parsedLimit = Number(limitPrice);
  const validLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 && parsedLimit <= 1_000_000;
  const isLimit = orderType === "limit";
  const estimatePrice = isLimit && validLimit ? parsedLimit : selected?.price ?? 0;
  const gross = selected && validShares ? money(estimatePrice * shares) : 0;
  const fees = gross ? money(totalCosts(chargesFor(side, gross, { percent: 0, most: null }))) : 0;
  const held = positions.find((position) => position.symbol === symbol);
  const cashAfter = side === "buy" ? totals.cash - gross - fees : totals.cash + gross - fees;
  const limitOrders = useMemo(
    () => [...(initial.limitOrders ?? [])].sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (b.status === "pending" && a.status !== "pending") return 1;
      return b.created_at.localeCompare(a.created_at);
    }),
    [initial.limitOrders],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setDone("");
    setValidationProblem("");
    if (!selected || !validShares) return;
    if (isLimit && !validLimit) {
      setValidationProblem("Enter a valid limit price.");
      return;
    }
    if (!isLimit && side === "sell" && shares > (held?.quantity ?? 0)) {
      setValidationProblem("You do not hold that many simulated shares to sell.");
      return;
    }
    if (!isLimit && side === "buy" && gross + fees > totals.cash) {
      setValidationProblem("Not enough simulated cash for this buy.");
      return;
    }
    if (!isLimit && side === "buy" && ((held?.quantity ?? 0) + shares) * selected.price > (initial.portfolio.max_position_value ?? 25_000)) {
      setValidationProblem(`Maximum position size exceeded for ${selected.symbol}.`);
      return;
    }
    const nextRequestKey = JSON.stringify({ symbol, side, quantity: shares, orderType, limitPrice: isLimit ? parsedLimit : null });
    if (requestKey.current !== nextRequestKey) {
      requestKey.current = nextRequestKey;
      requestId.current = null;
    }
    const id = requestId.current ?? crypto.randomUUID();
    requestId.current = id;
    order.run(
      () => placePaperOrder({
        symbol,
        side,
        quantity: shares,
        orderType,
        limitPrice: isLimit ? parsedLimit : undefined,
        requestId: id,
      }),
      () => {
        setDone(isLimit ? `Simulated limit ${side} created for ${symbol}. It will fill on a later eligible delayed close.` : `Simulated ${side} recorded for ${symbol}. No real order was sent.`);
        requestKey.current = "";
        requestId.current = null;
        router.refresh();
      },
    );
  };

  const saveRisk = () => {
    setDone("");
    risk.run(
      () => updatePaperRiskSettings({
        maxPositionValue: Number(maxPosition),
        dailyLossLimit: Number(dailyLoss),
        expectedRevision: initial.portfolio.revision,
      }),
      () => {
        setDone("Paper risk limits saved.");
        router.refresh();
      },
    );
  };

  const checkLimits = () => {
    setDone("");
    check.run(
      () => checkPaperLimitOrders(),
      (result) => {
        setDone(`Limit check complete: ${result.filled} filled, ${result.rejected} rejected, ${result.advanced} sessions advanced.`);
        router.refresh();
      },
    );
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h1 className="text-3xl">Paper trading</h1>
          <p className="mt-2 max-w-2xl text-ink-2">
            Practise with a simulated cash balance and delayed closing prices. No brokerage account is connected and no real order is placed.
          </p>
        </div>
        <DataStamp status={current.status} asOf={current.asOf} />
      </div>

      {done && <div className="mt-5 max-w-2xl"><Notice tone="good">{done}</Notice></div>}
      {(validationProblem || order.problem || check.problem || risk.problem || cancel.problem) && (
        <div className="mt-5 max-w-2xl">
          <Notice tone="problem">{validationProblem || order.problem || check.problem || risk.problem || cancel.problem}</Notice>
        </div>
      )}

      <dl className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line bg-line lg:grid-cols-4">
        <Summary label="Simulated cash" value={formatRupees(totals.cash)} />
        <Summary label="Portfolio value" value={formatRupees(totals.value)} />
        <Summary label="Invested" value={formatRupees(totals.invested)} />
        <Summary label="Total P&L" value={formatRupees(totals.pnl)} className={pnlClass(totals.pnl)} note={`${totals.pnlPercent >= 0 ? "+" : ""}${totals.pnlPercent.toFixed(2)}%`} />
      </dl>

      <div className="mt-9 grid items-start gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
        <section aria-labelledby="new-order" className="panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="new-order" className="text-xl">New simulated order</h2>
            <Button look="quiet" className="h-9 px-2 text-sm" onClick={checkLimits} disabled={check.pending}>
              {check.pending ? "Checking…" : "Check limits"}
            </Button>
          </div>
          <p className="mt-1.5 text-sm text-ink-2">
            {isLimit ? "A limit fills at the first later delayed close which satisfies its price." : "The latest delayed close is used for the estimate and fill."}
          </p>
          <form onSubmit={submit} className="mt-5 grid gap-4">
            <div>
              <label htmlFor="paper-stock" className="mb-1.5 block text-sm font-medium">Stock</label>
              <select
                id="paper-stock"
                value={symbol}
                onChange={(event) => setSymbol(event.target.value)}
                className="h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base"
              >
                {currentStocks.map((stock) => <option key={stock.symbol} value={stock.symbol}>{stock.symbol} — {stock.name}</option>)}
              </select>
            </div>
            <Segmented
              legend="Simulated order type"
              options={[{ id: "market", label: "Market", name: "Market order" }, { id: "limit", label: "Limit", name: "Limit order" }]}
              value={orderType}
              onChange={(value) => setOrderType(value as PaperOrderType)}
            />
            <Segmented
              legend="Simulated order side"
              options={[{ id: "buy", label: "Buy", name: "Simulated buy" }, { id: "sell", label: "Sell", name: "Simulated sell" }]}
              value={side}
              onChange={setSide}
            />
            {isLimit && (
              <Field label="Limit price" name="limitPrice" hint="Fill only on a later eligible delayed close" type="number" min={0.01} max={1000000} step={0.01} inputMode="decimal" value={limitPrice} onChange={(event) => setLimitPrice(event.target.value)} required />
            )}
            <Field label="Shares" name="quantity" hint="Whole shares only" type="number" min={1} max={1000000} step={1} inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 border-y border-line py-3 text-sm">
              <dt className="text-ink-2">Latest close</dt>
              <dd className="num">{selected ? formatPrice(selected.price) : "Unavailable"}</dd>
              <dt className="text-ink-2">{isLimit ? "Limit price" : "Order value"}</dt>
              <dd className="num">{isLimit ? (validLimit ? formatPrice(parsedLimit) : "—") : formatPrice(gross)}</dd>
              <dt className="text-ink-2">Estimated charges</dt>
              <dd className="num">{formatPrice(fees)}</dd>
              <dt className="text-ink-2">Cash after</dt>
              <dd className="num">{formatPrice(cashAfter)}</dd>
            </dl>
            {side === "sell" && held && <p className="text-sm text-ink-2">Simulated holding: {held.quantity} shares.</p>}
            <Button type="submit" disabled={order.pending || !selected || !validShares || (isLimit && !validLimit)}>
              {order.pending ? "Recording…" : `Place simulated ${isLimit ? "limit " : ""}${side}`}
            </Button>
            <p className="text-xs text-ink-2">Estimated transaction charges are included. This is practice, not investment advice.</p>
          </form>
        </section>

        <section aria-labelledby="positions" className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="positions" className="text-xl">Open positions</h2>
              <p className="mt-1.5 text-sm text-ink-2">Calculated from your simulated order ledger.</p>
            </div>
            <Button look="quiet" onClick={() => setResetOpen(true)} className="h-10 px-3 text-sm"><RotateCcw aria-hidden /> Reset portfolio</Button>
          </div>
          {positions.length ? (
            <div className="mt-4 overflow-x-auto border-y border-line">
              <table className="num w-full min-w-[42rem] text-sm">
                <caption className="sr-only">Open simulated positions and their latest estimated value</caption>
                <thead><tr className="border-b border-line text-left text-ink-2"><th scope="col" className="py-3 pr-4 font-normal">Stock</th><th scope="col" className="px-3 py-3 text-right font-normal">Shares</th><th scope="col" className="px-3 py-3 text-right font-normal">Avg cost</th><th scope="col" className="px-3 py-3 text-right font-normal">Latest</th><th scope="col" className="px-3 py-3 text-right font-normal">Value</th><th scope="col" className="px-3 py-3 text-right font-normal">Unrealized</th><th scope="col" className="py-3 pl-3 text-right font-normal">Realized</th></tr></thead>
                <tbody>{positions.map((position) => <tr key={position.symbol} className="border-b border-line last:border-0"><th scope="row" className="py-3 pr-4 text-left font-normal"><Link href={stockPath(position.symbol)} className="ticker hover:text-accent">{position.symbol}</Link></th><td className="px-3 py-3 text-right">{position.quantity}</td><td className="px-3 py-3 text-right">{formatPrice(position.averageCost)}</td><td className="px-3 py-3 text-right">{position.price === null ? "—" : formatPrice(position.price)}</td><td className="px-3 py-3 text-right">{position.marketValue === null ? "—" : formatRupees(position.marketValue)}</td><td className={pnlClass(position.unrealized ?? 0)}>{position.unrealized === null ? "—" : formatRupees(position.unrealized)}</td><td className={pnlClass(position.realized)}>{formatRupees(position.realized)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p className="mt-5 border-t border-line pt-5 text-ink-2">No open positions yet. Place a simulated buy to begin practising.</p>}
          <p className="mt-4 text-sm text-ink-2">P&L includes estimated charges. Values move with the latest delayed prices.</p>
        </section>
      </div>

      <section aria-labelledby="risk-limits" className="panel mt-10 p-5">
        <h2 id="risk-limits" className="text-xl">Risk limits</h2>
        <p className="mt-1 text-sm text-ink-2">Maximum position value is per stock. A daily-loss breach blocks new buys; sells remain available.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:max-w-2xl">
          <Field label="Maximum position size (₹)" name="maxPosition" type="number" min={1} step={0.01} value={maxPosition} onChange={(event) => setMaxPosition(event.target.value)} required />
          <Field label="Daily loss limit (₹)" name="dailyLoss" type="number" min={1} step={0.01} value={dailyLoss} onChange={(event) => setDailyLoss(event.target.value)} required />
        </div>
        <Button className="mt-4" look="quiet" onClick={saveRisk} disabled={risk.pending}>{risk.pending ? "Saving…" : "Save risk limits"}</Button>
      </section>

      <section aria-labelledby="closed-positions" className="mt-10">
        <h2 id="closed-positions" className="text-xl">Closed positions</h2>
        {closedPositions.length ? (
          <div className="mt-4 overflow-x-auto border-y border-line">
            <table className="num w-full min-w-[44rem] text-sm">
              <caption className="sr-only">Completed simulated position episodes</caption>
              <thead><tr className="border-b border-line text-left text-ink-2"><th scope="col" className="py-3 pr-4 font-normal">Stock</th><th scope="col" className="px-3 py-3 font-normal">Opened</th><th scope="col" className="px-3 py-3 font-normal">Closed</th><th scope="col" className="px-3 py-3 text-right font-normal">Shares</th><th scope="col" className="px-3 py-3 text-right font-normal">Avg cost</th><th scope="col" className="px-3 py-3 text-right font-normal">Proceeds</th><th scope="col" className="py-3 pl-3 text-right font-normal">Realized P&L</th></tr></thead>
              <tbody>{[...closedPositions].reverse().map((position) => <tr key={`${position.symbol}-${position.closedSession}-${position.orderIds[0]}`} className="border-b border-line last:border-0"><th scope="row" className="py-3 pr-4 text-left font-normal"><Link href={stockPath(position.symbol)} className="ticker hover:text-accent">{position.symbol}</Link></th><td className="px-3 py-3">{formatDate(position.openedSession)}</td><td className="px-3 py-3">{formatDate(position.closedSession)}</td><td className="px-3 py-3 text-right">{position.quantity}</td><td className="px-3 py-3 text-right">{formatPrice(position.averageCost)}</td><td className="px-3 py-3 text-right">{formatRupees(position.proceeds)}</td><td className={pnlClass(position.realized)}>{formatRupees(position.realized)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="mt-4 border-t border-line pt-5 text-ink-2">No closed positions yet. A full simulated sale will appear here.</p>}
      </section>

      <section aria-labelledby="limit-orders" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="limit-orders" className="text-xl">Limit orders</h2><p className="mt-1 text-sm text-ink-2">Pending requests are checked on demand; rejected requests show the reason.</p></div></div>
        {limitOrders.length ? (
          <div className="mt-4 overflow-x-auto border-y border-line">
            <table className="w-full min-w-[54rem] text-sm">
              <caption className="sr-only">Simulated limit order requests and their outcomes</caption>
              <thead><tr className="border-b border-line text-left text-ink-2"><th scope="col" className="py-3 pr-4 font-normal">Stock</th><th scope="col" className="px-3 py-3 font-normal">Side / shares</th><th scope="col" className="px-3 py-3 text-right font-normal">Limit</th><th scope="col" className="px-3 py-3 font-normal">Status</th><th scope="col" className="px-3 py-3 font-normal">Session</th><th scope="col" className="px-3 py-3 font-normal">Reason / fill</th><th scope="col" className="py-3 pl-3 font-normal">Action</th></tr></thead>
              <tbody>{limitOrders.map((orderRow) => <tr key={orderRow.id} className="border-b border-line last:border-0"><th scope="row" className="py-3 pr-4 text-left font-normal"><Link href={stockPath(orderRow.symbol)} className="ticker hover:text-accent">{orderRow.symbol}</Link></th><td className="px-3 py-3">{orderRow.side} · {orderRow.quantity}</td><td className="px-3 py-3 text-right num">{formatPrice(orderRow.limit_price)}</td><td className="px-3 py-3">{orderRow.status}</td><td className="px-3 py-3">{formatDate(orderRow.fill_session ?? orderRow.rejected_session ?? orderRow.processed_through)}</td><td className="px-3 py-3 text-ink-2">{orderRow.rejection_reason ?? (orderRow.fill_session ? `Filled ${formatDate(orderRow.fill_session)}` : `Checked through ${formatDate(orderRow.processed_through)}`)}</td><td className="py-3 pl-3">{orderRow.status === "pending" ? <Button look="quiet" className="h-8 px-2 text-xs" disabled={cancel.pending} onClick={() => cancel.run(() => cancelPaperLimitOrder({ limitOrderId: orderRow.id, expectedRevision: initial.portfolio.revision }), () => { setDone(`Limit order for ${orderRow.symbol} cancelled.`); router.refresh(); })}>Cancel</Button> : null}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="mt-4 border-t border-line pt-5 text-ink-2">No limit orders yet.</p>}
      </section>

      <section aria-labelledby="order-history" className="mt-10">
        <h2 id="order-history" className="text-xl">Simulated order history</h2>
        {initial.orders.length ? (
          <div className="mt-4 overflow-x-auto border-y border-line">
            <table className="num w-full min-w-[40rem] text-sm">
              <caption className="sr-only">Your simulated fills, newest first</caption>
              <thead><tr className="border-b border-line text-left text-ink-2"><th scope="col" className="py-3 pr-4 font-normal">Session</th><th scope="col" className="px-3 py-3 font-normal">Stock</th><th scope="col" className="px-3 py-3 font-normal">Type</th><th scope="col" className="px-3 py-3 font-normal">Side</th><th scope="col" className="px-3 py-3 text-right font-normal">Shares</th><th scope="col" className="px-3 py-3 text-right font-normal">Price</th><th scope="col" className="px-3 py-3 text-right font-normal">Charges</th><th scope="col" className="py-3 pl-3 text-right font-normal">Cash effect</th></tr></thead>
              <tbody>{[...initial.orders].sort((a, b) => b.sequence - a.sequence).map((orderRow) => <tr key={orderRow.id} className="border-b border-line last:border-0"><td className="py-3 pr-4 text-ink-2">{formatDate(orderRow.session)}</td><th scope="row" className="px-3 py-3 text-left font-normal"><Link href={stockPath(orderRow.symbol)} className="ticker hover:text-accent">{orderRow.symbol}</Link></th><td className="px-3 py-3">{orderRow.order_type ?? "market"}</td><td className={orderRow.side === "buy" ? "px-3 py-3 text-up" : "px-3 py-3 text-down"}>{orderRow.side}</td><td className="px-3 py-3 text-right">{orderRow.quantity}</td><td className="px-3 py-3 text-right">{formatPrice(orderRow.price)}</td><td className="px-3 py-3 text-right">{formatPrice(orderRow.fees)}</td><td className="py-3 pl-3 text-right">{formatRupees(cashEffect(orderRow))}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="mt-4 border-t border-line pt-5 text-ink-2">Your simulated orders will appear here.</p>}
      </section>

      <section aria-labelledby="portfolio-history" className="mt-10">
        <h2 id="portfolio-history" className="text-xl">Portfolio history</h2>
        <p className="mt-1 text-sm text-ink-2">Rebuilt from the ledger and delayed closing prices; no snapshot is needed for the calculation.</p>
        {history.length ? (
          <div className="mt-4 max-h-96 overflow-auto border-y border-line">
            <table className="num w-full min-w-[42rem] text-sm">
              <caption className="sr-only">Simulated portfolio value and P&L by session</caption>
              <thead><tr className="border-b border-line text-left text-ink-2"><th scope="col" className="py-3 pr-4 font-normal">Session</th><th scope="col" className="px-3 py-3 text-right font-normal">Cash</th><th scope="col" className="px-3 py-3 text-right font-normal">Invested</th><th scope="col" className="px-3 py-3 text-right font-normal">Value</th><th scope="col" className="px-3 py-3 text-right font-normal">Daily P&L</th><th scope="col" className="py-3 pl-3 text-right font-normal">Realized / unrealized</th></tr></thead>
              <tbody>{[...history].reverse().map((point) => <tr key={point.session} className="border-b border-line last:border-0"><th scope="row" className="py-3 pr-4 text-left font-normal">{formatDate(point.session)}</th><td className="px-3 py-3 text-right">{formatRupees(point.cash)}</td><td className="px-3 py-3 text-right">{formatRupees(point.invested)}</td><td className="px-3 py-3 text-right">{formatRupees(point.value)}</td><td className={pnlClass(point.daily_pnl)}>{formatRupees(point.daily_pnl)}</td><td className="py-3 pl-3 text-right">{formatRupees(point.realized)} / {formatRupees(point.unrealized)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="mt-4 border-t border-line pt-5 text-ink-2">Portfolio history will appear when price sessions are available.</p>}
      </section>
      <p className="mt-6 text-sm text-ink-2">{current.sourceNote}</p>

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} title="Reset paper portfolio?">
        <p className="text-ink-2">This removes every simulated fill, limit request and history snapshot, and restores {formatRupees(initial.portfolio.initial_cash)} in cash. Your risk settings, alerts and saved strategies stay unchanged.</p>
        {reset.problem && <div className="mt-4"><Notice tone="problem">{reset.problem}</Notice></div>}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button look="danger" disabled={reset.pending} onClick={() => reset.run(() => resetPaperPortfolio(), () => { setResetOpen(false); setDone("Paper portfolio reset. No real order was sent."); router.refresh(); })}>{reset.pending ? "Resetting…" : "Reset portfolio"}</Button>
          <Button look="quiet" onClick={() => setResetOpen(false)}>Keep portfolio</Button>
        </div>
      </Dialog>
    </>
  );
}

function Summary({ label, value, className, note }: { label: string; value: string; className?: string; note?: string }) {
  return <div className="bg-surface p-4"><dt className="text-sm text-ink-2">{label}</dt><dd className={`num mt-1 text-xl font-medium ${className ?? ""}`}>{value}{note && <span className="ml-2 text-sm font-normal">{note}</span>}</dd></div>;
}
