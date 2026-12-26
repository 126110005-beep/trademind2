import { createHash, timingSafeEqual } from "node:crypto";
import { istClock, istToIso } from "../market/calendar";
import type { MarketDataset } from "../market/types";
import { cashEffect } from "../paper/engine";
import type { OrderSide, PaperOrder, PaperState } from "../paper/types";
import { chargesFor, totalCosts } from "./costs";
import { strategySignals, type StrategySignals, type TestHistory } from "./backtest";
import type { Strategy } from "./schema";

// `Reason` is a backtest result reason, not a strategy-rule type. Keep the automation reason local.
export type AutomationExitReason = "rule" | "stop" | "target" | "trail" | "sessions" | "buy";

/** Compare scheduler credentials without leaking which part of the secret differed. */
export function schedulerSecretMatches(supplied: string | null, expected: string | undefined): boolean {
  if (!supplied || !expected) return false;
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface AutomationOrder {
  requestId: string;
  requestedAt: string;
  signalSession: string;
  fillSession: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  fees: number;
  reason: AutomationExitReason;
}

export interface AutomationSkip {
  signalSession: string;
  fillSession: string;
  symbol?: string;
  side?: OrderSide;
  requestId?: string;
  reason: string;
}

export type AutomationStep =
  | { type: "order"; order: AutomationOrder }
  | { type: "skip"; skip: AutomationSkip };

export interface AutomationPlan {
  /** First fill session considered in this activation/catch-up. */
  startFill: string | null;
  /** Last fill session whose close-based signal and opening fill were handled. */
  through: string | null;
  steps: AutomationStep[];
}

export interface AutomationPlanInput {
  history: TestHistory;
  strategy: Strategy;
  state: PaperState;
  userId: string;
  strategyId: string;
  /** Last fill session handled by an earlier run. */
  cursor?: string | null;
  /** The start of the current continuous enabled interval, as an ISO timestamp. */
  enabledFrom: string;
  /** Defaults to the last session in history. */
  through?: string;
}

interface PositionState {
  symbol: string;
  quantity: number;
  bought: string;
  boughtDay: number;
  /** Average price of this strategy's automated lots; manual lots are tracked separately. */
  boughtPrice: number;
  peak: number;
}

interface DesiredOrder {
  symbol: string;
  side: OrderSide;
  reason: AutomationExitReason;
  traded: number;
}

function skipFor(
  wanted: DesiredOrder,
  signalSession: string,
  fillSession: string,
  reason: string,
  userId: string,
  strategyId: string,
): AutomationSkip {
  return {
    signalSession,
    fillSession,
    symbol: wanted.symbol,
    side: wanted.side,
    requestId: automationRequestId(userId, strategyId, signalSession, fillSession, wanted.symbol, wanted.side),
    reason,
  };
}

const money = (value: number) => Math.round(value * 100) / 100;
const dayMs = 86_400_000;

/** A stable UUID for one strategy signal and one opening fill. Quantity/price are deliberately excluded. */
export function automationRequestId(
  userId: string,
  strategyId: string,
  signalSession: string,
  fillSession: string,
  symbol: string,
  side: OrderSide,
): string {
  const hash = createHash("sha256")
    .update([userId, strategyId, signalSession, fillSession, symbol, side].join("\u0000"))
    .digest("hex")
    .slice(0, 32)
    .split("");
  hash[12] = "5";
  hash[16] = ((Number.parseInt(hash[16], 16) & 0x3) | 0x8).toString(16);
  const value = hash.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function dateNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function orderTime(order: PaperOrder): string {
  return order.requested_at ?? order.created_at;
}

function compareOrders(a: PaperOrder, b: PaperOrder): number {
  return (
    a.session.localeCompare(b.session) ||
    orderTime(a).localeCompare(orderTime(b)) ||
    (a.request_id ?? a.id).localeCompare(b.request_id ?? b.id) ||
    a.id.localeCompare(b.id)
  );
}

function grossOf(order: Pick<PaperOrder, "quantity" | "price">): number {
  return money(order.quantity * order.price);
}

function applyOrder(
  order: PaperOrder,
  positions: Map<string, PositionState>,
  holdings: Map<string, number>,
  dates: string[],
  lastSide: Map<string, OrderSide>,
  automated = true,
): void {
  // The strategy's position is deliberately separate from manual lots. The holdings map still
  // includes every batch-1 order so cash and the database's oversell checks see the whole ledger.
  if (automated) {
    const current = positions.get(order.symbol);
    if (order.side === "buy") {
      const next: PositionState = current && current.quantity > 0
        ? current
        : {
            symbol: order.symbol,
            quantity: 0,
            bought: order.session,
            boughtDay: dates.indexOf(order.session),
            boughtPrice: order.price,
            peak: order.price,
          };
      const oldQuantity = next.quantity;
      const oldCost = oldQuantity * next.boughtPrice;
      next.quantity += order.quantity;
      next.boughtPrice = (oldCost + grossOf(order)) / next.quantity;
      next.peak = Math.max(next.peak, order.price);
      positions.set(order.symbol, next);
    } else if (current && current.quantity > 0) {
      current.quantity -= order.quantity;
      if (current.quantity <= 0) positions.delete(order.symbol);
    }
    lastSide.set(order.symbol, order.side);
  }
  const quantity = (holdings.get(order.symbol) ?? 0) + (order.side === "buy" ? order.quantity : -order.quantity);
  if (quantity === 0) holdings.delete(order.symbol);
  else holdings.set(order.symbol, quantity);
}

function cashAfter(orders: PaperOrder[], initialCash: number): number {
  return money(initialCash + orders.reduce((sum, order) => sum + cashEffect(order), 0));
}

function activationAllows(enabledFrom: number, signalSession: string, fillSession: string): boolean {
  const signalClose = Date.parse(istToIso(signalSession, "15:30:00"));
  const fillOpen = Date.parse(istToIso(fillSession, "09:15:00"));
  return enabledFrom <= signalClose && enabledFrom <= fillOpen;
}

function feesFor(side: OrderSide, quantity: number, price: number, strategy: Strategy): number {
  const gross = money(quantity * price);
  return money(totalCosts(chargesFor(side, gross, strategy.brokerage)));
}

function buyQuantity(budget: number, quoted: number, strategy: Strategy): { quantity: number; price: number; fees: number } | null {
  const price = money(quoted * (1 + strategy.slip / 100));
  if (!Number.isFinite(price) || price <= 0 || budget <= 0) return null;
  let quantity = Math.floor(budget / price);
  let fees = quantity > 0 ? feesFor("buy", quantity, price, strategy) : 0;
  while (quantity > 0 && money(quantity * price) + fees > budget) {
    quantity -= 1;
    fees = quantity > 0 ? feesFor("buy", quantity, price, strategy) : 0;
  }
  return quantity > 0 ? { quantity, price, fees } : null;
}

function sellPrice(quoted: number, strategy: Strategy): number {
  return money(quoted * (1 - strategy.slip / 100));
}

function exitReason(
  stock: StrategySignals,
  bar: number,
  day: number,
  position: PositionState,
  strategy: Strategy,
): AutomationExitReason | null {
  if (stock.sell[bar] === 1) return "rule";
  const stopAt = strategy.stopLoss === null ? 0 : position.boughtPrice * (1 - strategy.stopLoss / 100);
  const trailAt = strategy.trail === null ? 0 : position.peak * (1 - strategy.trail / 100);
  const targetAt = strategy.target === null ? Number.POSITIVE_INFINITY : position.boughtPrice * (1 + strategy.target / 100);
  const close = stock.close[bar];
  if (strategy.stopLoss !== null && close <= stopAt) return "stop";
  if (strategy.trail !== null && close <= trailAt) return "trail";
  if (strategy.target !== null && close >= targetAt) return "target";
  if (strategy.sessions !== null && position.boughtDay >= 0 && day - position.boughtDay + 1 >= strategy.sessions) return "sessions";
  return null;
}

/**
 * Build a deterministic, date-ordered plan without writing anything.
 *
 * At fill session f, the signal is the close of f-1. Existing orders are replayed in ledger order so
 * a crash after a fill but before its cursor update cannot duplicate it. A signal is eligible only
 * when the same enabled interval covers both its close and the next opening. There are no same-close
 * fills and no intraday stop/target assumptions: exits are also close-based and fill at the next open.
 */
export function planAutomation(input: AutomationPlanInput): AutomationPlan {
  const { history, strategy, state, userId, strategyId, enabledFrom } = input;
  const signalStocks = strategySignals(history, strategy);
  const dates = [...new Set(history.dates)].sort();
  const requestedThrough = input.through ?? dates.at(-1) ?? null;
  const throughIndex = requestedThrough ? dates.findLastIndex((date) => date <= requestedThrough) : -1;
  const empty: AutomationPlan = { startFill: null, through: input.cursor ?? null, steps: [] };
  if (throughIndex < 0 || !Number.isFinite(Date.parse(enabledFrom))) return empty;

  const enabledDate = istClock(new Date(enabledFrom)).date;
  const firstPeriodSession = dates.find((date) => date >= enabledDate);
  if (!firstPeriodSession) return empty;
  const cursor = input.cursor ?? null;
  let startFill = dates.find(
    (date, index) => index <= throughIndex && date >= firstPeriodSession && (cursor === null || date > cursor),
  ) ?? null;
  if (!startFill) return { ...empty, startFill: null, through: cursor };

  // The very first session has no previous close from which to make a signal.
  let startIndex = dates.indexOf(startFill);
  if (startIndex === 0) {
    startIndex = 1;
    startFill = dates[startIndex] ?? null;
  }
  if (!startFill || startIndex > throughIndex) return { ...empty, startFill: null, through: cursor };
  const signalIndex = startIndex - 1;
  const enabledFromMs = Date.parse(enabledFrom);
  const ledger = [...state.orders].sort(compareOrders);
  const priorAll = ledger.filter((order) => order.session < startFill);
  const positions = new Map<string, PositionState>();
  const holdings = new Map<string, number>();
  const lastSide = new Map<string, OrderSide>();
  for (const order of priorAll) {
    applyOrder(order, positions, holdings, dates, lastSide, order.automation_strategy_id === strategyId);
  }
  let cash = cashAfter(priorAll, state.portfolio.initial_cash);

  const stocks = new Map(signalStocks.map((stock) => [stock.symbol, stock]));
  // Reconstruct the peak only from closes already known at the first new signal.
  for (const position of positions.values()) {
    const stock = stocks.get(position.symbol);
    const first = Math.max(0, dates.indexOf(position.bought));
    for (let day = first; day <= signalIndex; day += 1) {
      const bar = stock?.at[day] ?? -1;
      if (bar >= 0) position.peak = Math.max(position.peak, stock!.close[bar]);
    }
  }
  const resting = new Set<string>();
  // If a previous automated exit is still resting, do not immediately rebuy while its buy rule stays true.
  for (const [symbol, side] of lastSide) {
    const stock = stocks.get(symbol);
    const bar = stock?.at[signalIndex] ?? -1;
    if (side === "sell" && !positions.has(symbol) && bar >= 0 && stock!.buy[bar] === 1) resting.add(symbol);
  }

  const existingBySession = new Map<string, PaperOrder[]>();
  for (const order of ledger) {
    if (order.session < startFill || order.session > dates[throughIndex]) continue;
    const rows = existingBySession.get(order.session) ?? [];
    rows.push(order);
    existingBySession.set(order.session, rows);
  }

  const steps: AutomationStep[] = [];
  let lastHandled = cursor;
  const part = strategy.capital / strategy.positions;

  for (let fillIndex = startIndex; fillIndex <= throughIndex; fillIndex += 1) {
    const fillSession = dates[fillIndex];
    const closeIndex = fillIndex - 1;
    const signalSession = dates[closeIndex];
    const requestedAt = `${fillSession}T09:15:00+05:30`;
    const desired: DesiredOrder[] = [];

    // Evaluate only the previous close. The current fill session's open/high/low are not used to
    // decide whether a signal existed, which makes the no-lookahead boundary explicit.
    for (const stock of signalStocks) {
      const bar = stock.at[closeIndex];
      if (bar < 0) continue;
      const position = positions.get(stock.symbol);
      if (position) {
        position.peak = Math.max(position.peak, stock.close[bar]);
        const reason = exitReason(stock, bar, closeIndex, position, strategy);
        if (reason) desired.push({ symbol: stock.symbol, side: "sell", reason, traded: 0 });
        continue;
      }
      if (stock.buy[bar] !== 1) {
        resting.delete(stock.symbol);
        continue;
      }
      if (!resting.has(stock.symbol)) {
        desired.push({
          symbol: stock.symbol,
          side: "buy",
          reason: "buy",
          traded: stock.close[bar] * stock.volume[bar],
        });
      }
    }
    desired.sort((a, b) =>
      a.side !== b.side ? (a.side === "sell" ? -1 : 1) : a.side === "buy" ? b.traded - a.traded || a.symbol.localeCompare(b.symbol) : a.symbol.localeCompare(b.symbol),
    );

    // These are real fills from an earlier attempt. Replay the whole ledger, including manual
    // batch-1 orders, before creating any missing order. Only this strategy's orders affect its
    // signal state; every order affects cash and aggregate holdings.
    const existing = existingBySession.get(fillSession) ?? [];
    const existingAutomated = existing.filter((order) => order.automation_strategy_id === strategyId);
    for (const order of existing) {
      const automated = order.automation_strategy_id === strategyId;
      applyOrder(order, positions, holdings, dates, lastSide, automated);
      cash = money(cash + cashEffect(order));
      if (automated && order.side === "sell") resting.add(order.symbol);
      else if (automated) resting.delete(order.symbol);
    }

    for (const wanted of desired) {
      const stock = stocks.get(wanted.symbol);
      const alreadyFilled = existingAutomated.some(
        (order) =>
          order.automation_signal_session === signalSession &&
          order.symbol === wanted.symbol &&
          order.side === wanted.side,
      );
      if (alreadyFilled) continue;
      // Sessions at or before the cursor were already handled, including a logged skip.
      if (cursor && fillSession <= cursor) continue;
      if (!activationAllows(enabledFromMs, signalSession, fillSession)) {
        steps.push({
          type: "skip",
          skip: skipFor(wanted, signalSession, fillSession, "Strategy was not continuously enabled for this signal and opening fill.", userId, strategyId),
        });
        continue;
      }
      const fillBar = stock?.at[fillIndex] ?? -1;
      if (!stock || fillBar < 0 || !Number.isFinite(stock.open[fillBar]) || stock.open[fillBar] <= 0 || !Number.isFinite(stock.volume[fillBar]) || stock.volume[fillBar] <= 0) {
        steps.push({
          type: "skip",
          skip: skipFor(wanted, signalSession, fillSession, `No traded opening price for ${wanted.symbol} on ${fillSession}.`, userId, strategyId),
        });
        continue;
      }

      if (wanted.side === "sell") {
        const position = positions.get(wanted.symbol);
        if (!position || position.quantity < 1) continue;
        // A manual sell may have reduced the aggregate holding. Do not guess which lots it sold.
        if ((holdings.get(wanted.symbol) ?? 0) < position.quantity) {
          steps.push({
            type: "skip",
            skip: skipFor(wanted, signalSession, fillSession, "Manual paper orders changed the holding; automation will not guess which shares to sell.", userId, strategyId),
          });
          continue;
        }
        const price = sellPrice(stock.open[fillBar], strategy);
        if (price <= 0) {
          steps.push({ type: "skip", skip: skipFor(wanted, signalSession, fillSession, "The opening sell price is not valid.", userId, strategyId) });
          continue;
        }
        const quantity = position.quantity;
        const fees = feesFor("sell", quantity, price, strategy);
        const order: AutomationOrder = {
          requestId: automationRequestId(userId, strategyId, signalSession, fillSession, wanted.symbol, "sell"),
          requestedAt,
          signalSession,
          fillSession,
          symbol: wanted.symbol,
          side: "sell",
          quantity,
          price,
          fees,
          reason: wanted.reason,
        };
        steps.push({ type: "order", order });
        applyOrder(
          {
            id: order.requestId,
            sequence: 0,
            user_id: userId,
            symbol: order.symbol,
            side: order.side,
            quantity: order.quantity,
            price: order.price,
            fees: order.fees,
            gross: money(order.quantity * order.price),
            session: order.fillSession,
            created_at: requestedAt,
            request_id: order.requestId,
            requested_at: requestedAt,
            order_type: "market",
            limit_order_id: null,
            automation_strategy_id: strategyId,
            automation_signal_session: signalSession,
          },
          positions,
          holdings,
          dates,
          lastSide,
          true,
        );
        cash = money(cash + order.quantity * order.price - order.fees);
        resting.add(wanted.symbol);
        continue;
      }

      if (positions.has(wanted.symbol) || resting.has(wanted.symbol)) continue;
      const bought = buyQuantity(Math.min(cash, part), stock.open[fillBar], strategy);
      if (!bought) {
        steps.push({
          type: "skip",
          skip: skipFor(wanted, signalSession, fillSession, "Not enough simulated cash for a whole share at the opening price.", userId, strategyId),
        });
        continue;
      }
      const order: AutomationOrder = {
        requestId: automationRequestId(userId, strategyId, signalSession, fillSession, wanted.symbol, "buy"),
        requestedAt,
        signalSession,
        fillSession,
        symbol: wanted.symbol,
        side: "buy",
        quantity: bought.quantity,
        price: bought.price,
        fees: bought.fees,
        reason: "buy",
      };
      steps.push({ type: "order", order });
      applyOrder(
        {
          id: order.requestId,
          sequence: 0,
          user_id: userId,
          symbol: order.symbol,
          side: order.side,
          quantity: order.quantity,
          price: order.price,
          fees: order.fees,
          gross: money(order.quantity * order.price),
          session: order.fillSession,
          created_at: requestedAt,
          request_id: order.requestId,
          requested_at: requestedAt,
          order_type: "market",
          limit_order_id: null,
          automation_strategy_id: strategyId,
          automation_signal_session: signalSession,
        },
        positions,
        holdings,
        dates,
        lastSide,
        true,
      );
      cash = money(cash - order.quantity * order.price - order.fees);
      resting.delete(wanted.symbol);
    }
    lastHandled = fillSession;
  }

  return { startFill, through: lastHandled, steps };
}

/**
 * Refuse sample, intraday, future, or old market data before any strategy can be planned.
 * Holidays deliberately produce a skip rather than a trade on an old close.
 */
export function automationMarketSkip(market: MarketDataset, now: Date): string | null {
  if (market.status === "SAMPLE") return "Sample market data is never used for automated trades.";
  if (market.status !== "DELAYED") return "Automated trades require delayed, exchange closing prices.";
  if (!Number.isFinite(now.getTime())) return "The scheduler time is invalid.";
  const clock = istClock(now);
  if (clock.weekday === 0 || clock.weekday === 6) return "The market is closed; automation runs after a closing-price update.";
  if (clock.minute < 19 * 60) return "The scheduler runs after the closing-price update.";
  const latest = market.dates.at(-1);
  if (!latest) return "No market sessions are available.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(latest) || !Number.isFinite(dateNumber(latest))) return "The latest market session is invalid.";
  const latestDay = new Date(`${latest}T00:00:00Z`).getUTCDay();
  if (latestDay === 0 || latestDay === 6) return "The latest market session is not a trading weekday.";
  const age = Math.round((dateNumber(clock.date) - dateNumber(latest)) / dayMs);
  if (age !== 0) return `Market history is stale (latest session ${latest}).`;
  const asOf = Date.parse(market.asOf);
  const fetchedAt = Date.parse(market.fetchedAt);
  const close = Date.parse(istToIso(latest, "15:30:00"));
  const ready = Date.parse(istToIso(latest, "19:00:00"));
  if (!Number.isFinite(asOf) || !Number.isFinite(fetchedAt)) return "Market timestamps are missing.";
  if (asOf < close || asOf > now.getTime() + 5 * 60_000) return "The latest prices are not a valid closing snapshot.";
  if (now.getTime() < ready) return "The closing prices are not ready yet.";
  if (fetchedAt < asOf || fetchedAt > now.getTime() + 5 * 60_000 || now.getTime() - fetchedAt > 24 * 60 * 60_000) {
    return "The closing prices have not been refreshed recently.";
  }
  return null;
}
