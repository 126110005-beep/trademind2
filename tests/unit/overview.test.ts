import { describe, expect, it } from "vitest";
import { layoutBubbles, pickBubble } from "@/components/bubbles/layout";
import { bubbleSizes, bubbleTone, buildBubbles } from "@/lib/market/bubbles";
import { movers, sectorMoves, summariseIndices } from "@/lib/market/overview";
import { parseIndexTime } from "@/lib/market/providers/nse";
import { sampleProvider } from "@/lib/market/providers/sample";
import { summarise } from "@/lib/market/summary";
import type { MarketDataset } from "@/lib/market/types";

const flat = (value: number) => Array<number>(7).fill(value);
const market: MarketDataset = {
  status: "DELAYED",
  provider: "test",
  sourceNote: "",
  asOf: "2026-12-23T10:00:00.000Z",
  fetchedAt: "2026-12-23T10:00:00.000Z",
  dates: ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"],
  stocks: [
    { symbol: "TCS", close: [90, 100, 101, 102, 99, 96, 98], volume: flat(1e6), sharesCr: 361, notes: [] },
    { symbol: "INFY", close: [50, 50, 50, 50, 50, 50, 50], volume: flat(4e6), sharesCr: 400, notes: [] },
    { symbol: "SBIN", close: [90, 100, 101, 102, 104, 108, 110], volume: flat(2e6), sharesCr: 900, notes: [] },
  ],
  indices: [{ id: "NIFTY 50", close: [240, 241, 242, 243, 244, 250, 245] }],
  missing: [],
};
const symbols = (list: { symbol: string }[]) => list.map(({ symbol }) => symbol);

describe("dashboard", () => {
  it("ranks movers and never lists one that went the other way", () => {
    const stocks = summarise(market);
    expect(symbols(movers(stocks, "1D", 5).up)).toEqual(["TCS", "SBIN"]);
    expect(movers(stocks, "1D", 5).down).toEqual([]);
    expect(symbols(movers(stocks, "1W", 5).up)).toEqual(["SBIN"]);
    expect(symbols(movers(stocks, "1W", 5).down)).toEqual(["TCS"]);
    expect(symbols(movers(stocks, "1D", 1).up)).toEqual(["TCS"]);
  });

  it("averages each sector's stocks", () => {
    const [banks, it] = sectorMoves(summarise(market), "1W");
    expect([banks.id, it.id]).toEqual(["bank", "it"]);
    expect(banks.change).toBeCloseTo(10);
    // TCS fell 2% and INFY stood still.
    expect(it.change).toBeCloseTo(-1);
  });

  it("measures an index against the session before", () => {
    const [nifty, ...others] = summariseIndices(market);
    expect(others).toEqual([]);
    expect(nifty.value).toBe(245);
    expect(nifty.dayChange).toBeCloseTo(-2);
  });

  it("reads the time on NSE's index quotes as India time", () => {
    expect(parseIndexTime("23-Dec-2026 15:50")).toEqual({ session: "2026-12-23", at: "2026-12-23T10:20:00.000Z" });
    expect(parseIndexTime("1-Jan-2027 09:15").session).toBe("2027-01-01");
  });
});

describe("sector bubbles", () => {
  it("measures size and move over the chosen period", () => {
    const day = buildBubbles(market, { span: "1D", size: "traded", sector: "all" });
    expect(day.since).toBe("2026-12-22");
    const tcs = day.bubbles.find(({ stock }) => stock.symbol === "TCS")!;
    expect(tcs.change).toBeCloseTo((98 / 96 - 1) * 100);
    // One session: 98 rupees times 10 lakh shares is 9.8 crore.
    expect(tcs.size).toBeCloseTo(9.8);

    const week = buildBubbles(market, { span: "1W", size: "cap", sector: "it" });
    expect(week.since).toBe("2026-12-16");
    expect(week.bubbles.map(({ stock }) => stock.symbol)).toEqual(["INFY", "TCS"]);
    expect(week.bubbles[1].size).toBeCloseTo(98 * 361);
    expect(week.ticks).toContain(0);
  });

  it("offers market cap only when it is known", async () => {
    expect(bubbleSizes(market).map(({ id }) => id)).toEqual(["cap", "traded"]);
    expect(bubbleSizes(await sampleProvider.loadDataset(new Date())).map(({ id }) => id)).toEqual(["traded"]);
  });

  it("gives a move the same colour strength in both directions", () => {
    expect(bubbleTone(1.5, "1D")).toBeCloseTo(0.5);
    expect(bubbleTone(-1.5, "1D")).toBeCloseTo(-0.5);
    expect(bubbleTone(80, "1Y")).toBe(1);
  });

  it("lets no two bubbles share floor space and keeps each inside its sector", async () => {
    const sample = await sampleProvider.loadDataset(new Date());
    for (const columns of [2, 4]) {
      const { bubbles, sectors } = layoutBubbles(buildBubbles(sample, { span: "1M", size: "traded", sector: "all" }), columns);
      expect(bubbles).toHaveLength(sample.stocks.length);
      expect(new Set(bubbles.map(({ slot }) => slot)).size).toBe(bubbles.length);
      bubbles.forEach((a, i) => {
        for (const b of bubbles.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.r + b.r);
        const home = sectors.find(({ id }) => id === a.bubble.stock.sector)!;
        expect(Math.hypot(a.x - home.x, a.z - home.z) + a.r).toBeLessThan(home.r + 1e-6);
      });
    }
  });

  it("picks the nearest bubble under the pointer, then the closest beside it", () => {
    const layout = layoutBubbles(buildBubbles(market, { span: "1W", size: "cap", sector: "all" }), 2);
    const target = layout.bubbles[0];
    const above = { x: target.x, y: 50, z: target.z };
    const down = { x: 0, y: -1, z: 0 };
    expect(pickBubble(layout, above, down, 0)).toBe(target);
    const edge = { ...above, x: Math.min(...layout.bubbles.map(({ x, r }) => x - r)) - 0.2 };
    expect(pickBubble(layout, edge, down, 0)).toBeNull();
    expect(pickBubble(layout, edge, down, 0.05)).not.toBeNull();
    expect(pickBubble(layout, above, { x: 0, y: 1, z: 0 }, 1)).toBeNull();
  });
});
