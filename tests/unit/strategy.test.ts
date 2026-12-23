import { describe, expect, it } from "vitest";
import { deepestFall, runBacktest, type TestHistory, type TestStock } from "@/lib/strategy/backtest";
import { chargesFor, totalCosts } from "@/lib/strategy/costs";
import { EXAMPLES, START } from "@/lib/strategy/examples";
import { average, daysNeeded, measureValues, rsi, weightedAverage, type Bars } from "@/lib/strategy/indicators";
import { DAYS, MEASURES, type MeasureId } from "@/lib/strategy/measures";
import { describeBuying, describeMoney, describeSelling, stocksOf, strategySchema, type Rule, type Strategy } from "@/lib/strategy/schema";

type Candle = [open: number, high: number, low: number, close: number, volume?: number];

/** Weekdays from Monday 6 January 2025. */
const sessions = (count: number) =>
  Array.from({ length: Math.ceil((count * 7) / 5) + 7 }, (_, i) => new Date(Date.UTC(2025, 0, 6 + i)))
    .filter((date) => date.getUTCDay() % 6 !== 0)
    .slice(0, count)
    .map((date) => date.toISOString().slice(0, 10));

const stock = (symbol: string, candles: (Candle | null)[]): TestStock => {
  const days = candles.flatMap((candle, day) => (candle ? [{ day, candle }] : []));
  const pick = (at: number) => days.map(({ candle }) => candle[at] ?? 1000);
  return { symbol, day: days.map(({ day }) => day), open: pick(0), high: pick(1), low: pick(2), close: pick(3), volume: pick(4) };
};

const history = (stocks: Record<string, (Candle | null)[]>): TestHistory => ({
  dates: sessions(Math.max(...Object.values(stocks).map((candles) => candles.length))),
  stocks: Object.entries(stocks).map(([symbol, candles]) => stock(symbol, candles)),
});

const flat = (price: number): Candle => [price, price, price, price];

/** Closing above a 2-day average is the same as closing higher than the day before. */
const ABOVE: Rule = { left: { id: "close" }, is: "above", right: { measure: { id: "average", days: 2 }, times: 1 } };
const BELOW: Rule = { ...ABOVE, is: "below" };

const plan = (change: Partial<Strategy> = {}): Strategy =>
  strategySchema.parse({
    stocks: { in: "chosen", symbols: ["SBIN"] },
    buy: { join: "all", rules: [ABOVE] },
    sell: { join: "any", rules: [BELOW] },
    stopLoss: null,
    target: null,
    trail: null,
    sessions: null,
    capital: 10_000,
    positions: 1,
    years: 1,
    brokerage: { percent: 0, most: null },
    slip: 0,
    ...change,
  });

const costOf = (side: "buy" | "sell", value: number) => totalCosts(chargesFor(side, value, { percent: 0, most: null }));

describe("trading costs", () => {
  it("matches a worked example of buying and selling shares for one lakh", () => {
    const buy = chargesFor("buy", 100_000, { percent: 0, most: 20 });
    const sell = chargesFor("sell", 100_000, { percent: 0, most: 20 });
    expect(buy.tax + sell.tax).toBeCloseTo(200);
    // NSE's 6.14 and SEBI's 0.20 together.
    expect(buy.exchange + sell.exchange).toBeCloseTo(6.34);
    expect(buy.stamp).toBeCloseTo(15);
    expect(sell.stamp).toBe(0);
    expect([buy.depository, sell.depository]).toEqual([0, 15.34]);
    expect(totalCosts(buy) + totalCosts(sell)).toBeCloseTo(237.82, 2);
  });

  it("caps brokerage and adds GST to it", () => {
    expect(chargesFor("buy", 10_000, { percent: 0.5, most: 20 }).brokerage).toBe(20);
    expect(chargesFor("buy", 1000, { percent: 0.5, most: 20 }).brokerage).toBe(5);
    expect(chargesFor("buy", 10_000, { percent: 0.5, most: null }).brokerage).toBe(50);
    const { gst, exchange } = chargesFor("sell", 10_000, { percent: 0.5, most: 20 });
    expect(gst).toBeCloseTo((20 + exchange) * 0.18);
  });
});

describe("measures", () => {
  it("averages prices", () => {
    expect([...average([1, 2, 3, 4], 2)]).toEqual([NaN, 1.5, 2.5, 3.5]);
    // Seeded with the plain average of 1, 2, 3; then 2 + 0.5 × (7 − 2).
    expect([...weightedAverage([1, 2, 3, 7], 3)]).toEqual([NaN, NaN, 2, 4.5]);
  });

  it("agrees with a published RSI table", () => {
    const close = [
      44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282,
      46.282, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439, 46.2122,
    ];
    const values = [...rsi(close, 14)];
    expect(values.slice(0, 14).every(Number.isNaN)).toBe(true);
    [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93].forEach((value, i) => expect(values[14 + i]).toBeCloseTo(value, 1));
    expect([...rsi([5, 5, 5, 5], 2)].slice(2)).toEqual([50, 50]);
  });

  it("never looks ahead, and has its first value when it says so", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const bars: Bars = { open: [], high: [], low: [], close: [], volume: [] };
    let price = 100;
    for (let i = 0; i < 260; i += 1) {
      const open = price;
      price *= 1 + (random() - 0.5) * 0.04;
      bars.open.push(open);
      bars.close.push(price);
      bars.high.push(Math.max(open, price) * 1.01);
      bars.low.push(Math.min(open, price) * 0.99);
      bars.volume.push(Math.round(1000 * random()));
    }
    const cut = 230;
    const past = Object.fromEntries(Object.entries(bars).map(([key, values]) => [key, values.slice(0, cut)])) as unknown as Bars;
    for (const id of Object.keys(MEASURES) as MeasureId[]) {
      const days = "days" in MEASURES[id] ? 21 : undefined;
      const all = Array.from(measureValues(bars, { id, days }));
      expect(Array.from(measureValues(past, { id, days })), id).toEqual(all.slice(0, cut));
      expect(all.findIndex((value) => !Number.isNaN(value)) + 1, id).toBe(daysNeeded({ id, days }));
    }
  });

  it("leaves today out of the highest and lowest", () => {
    const bars = { open: [], close: [1, 1, 1, 1], high: [5, 7, 6, 9], low: [3, 1, 2, 0], volume: [] };
    expect([...Array.from(measureValues(bars, { id: "highest", days: 2 }))]).toEqual([NaN, NaN, 7, 7]);
    expect([...Array.from(measureValues(bars, { id: "lowest", days: 2 }))]).toEqual([NaN, NaN, 1, 1]);
  });
});

describe("backtest", () => {
  it("buys and sells at the next opening price, in whole shares, after costs", () => {
    //                      signal at close ↓          ↓ bought at 104   signal ↓            ↓ sold at 107
    const prices: Candle[] = [flat(100), [100, 103, 99, 102], [104, 110, 103, 109], [109, 109, 105, 106], [107, 108, 100, 101], flat(101)];
    const result = runBacktest(history({ SBIN: prices }), plan());
    expect(result.trades).toHaveLength(1);
    // 10,000 buys 96 shares at 104 with ₹11.86 of charges; 97 would cost more than there is.
    const paid = 96 * 104 + costOf("buy", 96 * 104);
    const received = 96 * 107 - costOf("sell", 96 * 107);
    expect(result.trades[0]).toMatchObject({
      symbol: "SBIN", bought: "2025-01-08", boughtAt: 104, sold: "2025-01-10", soldAt: 107, reason: "rule", shares: 96, sessions: 2,
    });
    expect(result.trades[0].profit).toBeCloseTo(received - paid, 2);
    expect(result.strategy.value).toBeCloseTo(10_000 + received - paid, 2);
    expect(totalCosts(result.costs)).toBeCloseTo(costOf("buy", 96 * 104) + costOf("sell", 96 * 107), 6);
    expect(result.worth).toEqual([10_000, 10_000, Math.round(10_000 - paid + 96 * 109), Math.round(10_000 - paid + 96 * 106), 10_250, 10_250]);
    expect(result.strategy.beforeCosts).toBeCloseTo(2.88, 6);
    expect(result.counts).toEqual({ closed: 1, open: 0, won: 1, crowded: 0, tooDear: 0 });
  });

  it("fills worse than the quoted price when asked to", () => {
    const prices = [flat(100), flat(102), flat(100), flat(90), flat(90)];
    const result = runBacktest(history({ SBIN: prices }), plan({ slip: 1 }));
    expect(result.trades[0]).toMatchObject({ boughtAt: 101, soldAt: 89.1, shares: 98 });
    expect(result.costs.slip).toBeCloseTo(98 * 1 + 98 * 0.9);
  });

  it("sells at the stop-loss, or at the opening price when that is already lower", () => {
    const stop = plan({ stopLoss: 5, sell: { join: "any", rules: [] } });
    const during = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [99, 99, 90, 98]] }), stop);
    expect(during.trades[0]).toMatchObject({ soldAt: 95, reason: "stop", sold: "2025-01-09" });
    const gap = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [80, 99, 80, 98]] }), stop);
    expect(gap.trades[0]).toMatchObject({ soldAt: 80, reason: "stop" });
    // Also on the day of buying.
    const same = runBacktest(history({ SBIN: [flat(100), flat(102), [100, 101, 94, 100]] }), stop);
    expect(same.trades[0]).toMatchObject({ soldAt: 95, sessions: 0 });
  });

  it("assumes the stop-loss came first when a day reaches both limits", () => {
    const both = plan({ stopLoss: 5, target: 5, sell: { join: "any", rules: [] } });
    const wild = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [100, 110, 90, 100]] }), both);
    expect(wild.trades[0]).toMatchObject({ soldAt: 95, reason: "stop" });
    const up = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [100, 110, 99, 100]] }), both);
    expect(up.trades[0]).toMatchObject({ soldAt: 105, reason: "target" });
    const jump = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [107, 110, 99, 100]] }), both);
    expect(jump.trades[0]).toMatchObject({ soldAt: 107, reason: "target" });
  });

  it("trails the highest price of the days before, and sells after a number of days", () => {
    const trail = plan({ trail: 10, sell: { join: "any", rules: [] } });
    // High of 120 on one day, 108 or lower on a later one. The 130 comes on the same day as the low, so it does not count.
    const run = runBacktest(history({ SBIN: [flat(100), flat(102), flat(100), [110, 120, 110, 118], [118, 130, 107, 125]] }), trail);
    expect(run.trades[0]).toMatchObject({ soldAt: 108, reason: "trail" });

    const timed = runBacktest(history({ SBIN: [100, 102, 101, 104, 106, 108, 110].map(flat) }), plan({ sessions: 3, sell: { join: "any", rules: [] } }));
    expect(timed.trades[0]).toMatchObject({ bought: "2025-01-08", sold: "2025-01-13", sessions: 3, reason: "sessions" });
  });

  it("does not buy a stock back until its buy rules have reset", () => {
    const stop = plan({ stopLoss: 5, sell: { join: "any", rules: [] } });
    // Closes keep rising, so the rule stays true after the stop-loss; it resets at 100 and is true again at 120.
    const candles: Candle[] = [flat(100), flat(102), flat(103), [104, 105, 90, 104], flat(106), flat(108), flat(100), flat(120), flat(121)];
    const result = runBacktest(history({ SBIN: candles }), stop);
    expect(result.trades.map(({ bought }) => bought)).toEqual(["2025-01-16", "2025-01-08"]);
    expect(result.trades[0].sold).toBeNull();
    expect(result.counts).toMatchObject({ closed: 1, open: 1 });
  });

  it("gives free places to the most traded stocks, and counts the signals it had no room for", () => {
    const rising = (volume: number): Candle[] => [100, 102, 104, 106, 108].map((price) => [price, price, price, price, volume]);
    const result = runBacktest(
      history({ SBIN: rising(10), TCS: rising(30), INFY: rising(20) }),
      plan({ stocks: { in: "chosen", symbols: ["SBIN", "TCS", "INFY"] }, positions: 2 }),
    );
    expect(result.trades.map(({ symbol }) => symbol).sort()).toEqual(["INFY", "TCS"]);
    expect(result.counts.crowded).toBe(1);
    // Each place gets half the money.
    expect(result.trades[0].shares).toBe(48);
  });

  it("passes over a share that costs more than its part of the money", () => {
    const result = runBacktest(history({ SBIN: [30_000, 31_000, 32_000, 33_000].map(flat) }), plan());
    expect(result.trades).toHaveLength(0);
    expect(result.counts.tooDear).toBe(1);
    expect(result.average).toBeNull();
    expect(result.strategy).toMatchObject({ change: 0, yearly: 0, fall: null });
  });

  it("compares with holding the same stocks, bought at the same first opening price", () => {
    const result = runBacktest(
      history({ SBIN: [100, 100, 110, 120].map(flat), TCS: [200, 200, 200, 200].map(flat), INFY: [null, null, flat(50), flat(60)] }),
      plan({ stocks: { in: "chosen", symbols: ["SBIN", "TCS", "INFY", "WIPRO"] } }),
    );
    // Half in a stock that gained 20%, half in one that stood still.
    expect(result.holding!.value).toBeCloseTo((5000 * 1.2 + 5000) / (1 + costOf("buy", 1)), 2);
    expect(result.late).toEqual([{ symbol: "INFY", from: "2025-01-08" }]);
    expect(result.missing).toEqual(["WIPRO"]);
  });

  it("buys a stock for the comparison on its next price when the first day has none", () => {
    // TCS doubles after its purchase on the third day, SBIN never moves, and INFY starts too late.
    const past = history({
      SBIN: [flat(100), flat(100), flat(100), flat(100)],
      TCS: [flat(80), null, [100, 100, 100, 100], flat(200)],
      INFY: [null, null, flat(10), flat(90)],
    });
    const { held, late } = runBacktest(past, plan({ stocks: { in: "chosen", symbols: ["SBIN", "TCS", "INFY"] } }));
    expect(held!.at(-1)! / 10_000).toBeCloseTo(1.5, 2);
    expect(late.map(({ symbol }) => symbol)).toEqual(["INFY"]);
  });

  it("waits with an order while a stock does not trade", () => {
    const result = runBacktest(
      history({ SBIN: [flat(100), flat(102), flat(104), flat(100), null, flat(95), flat(95)], TCS: Array.from({ length: 7 }, () => flat(1)) }),
      plan({ stocks: { in: "chosen", symbols: ["SBIN"] } }),
    );
    expect(result.trades[0]).toMatchObject({ sold: "2025-01-13", soldAt: 95 });
  });

  it("starts the test on the right day and splits it by calendar year", () => {
    const candles = Array.from({ length: 519 }, (_, i) => flat(100 + i));
    const result = runBacktest(history({ SBIN: candles }), plan());
    expect(result.to).toBe("2026-12-31");
    expect(result.from).toBe("2025-12-31");
    expect(result.years.map(({ year }) => year)).toEqual(["2026"]);
    expect(result.warmUp).toEqual({ needed: 2, available: 258 });
    const compounded = result.years.reduce((total, { strategy }) => total * (1 + strategy / 100), 1);
    expect((compounded - 1) * 100).toBeCloseTo(result.strategy.change, 6);
    const longer = runBacktest(history({ SBIN: candles }), plan({ years: 3 }));
    expect(longer).toMatchObject({ from: "2025-01-06", asked: "2023-12-31" });
  });

  it("finds the deepest fall", () => {
    expect(deepestFall(["a", "b", "c", "d", "e"], [100, 120, 90, 130, 117])).toEqual({ percent: -25, from: "b", to: "c" });
    expect(deepestFall(["a", "b"], [100, 120])).toBeNull();
  });
});

describe("strategies", () => {
  it("accepts every example and the starting point", () => {
    for (const strategy of [START, ...EXAMPLES.map((example) => example.strategy)]) {
      expect(strategySchema.safeParse(strategy).success).toBe(true);
    }
  });

  it("refuses rules that make no sense", () => {
    const with_ = (rule: unknown) => strategySchema.safeParse({ ...START, buy: { join: "all", rules: [rule] } }).success;
    expect(with_(ABOVE)).toBe(true);
    // A price against a volume, a price against a number, an RSI over 100.
    expect(with_({ ...ABOVE, right: { measure: { id: "usual", days: 20 }, times: 1 } })).toBe(false);
    expect(with_({ ...ABOVE, right: { value: 100 } })).toBe(false);
    expect(with_({ left: { id: "rsi", days: 14 }, is: "below", right: { value: 101 } })).toBe(false);
    expect(with_({ left: { id: "rsi" }, is: "below", right: { value: 30 } })).toBe(false);
    expect(with_({ left: { id: "rsi", days: DAYS.max + 1 }, is: "below", right: { value: 30 } })).toBe(false);
    expect(strategySchema.safeParse({ ...START, sell: { join: "any", rules: [] } }).success).toBe(false);
    expect(strategySchema.safeParse({ ...START, capital: NaN }).success).toBe(false);
  });

  it("reads out what it does", () => {
    const strategy = plan({
      buy: {
        join: "all",
        rules: [
          { left: { id: "average", days: 50 }, is: "crossesAbove", right: { measure: { id: "average", days: 200 }, times: 1 } },
          { left: { id: "volume" }, is: "above", right: { measure: { id: "usual", days: 20 }, times: 1.5 } },
        ],
      },
      sell: { join: "any", rules: [{ left: { id: "macd" }, is: "below", right: { value: 0 } }] },
      stopLoss: 8,
      sessions: 30,
      stocks: { in: "sector", sector: "bank" },
      capital: 100_000,
      positions: 3,
    });
    expect(describeBuying(strategy)).toBe(
      "Buys a stock when its 50-day average crosses above its 200-day average and its volume is above 1.5 times its 20-day average volume.",
    );
    expect(describeSelling(strategy)).toBe(
      "Sells when its MACD is below zero, when it falls 8% below the buying price or after 30 trading days.",
    );
    expect(describeMoney(strategy)).toBe("Holds up to 3 of the 6 stocks in Banks, starting with ₹1,00,000.");
    expect(stocksOf({ stocks: { in: "chosen", symbols: ["TCS", "GONE"] } })).toEqual(["TCS"]);
  });
});
