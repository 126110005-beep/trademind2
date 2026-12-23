import { describe, expect, it } from "vitest";
import { dailyCandles, movingAverage, weeklyCandles, type Candle } from "@/lib/market/candles";
import type { MarketDataset, QuoteBoard, StockHistory } from "@/lib/market/types";

const stock: StockHistory = {
  symbol: "TCS",
  open: [10, 11, 12, 13],
  high: [12, 13, 12, 15],
  low: [9, 10, 12, 12],
  close: [11, 12, 12, 14],
  volume: [100, 200, 0, 300],
  sharesCr: null,
  notes: [],
};
const dataset: MarketDataset = {
  status: "DELAYED",
  provider: "test",
  sourceNote: "",
  asOf: "2026-12-22T10:00:00.000Z",
  fetchedAt: "2026-12-22T10:00:00.000Z",
  dates: ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"],
  stocks: [stock],
  indices: [],
  missing: [],
};
const quoteOn = (session: string): QuoteBoard => ({
  status: "DELAYED",
  fetchedAt: `${session}T10:00:00.000Z`,
  quotes: [
    { symbol: "TCS", price: 16, open: 14, high: 17, low: 13, previousClose: 14, volume: 50, session, at: `${session}T10:00:00.000Z` },
  ],
  indices: [],
});

describe("candles", () => {
  it("leaves out days without a trade", () => {
    expect(dailyCandles(dataset, stock, null).map(({ date }) => date)).toEqual(["2026-12-17", "2026-12-18", "2026-12-22"]);
  });

  it("replaces today's candle with the quote, or adds a new one", () => {
    const same = dailyCandles(dataset, stock, quoteOn("2026-12-22"));
    expect(same).toHaveLength(3);
    expect(same.at(-1)).toEqual({ date: "2026-12-22", open: 14, high: 17, low: 13, close: 16, volume: 50 });
    expect(dailyCandles(dataset, stock, quoteOn("2026-12-23")).map(({ date }) => date)).toEqual([
      "2026-12-17",
      "2026-12-18",
      "2026-12-22",
      "2026-12-23",
    ]);
    expect(dailyCandles(dataset, stock, quoteOn("2026-12-18"))).toHaveLength(3);
    expect(dailyCandles({ ...dataset, status: "SAMPLE" }, stock, quoteOn("2026-12-23"))).toHaveLength(3);
  });

  it("joins sessions into weeks", () => {
    // 18 December 2026 is a Friday, 22 December the Tuesday after.
    expect(weeklyCandles(dailyCandles(dataset, stock, null))).toEqual([
      { date: "2026-12-18", open: 10, high: 13, low: 9, close: 12, volume: 300 },
      { date: "2026-12-22", open: 13, high: 15, low: 12, close: 14, volume: 300 },
    ]);
  });

  it("averages only full windows and never looks ahead", () => {
    const closes = [1, 2, 3, 4, 5].map((close) => ({ close }) as Candle);
    expect(movingAverage(closes, 3)).toEqual([null, null, 2, 3, 4]);
    expect(movingAverage(closes.slice(0, 4), 3)).toEqual([null, null, 2, 3]);
  });
});
