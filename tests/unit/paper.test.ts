import { describe, expect, it } from "vitest";
import { alertIsDue, dueAlerts } from "@/lib/alerts/engine";
import type { PriceAlert } from "@/lib/alerts/types";
import { buildPositions, cashFromOrders, paperTotals } from "@/lib/paper/engine";
import type { PaperOrder, PaperState } from "@/lib/paper/types";

const order = (id: string, side: "buy" | "sell", quantity: number, price: number, fees: number, created_at: string): PaperOrder => ({
  id,
  sequence: Number(id),
  user_id: "user",
  symbol: "TCS",
  side,
  quantity,
  price,
  fees,
  gross: quantity * price,
  session: "2026-12-23",
  created_at,
});

const state = (orders: PaperOrder[], cash: number): PaperState => ({
  portfolio: { user_id: "user", initial_cash: 100_000, cash, created_at: "", updated_at: "" },
  orders,
});

describe("paper ledger", () => {
  it("uses weighted average cost for partial sells and includes charges", () => {
    const orders = [
      order("1", "buy", 10, 100, 11.5, "2026-12-20T10:00:00Z"),
      order("2", "buy", 10, 110, 12, "2026-12-21T10:00:00Z"),
      order("3", "sell", 5, 120, 20, "2026-12-22T10:00:00Z"),
    ];
    const current = state(orders, 98_456.5);
    expect(cashFromOrders(current)).toBe(98_456.5);
    const [position] = buildPositions(orders, { TCS: 130 });
    expect(position).toMatchObject({ quantity: 15, averageCost: 106.18, realized: 49.13 });
    expect(position.marketValue).toBe(1950);
    expect(position.unrealized).toBeCloseTo(357.38, 2);
    expect(paperTotals(current, [position])).toMatchObject({ invested: 1950, value: 100_406.5, pnl: 406.5 });
  });

  it("never turns an imported oversell into a short position", () => {
    const orders = [order("1", "buy", 2, 100, 0, "2026-12-20T10:00:00Z"), order("2", "sell", 5, 110, 0, "2026-12-21T10:00:00Z")];
    expect(buildPositions(orders, { TCS: 110 })).toEqual([]);
  });
});

const alert = (change: Partial<PriceAlert> = {}): PriceAlert => ({
  id: "a",
  user_id: "user",
  symbol: "TCS",
  direction: "above",
  target_price: 100,
  enabled: true,
  triggered_at: null,
  triggered_price: null,
  triggered_session: null,
  created_at: "2026-12-20T10:00:00Z",
  ...change,
});

describe("price alerts", () => {
  it("triggers above and below targets at the close", () => {
    expect(alertIsDue(alert(), 100)).toBe(true);
    expect(alertIsDue(alert(), 99.99)).toBe(false);
    expect(alertIsDue(alert({ direction: "below", target_price: 100 }), 100)).toBe(true);
    expect(alertIsDue(alert({ direction: "below" }), 100.01)).toBe(false);
  });

  it("does not repeatedly trigger disabled or already triggered alerts", () => {
    const triggered = alert({ enabled: false, triggered_at: "2026-12-23T10:00:00Z", triggered_price: 101, triggered_session: "2026-12-23" });
    expect(alertIsDue(triggered, 200)).toBe(false);
    expect(alertIsDue(alert({ enabled: false }), 200)).toBe(false);
    expect(dueAlerts([alert(), triggered], { TCS: 101 })).toHaveLength(1);
  });
});
