import { describe, expect, it } from "vitest";
import type { MarketDataset } from "@/lib/market/types";
import type { PaperOrder, PaperState } from "@/lib/paper/types";
import { automationMarketSkip, automationRequestId, planAutomation, type AutomationOrder } from "@/lib/strategy/automation";
import { START } from "@/lib/strategy/examples";
import type { Strategy } from "@/lib/strategy/schema";

const USER = "00000000-0000-4000-8000-000000000101";
const OTHER_USER = "00000000-0000-4000-8000-000000000102";
const STRATEGY = "00000000-0000-4000-8000-000000000201";
const DATES = ["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"];

const strategy: Strategy = {
  ...START,
  stocks: { in: "chosen", symbols: ["TCS"] },
  buy: { join: "all", rules: [{ left: { id: "close" }, is: "above", right: { value: 100 } }] },
  sell: { join: "all", rules: [{ left: { id: "close" }, is: "below", right: { value: 90 } }] },
  capital: 10_000,
  positions: 1,
  years: 1,
  stopLoss: null,
  target: null,
  trail: null,
  sessions: null,
  brokerage: { percent: 0, most: null },
  slip: 0,
};

function history(closes = [100, 110, 120, 80, 70], volumes = closes.map(() => 1_000)) {
  return {
    dates: DATES,
    stocks: [{
      symbol: "TCS",
      day: DATES.map((_, index) => index),
      open: closes,
      high: closes.map((close) => close + 2),
      low: closes.map((close) => close - 2),
      close: closes,
      volume: volumes,
    }],
  };
}

function state(orders: PaperOrder[] = []): PaperState {
  return {
    portfolio: {
      user_id: USER,
      initial_cash: 100_000,
      cash: 100_000 - orders.reduce((sum, order) => sum + (order.side === "buy" ? order.gross + order.fees : -(order.gross - order.fees)), 0),
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      max_position_value: 25_000,
      daily_loss_limit: 5_000,
      revision: orders.length,
    },
    orders,
    limitOrders: [],
    snapshots: [],
  };
}

function fillOrder(order: AutomationOrder): PaperOrder {
  return {
    id: order.requestId,
    sequence: 1,
    user_id: USER,
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price: order.price,
    fees: order.fees,
    gross: Math.round(order.quantity * order.price * 100) / 100,
    session: order.fillSession,
    created_at: `${order.fillSession}T09:15:00+05:30`,
    request_id: order.requestId,
    requested_at: `${order.fillSession}T09:15:00+05:30`,
    order_type: "market",
    limit_order_id: null,
    automation_strategy_id: STRATEGY,
    automation_signal_session: order.signalSession,
  };
}

function ordersOf(plan: ReturnType<typeof planAutomation>): AutomationOrder[] {
  return plan.steps.flatMap((step) => step.type === "order" ? [step.order] : []);
}

describe("paper strategy automation planning", () => {
  it("uses the previous close and the next opening, in date order", () => {
    const plan = planAutomation({
      history: history(),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
    });
    expect(ordersOf(plan).map(({ signalSession, fillSession, side }) => ({ signalSession, fillSession, side }))).toEqual([
      { signalSession: "2026-01-06", fillSession: "2026-01-07", side: "buy" },
      { signalSession: "2026-01-08", fillSession: "2026-01-09", side: "sell" },
    ]);
    expect(plan.through).toBe("2026-01-09");
    expect(ordersOf(plan)[0].price).toBe(120);
  });

  it("does not repeat a fill when a cursor retry replays the ledger", () => {
    const first = planAutomation({
      history: history(),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
      through: "2026-01-07",
    });
    const bought = ordersOf(first)[0];
    const retry = planAutomation({
      history: history(),
      strategy,
      state: state([fillOrder(bought)]),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
      cursor: "2026-01-07",
    });
    expect(ordersOf(retry).map(({ signalSession, fillSession, side }) => ({ signalSession, fillSession, side }))).toEqual([
      { signalSession: "2026-01-08", fillSession: "2026-01-09", side: "sell" },
    ]);
  });

  it("replays an existing fill even when its cursor update was lost", () => {
    const first = planAutomation({
      history: history(),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
      through: "2026-01-07",
    });
    const retry = planAutomation({
      history: history(),
      strategy,
      state: state([fillOrder(ordersOf(first)[0])]),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
    });
    expect(ordersOf(retry).map(({ signalSession, fillSession, side }) => ({ signalSession, fillSession, side }))).toEqual([
      { signalSession: "2026-01-08", fillSession: "2026-01-09", side: "sell" },
    ]);
  });

  it("does not guess which shares to sell after a manual batch-1 sell", () => {
    const first = planAutomation({
      history: history(),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
      through: "2026-01-07",
    });
    const bought = fillOrder(ordersOf(first)[0]);
    const manualSell: PaperOrder = {
      ...bought,
      id: "00000000-0000-4000-8000-000000000555",
      sequence: 2,
      side: "sell",
      quantity: 10,
      price: 80,
      gross: 800,
      fees: 0,
      session: "2026-01-08",
      created_at: "2026-01-08T10:00:00+05:30",
      request_id: "00000000-0000-4000-8000-000000000555",
      requested_at: "2026-01-08T10:00:00+05:30",
      automation_strategy_id: null,
      automation_run_id: null,
      automation_signal_session: null,
    };
    const plan = planAutomation({
      history: history(),
      strategy,
      state: state([bought, manualSell]),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
    });
    expect(ordersOf(plan)).toEqual([]);
    expect(plan.steps.some((step) => step.type === "skip" && step.skip.reason.includes("Manual paper orders"))).toBe(true);
  });

  it("does not use a close from before enablement", () => {
    const plan = planAutomation({
      history: history(),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-06T16:00:00+05:30",
    });
    expect(ordersOf(plan).every((order) => order.fillSession !== "2026-01-07")).toBe(true);
    expect(ordersOf(plan)[0]).toMatchObject({ signalSession: "2026-01-07", fillSession: "2026-01-08", side: "buy" });
  });

  it("logs a missing opening price instead of carrying a stale close forward", () => {
    const volumes = [1_000, 1_000, 0, 1_000, 1_000];
    const plan = planAutomation({
      history: history([100, 110, 120, 80, 70], volumes),
      strategy,
      state: state(),
      userId: USER,
      strategyId: STRATEGY,
      enabledFrom: "2026-01-05T09:00:00+05:30",
    });
    expect(plan.steps[0]).toMatchObject({ type: "skip", skip: { fillSession: "2026-01-07", requestId: expect.any(String) } });
    expect(ordersOf(plan)[0]).toMatchObject({ fillSession: "2026-01-08", side: "buy" });
  });

  it("makes request ids stable per user and signal, but isolates users", () => {
    const id = automationRequestId(USER, STRATEGY, "2026-01-06", "2026-01-07", "TCS", "buy");
    expect(id).toBe(automationRequestId(USER, STRATEGY, "2026-01-06", "2026-01-07", "TCS", "buy"));
    expect(id).not.toBe(automationRequestId(OTHER_USER, STRATEGY, "2026-01-06", "2026-01-07", "TCS", "buy"));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("automation market freshness", () => {
  const now = new Date("2026-01-09T14:00:00Z");
  const market = (change: Partial<MarketDataset> = {}): MarketDataset => ({
    status: "DELAYED",
    provider: "Test",
    sourceNote: "Test closes",
    asOf: "2026-01-09T10:00:00Z",
    fetchedAt: "2026-01-09T10:30:00Z",
    dates: DATES,
    stocks: [],
    indices: [],
    missing: [],
    ...change,
  });

  it("accepts a current delayed close after the evening update", () => {
    expect(automationMarketSkip(market(), now)).toBeNull();
  });

  it("rejects sample, stale, intraday and future data", () => {
    expect(automationMarketSkip(market({ status: "SAMPLE" }), now)).toContain("Sample");
    expect(automationMarketSkip(market({ dates: DATES.slice(0, 3), asOf: "2026-01-07T10:00:00Z", fetchedAt: "2026-01-07T10:30:00Z" }), now)).toContain("stale");
    expect(automationMarketSkip(market({ dates: DATES.slice(0, -1).concat("2026-01-08"), asOf: "2026-01-08T10:00:00Z", fetchedAt: "2026-01-08T10:30:00Z" }), now)).toContain("stale");
    expect(automationMarketSkip(market(), new Date("2026-01-09T10:00:00Z"))).toContain("after");
    expect(automationMarketSkip(market({ asOf: "2026-01-10T10:00:00Z" }), now)).toContain("closing snapshot");
  });
});
