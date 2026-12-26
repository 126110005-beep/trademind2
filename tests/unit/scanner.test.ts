import { describe, expect, it } from "vitest";
import { scan, type TestHistory, type TestStock } from "@/lib/strategy/backtest";
import { START } from "@/lib/strategy/examples";
import { strategySchema } from "@/lib/strategy/schema";

const stock = (symbol: string, closes: number[], day?: number[]): TestStock => ({
  symbol,
  day: day ?? closes.map((_, index) => index),
  open: closes,
  high: closes,
  low: closes,
  close: closes,
  volume: closes.map(() => 100),
});

const strategy = strategySchema.parse({
  ...START,
  stocks: { in: "chosen", symbols: ["SBIN", "TCS", "INFY"] },
  buy: {
    join: "all",
    rules: [{ left: { id: "close" }, is: "above", right: { measure: { id: "average", days: 2 }, times: 1 } }],
  },
});

describe("scanner", () => {
  it("uses the same latest-close buy rule and excludes stocks without a current bar", () => {
    const history: TestHistory = {
      dates: ["2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06"],
      stocks: [
        stock("SBIN", [100, 102, 104, 106]),
        stock("TCS", [100, 102, 104, 100]),
        stock("INFY", [100, 102, 104], [0, 1, 2]),
      ],
    };
    const matches = scan(history, strategy);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ symbol: "SBIN", price: 106, date: "2026-01-06" });
    expect(matches[0].change).toBeCloseTo((106 / 104 - 1) * 100, 6);
  });

  it("returns no matches for an empty history", () => {
    expect(scan({ dates: [], stocks: [] }, strategy)).toEqual([]);
  });
});
