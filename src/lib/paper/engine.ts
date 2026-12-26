import type { MarketDataset } from "../market/types";
import { chargesFor, totalCosts } from "../strategy/costs";
import {
  PAPER_DAILY_LOSS_LIMIT,
  PAPER_MAX_POSITION_VALUE,
  type ClosedPaperPosition,
  type PaperFillCandidate,
  type PaperFillValidation,
  type PaperLimitOrder,
  type PaperOrder,
  type PaperPortfolio,
  type PaperPosition,
  type PaperSnapshot,
  type PaperState,
  type PaperValuation,
  type OrderSide,
} from "./types";

const money = (value: number) => Math.round(value * 100) / 100;

export const paperRequestId = (order: Pick<PaperOrder, "id" | "request_id">) => order.request_id ?? order.id;
export const paperRequestedAt = (order: Pick<PaperOrder, "created_at" | "requested_at">) =>
  order.requested_at ?? order.created_at;

/** Event order is session first, then the original request time and stable request id. */
export function comparePaperOrders(a: PaperOrder, b: PaperOrder): number {
  return (
    a.session.localeCompare(b.session) ||
    paperRequestedAt(a).localeCompare(paperRequestedAt(b)) ||
    paperRequestId(a).localeCompare(paperRequestId(b)) ||
    a.id.localeCompare(b.id)
  );
}

export function comparePaperLimitOrders(a: PaperLimitOrder, b: PaperLimitOrder): number {
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

export function cashEffect(order: Pick<PaperOrder, "side" | "gross" | "fees">): number {
  return order.side === "buy" ? -(order.gross + order.fees) : order.gross - order.fees;
}

export function cashFromOrders(state: Pick<PaperState, "portfolio" | "orders">): number {
  return money(state.portfolio.initial_cash + state.orders.reduce((sum, order) => sum + cashEffect(order), 0));
}

interface PositionEpisode {
  symbol: string;
  quantity: number;
  costBasis: number;
  realized: number;
  lastPrice: number;
  totalCost: number;
  totalShares: number;
  proceeds: number;
  openedSession: string;
  orderIds: string[];
}

/** Replay long-only position episodes. A later buy after a full exit starts a new closed-position episode. */
function replayPositions(orders: PaperOrder[]): { open: PositionEpisode[]; closed: ClosedPaperPosition[] } {
  const current = new Map<string, PositionEpisode>();
  const closed: ClosedPaperPosition[] = [];
  const chronological = [...orders].sort(comparePaperOrders);

  for (const order of chronological) {
    let position = current.get(order.symbol);
    if (order.side === "buy") {
      if (!position || position.quantity <= 0) {
        position = {
          symbol: order.symbol,
          quantity: 0,
          costBasis: 0,
          realized: 0,
          lastPrice: order.price,
          totalCost: 0,
          totalShares: 0,
          proceeds: 0,
          openedSession: order.session,
          orderIds: [],
        };
      }
      position.quantity += order.quantity;
      position.costBasis += order.gross + order.fees;
      position.totalCost += order.gross + order.fees;
      position.totalShares += order.quantity;
      position.lastPrice = order.price;
      position.orderIds.push(order.id);
      current.set(order.symbol, position);
      continue;
    }

    // Imported or hand-built ledgers may contain an oversell. Keep the pure calculation safe: only
    // the shares actually held can be sold, and no short position is created.
    if (!position || position.quantity <= 0) continue;
    position.lastPrice = order.price;
    position.orderIds.push(order.id);
    const sold = Math.min(order.quantity, position.quantity);
    const average = position.quantity > 0 ? position.costBasis / position.quantity : 0;
    const proceeds = order.quantity > 0 ? ((order.gross - order.fees) * sold) / order.quantity : 0;
    position.realized += proceeds - average * sold;
    position.costBasis = Math.max(0, position.costBasis - average * sold);
    position.proceeds += proceeds;
    position.quantity -= sold;
    if (position.quantity === 0) {
      closed.push({
        symbol: position.symbol,
        quantity: position.totalShares,
        averageCost: money(position.totalCost / position.totalShares),
        totalCost: money(position.totalCost),
        proceeds: money(position.proceeds),
        realized: money(position.realized),
        openedSession: position.openedSession,
        closedSession: order.session,
        orderIds: position.orderIds,
      });
      current.delete(order.symbol);
    } else {
      current.set(order.symbol, position);
    }
  }
  return { open: [...current.values()].filter(({ quantity }) => quantity > 0), closed };
}

/** Open long-only positions, valued with the supplied delayed prices. */
export function buildPositions(orders: PaperOrder[], prices: Record<string, number>): PaperPosition[] {
  const { open } = replayPositions(orders);
  return open
    .map((position) => {
      const averageCost = position.costBasis / position.quantity;
      const price = prices[position.symbol] ?? position.lastPrice ?? averageCost;
      const marketValue = money(position.quantity * price);
      return {
        symbol: position.symbol,
        quantity: position.quantity,
        averageCost: money(averageCost),
        costBasis: money(position.costBasis),
        price,
        marketValue,
        unrealized: money(marketValue - position.costBasis),
        realized: money(position.realized),
      };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Completed position episodes, including a later reopening as a separate episode. */
export function buildClosedPositions(orders: PaperOrder[]): ClosedPaperPosition[] {
  return replayPositions(orders).closed.sort(
    (a, b) => a.closedSession.localeCompare(b.closedSession) || a.symbol.localeCompare(b.symbol),
  );
}

export function paperTotals(state: PaperState, positions: PaperPosition[]): {
  cash: number;
  invested: number;
  value: number;
  pnl: number;
  pnlPercent: number;
} {
  const invested = money(positions.reduce((sum, position) => sum + (position.marketValue ?? position.costBasis), 0));
  const value = money(state.portfolio.cash + invested);
  const pnl = money(value - state.portfolio.initial_cash);
  return {
    cash: state.portfolio.cash,
    invested,
    value,
    pnl,
    pnlPercent: state.portfolio.initial_cash > 0 ? (pnl / state.portfolio.initial_cash) * 100 : 0,
  };
}

/** The close and actual traded volume for one stock/session. A carried-forward close is not a fill. */
export function paperBarAt(
  dataset: MarketDataset,
  symbol: string,
  session: string,
): { price: number; volume: number; index: number } | null {
  const index = dataset.dates.indexOf(session);
  const stock = dataset.stocks.find((item) => item.symbol === symbol);
  if (index < 0 || !stock) return null;
  const price = stock.close[index];
  const volume = stock.volume[index];
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume)) return null;
  return { price, volume, index };
}

export function paperPricesAt(dataset: MarketDataset, session: string): Record<string, number> {
  const index = dataset.dates.indexOf(session);
  if (index < 0) return {};
  return Object.fromEntries(
    dataset.stocks.flatMap((stock) => {
      const price = stock.close[index];
      return Number.isFinite(price) && price > 0 ? [[stock.symbol, price] as const] : [];
    }),
  );
}

export function paperFees(side: OrderSide, quantity: number, price: number): number {
  const gross = money(quantity * price);
  return money(totalCosts(chargesFor(side, gross, { percent: 0, most: null })));
}

export function paperLimitEligible(order: Pick<PaperLimitOrder, "side" | "limit_price">, price: number): boolean {
  return order.side === "buy" ? price <= order.limit_price : price >= order.limit_price;
}

/** First actual traded close after the request cursor which satisfies the limit. */
export function firstEligiblePaperSession(
  order: PaperLimitOrder,
  dataset: MarketDataset,
  through = dataset.dates.at(-1),
): string | null {
  if (!through) return null;
  for (const session of dataset.dates) {
    if (session <= order.processed_through || session <= order.created_session || session > through) continue;
    const bar = paperBarAt(dataset, order.symbol, session);
    if (bar && bar.volume > 0 && paperLimitEligible(order, bar.price)) return session;
  }
  return null;
}

export type PaperLimitAction =
  | {
      type: "fill";
      order: PaperLimitOrder;
      session: string;
      price: number;
      fees: number;
      candidate: PaperFillCandidate;
    }
  | { type: "advance"; order: PaperLimitOrder; session: string };

/**
 * Return the next action in a single deterministic timeline. Every unprocessed session is visited;
 * ineligible/no-trade sessions only advance the cursor. At a session, older requests go first.
 */
export function nextPaperLimitAction(
  state: PaperState,
  dataset: MarketDataset,
  through = dataset.dates.at(-1),
): PaperLimitAction | null {
  const pending = (state.limitOrders ?? []).filter(({ status }) => status === "pending");
  if (!pending.length || !through) return null;
  const nextSessions = pending.flatMap((order) => {
    const session = dataset.dates.find(
      (date) => date > order.processed_through && date > order.created_session && date <= through,
    );
    return session ? [{ order, session }] : [];
  });
  if (!nextSessions.length) return null;
  const session = nextSessions.map(({ session: date }) => date).sort()[0];
  const due = pending
    .filter((order) => order.processed_through < session && order.created_session < session)
    .sort(comparePaperLimitOrders);
  const order = due[0];
  if (!order) return null;
  const bar = paperBarAt(dataset, order.symbol, session);
  if (!bar || bar.volume <= 0 || !paperLimitEligible(order, bar.price)) return { type: "advance", order, session };
  const candidate: PaperFillCandidate = {
    id: order.id,
    sequence: 0,
    user_id: order.user_id,
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price: bar.price,
    fees: paperFees(order.side, order.quantity, bar.price),
    gross: money(order.quantity * bar.price),
    session,
    created_at: order.created_at,
    request_id: order.id,
    requested_at: order.created_at,
    order_type: "limit",
    limit_order_id: order.id,
  };
  return { type: "fill", order, session, price: bar.price, fees: candidate.fees, candidate };
}

function ordersThrough(orders: PaperOrder[], session: string, inclusive: boolean): PaperOrder[] {
  return orders.filter((order) => (inclusive ? order.session <= session : order.session < session));
}

/** Value the ledger at one session's close, without reading a saved snapshot. */
export function paperValuationAt(
  orders: PaperOrder[],
  portfolio: PaperPortfolio,
  dataset: MarketDataset,
  session: string,
  inclusive = true,
): PaperValuation {
  const relevant = ordersThrough(orders, session, inclusive);
  const cash = money(portfolio.initial_cash + relevant.reduce((sum, order) => sum + cashEffect(order), 0));
  const positions = buildPositions(relevant, paperPricesAt(dataset, session));
  const closed = buildClosedPositions(relevant);
  const invested = money(positions.reduce((sum, position) => sum + (position.marketValue ?? position.costBasis), 0));
  return {
    session,
    cash,
    invested,
    value: money(cash + invested),
    realized: money(
      closed.reduce((sum, position) => sum + position.realized, 0) +
        positions.reduce((sum, position) => sum + position.realized, 0),
    ),
    unrealized: money(positions.reduce((sum, position) => sum + (position.unrealized ?? 0), 0)),
    dailyPnl: null,
  };
}

/** Derive portfolio history from the ledger and each session's closing prices. */
export function buildPortfolioHistory(
  orders: PaperOrder[],
  portfolio: PaperPortfolio,
  dataset: MarketDataset,
): PaperSnapshot[] {
  let previousValue: number | null = null;
  return [...dataset.dates].sort().map((session) => {
    const current = paperValuationAt(orders, portfolio, dataset, session);
    const baseline = previousValue ?? portfolio.initial_cash;
    const dailyPnl = money(current.value - baseline);
    previousValue = current.value;
    return {
      user_id: portfolio.user_id,
      session,
      cash: current.cash,
      invested: current.invested,
      value: current.value,
      realized: current.realized,
      unrealized: current.unrealized,
      daily_pnl: dailyPnl,
    };
  });
}

/**
 * Replay a candidate together with the existing ledger. Checks at and after the candidate cover
 * newer manual orders too. The daily baseline is the preceding session's value reconstructed from
 * that ledger and closing prices; no snapshot is read or required.
 */
export function validatePaperFill(
  state: PaperState,
  candidate: PaperFillCandidate,
  dataset: MarketDataset,
): PaperFillValidation {
  const events = [...state.orders, candidate].sort(comparePaperOrders);
  const candidateId = paperRequestId(candidate);
  const dates = [...new Set([...dataset.dates, ...events.map(({ session }) => session)])].sort();
  const maxPosition = state.portfolio.max_position_value ?? PAPER_MAX_POSITION_VALUE;
  const dailyLimit = state.portfolio.daily_loss_limit ?? PAPER_DAILY_LOSS_LIMIT;
  const holdings = new Map<string, number>();
  const lastPrices = new Map<string, number>();
  let cash = state.portfolio.initial_cash;
  let previousValue: number | null = null;
  let candidateSeen = false;
  let candidateDailyPnl: number | null = null;
  let candidateBaseline: number | null = null;
  let problem: string | null = null;

  const valueNow = () =>
    money(
      cash +
        [...holdings].reduce((sum, [symbol, quantity]) => {
          const price = lastPrices.get(symbol);
          return price === undefined ? sum : sum + quantity * price;
        }, 0),
    );

  for (const session of dates) {
    const baseline = previousValue ?? state.portfolio.initial_cash;
    for (const [symbol, price] of Object.entries(paperPricesAt(dataset, session))) lastPrices.set(symbol, price);
    const todays = events.filter((event) => event.session === session);
    for (const event of todays) {
      const isCandidate = paperRequestId(event) === candidateId;
      if (isCandidate) candidateSeen = true;
      if (!lastPrices.has(event.symbol)) lastPrices.set(event.symbol, event.price);
      cash = money(cash + cashEffect(event));
      holdings.set(event.symbol, (holdings.get(event.symbol) ?? 0) + (event.side === "buy" ? event.quantity : -event.quantity));

      if (!candidateSeen || problem) continue;
      if (cash < 0) {
        problem = "Not enough simulated cash for this buy.";
        continue;
      }
      const quantity = holdings.get(event.symbol) ?? 0;
      if (quantity < 0) {
        problem = "You do not hold that many simulated shares to sell.";
        continue;
      }
      const dailyPnl = money(valueNow() - baseline);
      if (isCandidate) {
        candidateDailyPnl = dailyPnl;
        candidateBaseline = baseline;
      }
      if (event.side === "buy") {
        if (quantity * event.price > maxPosition) {
          problem = `Maximum position size exceeded for ${event.symbol}.`;
          continue;
        }
        if (dailyPnl < -dailyLimit) {
          problem = "Daily loss limit reached; new buys are blocked.";
          continue;
        }
      }
    }
    previousValue = valueNow();
  }

  return { problem, dailyPnl: candidateDailyPnl, dailyBaseline: candidateBaseline };
}
