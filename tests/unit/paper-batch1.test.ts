import { describe, expect, it } from "vitest";
import type { MarketDataset } from "@/lib/market/types";
import {
  buildClosedPositions,
  buildPortfolioHistory,
  cashFromOrders,
  nextPaperLimitAction,
  validatePaperFill,
} from "@/lib/paper/engine";
import type { PaperFillCandidate, PaperLimitOrder, PaperOrder, PaperPortfolio, PaperState } from "@/lib/paper/types";

const dates = ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"];

function dataset(closes: Record<string, number[]>, volumes: Record<string, number[]> = {}): MarketDataset {
  return {
    status: "DELAYED",
    provider: "Test closes",
    sourceNote: "Deterministic test closes",
    asOf: "2026-01-09T10:00:00Z",
    fetchedAt: "2026-01-09T10:00:00Z",
    dates,
    stocks: Object.entries(closes).map(([symbol, close]) => ({
      symbol,
      close,
      volume: volumes[symbol] ?? close.map(() => 1_000),
      sharesCr: null,
      notes: [],
    })),
    indices: [],
    missing: [],
  };
}

let sequence = 0;
function order(change: Partial<PaperOrder> & Pick<PaperOrder, "session" | "side" | "quantity" | "price">): PaperOrder {
  sequence += 1;
  const id = change.id ?? `order-${sequence}`;
  const quantity = change.quantity;
  const price = change.price;
  return {
    id,
    sequence,
    user_id: "user",
    symbol: "TCS",
    fees: 0,
    gross: quantity * price,
    created_at: `${change.session}T10:00:00Z`,
    request_id: id,
    requested_at: `${change.session}T10:00:00Z`,
    order_type: "market",
    limit_order_id: null,
    ...change,
  };
}

function portfolio(change: Partial<PaperPortfolio> = {}): PaperPortfolio {
  return {
    user_id: "user",
    initial_cash: 100_000,
    cash: 100_000,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    max_position_value: 25_000,
    daily_loss_limit: 5_000,
    revision: 0,
    ...change,
  };
}

function state(orders: PaperOrder[], limits: PaperLimitOrder[] = [], change: Partial<PaperPortfolio> = {}): PaperState {
  const settings = portfolio(change);
  const cash = 100_000 + orders.reduce((sum, row) => sum + (row.side === "buy" ? -(row.gross + row.fees) : row.gross - row.fees), 0);
  return { portfolio: { ...settings, cash }, orders, limitOrders: limits, snapshots: [] };
}

function limit(change: Partial<PaperLimitOrder> = {}): PaperLimitOrder {
  return {
    id: "limit-1",
    user_id: "user",
    symbol: "TCS",
    side: "buy",
    quantity: 1,
    limit_price: 100,
    created_at: "2026-01-05T09:00:00Z",
    created_session: "2026-01-05",
    processed_through: "2026-01-05",
    status: "pending",
    fill_order_id: null,
    fill_session: null,
    rejected_session: null,
    rejection_reason: null,
    cancelled_at: null,
    ...change,
  };
}

function candidate(change: Partial<PaperFillCandidate> & Pick<PaperFillCandidate, "session" | "side" | "quantity" | "price">): PaperFillCandidate {
  const id = change.request_id ?? "candidate";
  return {
    id,
    sequence: 0,
    user_id: "user",
    symbol: "TCS",
    fees: 0,
    gross: change.quantity * change.price,
    created_at: `${change.session}T10:00:00Z`,
    request_id: id,
    requested_at: `${change.session}T10:00:00Z`,
    order_type: "limit",
    limit_order_id: id,
    ...change,
  };
}

/** Apply just enough of an action to compare a daily check with a later catch-up. */
function runLimitCheck(initial: PaperState, market: MarketDataset, through: string) {
  let current = initial;
  const fills: string[] = [];
  for (let count = 0; count < 100; count += 1) {
    const action = nextPaperLimitAction(current, market, through);
    if (!action) return fills;
    const limits = (current.limitOrders ?? []).map((row) => row.id === action.order.id ? { ...row } : row);
    const row = limits.find((item) => item.id === action.order.id)!;
    if (action.type === "advance") {
      row.processed_through = action.session;
    } else {
      row.status = "filled";
      row.fill_session = action.session;
      fills.push(action.session);
    }
    current = { ...current, limitOrders: limits };
  }
  throw new Error("limit check did not settle");
}

describe("batch 1 limit execution", () => {
  it("visits sessions in order and fills at the first eligible close, regardless of check frequency", () => {
    const market = dataset({ TCS: [100, 110, 90, 95, 80] });
    const initial = state([], [limit()]);
    const first = nextPaperLimitAction(initial, market);
    expect(first).toMatchObject({ type: "advance", session: "2026-01-06" });
    const daily = runLimitCheck(initial, market, "2026-01-07");
    const later = runLimitCheck(initial, market, "2026-01-09");
    expect(daily).toEqual(["2026-01-07"]);
    expect(later).toEqual(daily);
  });

  it("does not treat a carried-forward close with no traded volume as a fill", () => {
    const market = dataset({ TCS: [100, 90, 80, 70, 60] }, { TCS: [1000, 0, 1000, 1000, 1000] });
    const action = nextPaperLimitAction(state([], [limit()]), market);
    expect(action).toMatchObject({ type: "advance", session: "2026-01-06" });
  });

  it("reconstructs the daily-loss baseline from the ledger without a snapshot", () => {
    const market = dataset({ TCS: [100, 40, 40, 40, 40] });
    const bought = order({ session: "2026-01-05", side: "buy", quantity: 100, price: 100, id: "manual-buy" });
    const current = state([bought], [], { daily_loss_limit: 5_000 });
    const fill = candidate({ session: "2026-01-06", side: "buy", quantity: 1, price: 40, request_id: "limit-buy" });
    const result = validatePaperFill(current, fill, market);
    expect(result).toMatchObject({
      problem: "Daily loss limit reached; new buys are blocked.",
      dailyBaseline: 100_000,
      dailyPnl: -6_000,
    });
    expect(current.snapshots).toEqual([]);
  });

  it("rejects a backdated buy which would make a newer manual buy exceed cash", () => {
    const market = dataset({ TCS: [100, 100, 100, 100, 100] });
    const newerManual = order({ session: "2026-01-06", side: "buy", quantity: 900, price: 100, id: "newer-manual" });
    const current = state([newerManual], [], { max_position_value: 1_000_000, daily_loss_limit: 1_000_000 });
    const oldLimit = candidate({ session: "2026-01-05", side: "buy", quantity: 500, price: 100, request_id: "old-limit" });
    expect(validatePaperFill(current, oldLimit, market).problem).toBe("Not enough simulated cash for this buy.");
  });

  it("rejects a backdated sell which would make a newer manual sell oversell", () => {
    const market = dataset({ TCS: [100, 100, 100, 100, 100] });
    const bought = order({ session: "2026-01-05", side: "buy", quantity: 2, price: 100, id: "buy-first" });
    const newerManual = order({ session: "2026-01-07", side: "sell", quantity: 2, price: 100, id: "sell-later" });
    const current = state([bought, newerManual], [], { max_position_value: 1_000_000, daily_loss_limit: 1_000_000 });
    const oldLimit = candidate({ session: "2026-01-06", side: "sell", quantity: 1, price: 100, request_id: "old-sell" });
    expect(validatePaperFill(current, oldLimit, market).problem).toBe("You do not hold that many simulated shares to sell.");
  });

  it("allows a risk-reducing sell after a daily-loss breach", () => {
    const market = dataset({ TCS: [100, 40, 40, 40, 40] });
    const bought = order({ session: "2026-01-05", side: "buy", quantity: 100, price: 100, id: "manual-buy" });
    const current = state([bought], [], { daily_loss_limit: 5_000 });
    const sell = candidate({ session: "2026-01-06", side: "sell", quantity: 1, price: 40, request_id: "risk-reducing-sell" });
    expect(validatePaperFill(current, sell, market).problem).toBeNull();
  });

  it("checks position size and holdings at the fill session", () => {
    const market = dataset({ TCS: [100, 100, 100, 100, 100] });
    const tooLarge = candidate({ session: "2026-01-06", side: "buy", quantity: 300, price: 100 });
    expect(validatePaperFill(state([], []), tooLarge, market).problem).toBe("Maximum position size exceeded for TCS.");
    const bought = order({ session: "2026-01-05", side: "buy", quantity: 1, price: 100 });
    const oversell = candidate({ session: "2026-01-06", side: "sell", quantity: 2, price: 100 });
    expect(validatePaperFill(state([bought]), oversell, market).problem).toBe("You do not hold that many simulated shares to sell.");
  });
});

describe("batch 1 position and portfolio history", () => {
  it("keeps partial sells open and records each full exit as a closed episode", () => {
    const rows = [
      order({ session: "2026-01-05", side: "buy", quantity: 10, price: 100, id: "b1" }),
      order({ session: "2026-01-06", side: "sell", quantity: 4, price: 120, id: "s1" }),
      order({ session: "2026-01-07", side: "sell", quantity: 6, price: 110, id: "s2" }),
      order({ session: "2026-01-08", side: "buy", quantity: 5, price: 90, id: "b2" }),
      order({ session: "2026-01-09", side: "sell", quantity: 5, price: 95, id: "s3" }),
    ];
    expect(buildClosedPositions(rows.slice(0, 2))).toEqual([]);
    const closed = buildClosedPositions(rows);
    expect(closed).toHaveLength(2);
    expect(closed[0]).toMatchObject({ symbol: "TCS", quantity: 10, openedSession: "2026-01-05", closedSession: "2026-01-07" });
    expect(closed[1]).toMatchObject({ quantity: 5, openedSession: "2026-01-08", closedSession: "2026-01-09" });
  });

  it("derives history from orders and closes, including after all positions are closed", () => {
    const market = dataset({ TCS: [100, 120, 110, 90, 95] });
    const rows = [
      order({ session: "2026-01-05", side: "buy", quantity: 10, price: 100, id: "b1" }),
      order({ session: "2026-01-09", side: "sell", quantity: 10, price: 95, id: "s1" }),
    ];
    const current = state(rows);
    const history = buildPortfolioHistory(rows, current.portfolio, market);
    expect(history).toHaveLength(dates.length);
    expect(history.at(-1)).toMatchObject({ session: "2026-01-09", cash: cashFromOrders(current), value: cashFromOrders(current) });
  });
});
