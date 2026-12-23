import { describe, expect, it } from "vitest";
import { sampleProvider } from "@/lib/market/providers/sample";
import { applyQuotes, axisTicks, baseIndex, buildFrame, timePoints } from "@/lib/market/terrain";
import { summarise } from "@/lib/market/summary";
import type { MarketDataset } from "@/lib/market/types";

const tiny: MarketDataset = {
  status: "DELAYED",
  provider: "test",
  sourceNote: "",
  asOf: "2026-12-23T10:00:00.000Z",
  fetchedAt: "2026-12-23T10:00:00.000Z",
  dates: ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"],
  stocks: [
    { symbol: "TCS", close: [90, 100, 101, 102, 99, 96, 95], volume: [10, 10, 10, 10, 10, 10, 40], sharesCr: 361, notes: [] },
    { symbol: "SBIN", close: [90, 100, 101, 102, 104, 108, 110], volume: [5, 5, 5, 5, 5, 5, 5], sharesCr: 900, notes: [] },
  ],
  indices: [{ id: "NIFTY 50", close: [240, 241, 242, 243, 244, 245, 246] }],
  missing: [],
};

describe("terrain frame", () => {
  it("measures the week from the close seven days earlier", () => {
    expect(baseIndex(tiny.dates, "1W")).toBe(1);
    const frame = buildFrame(tiny, { period: "1W", metric: "change", sector: "all" });
    expect(frame.points).toHaveLength(6);
    const [first, second] = frame.rows;
    expect(first.stock.symbol).toBe("SBIN");
    expect(first.changes.at(-1)).toBeCloseTo(10);
    expect(second.changes.at(-1)).toBeCloseTo(-5);
    expect(second.tones.at(-1)).toBeLessThan(0);
    expect(frame.max).toBeCloseTo(10);
    // The biggest fall is drawn above the floor, not under it.
    expect(frame.min).toBeLessThan(-5);
  });

  it("expresses volume as a multiple of the stock's own normal day", () => {
    const frame = buildFrame(tiny, { period: "1W", metric: "volume", sector: "it" });
    expect(frame.rows).toHaveLength(1);
    expect(frame.rows[0].heights.at(-1)).toBe(4);
    expect(frame.rows[0].tones.at(-1)).toBeLessThan(0);
  });

  it("expresses market cap in lakh crore", () => {
    const frame = buildFrame(tiny, { period: "1W", metric: "cap", sector: "it" });
    expect(frame.rows[0].heights.at(-1)).toBeCloseTo((95 * 361) / 1e5);
  });

  it("uses weekly points for a year and ends on the last session", async () => {
    const sample = await sampleProvider.loadDataset(new Date());
    const points = timePoints(sample.dates, "1Y");
    expect(points.length).toBeGreaterThan(50);
    expect(points.length).toBeLessThan(56);
    expect(points.at(-1)!.to).toBe(sample.dates.length - 1);
    points.slice(1).forEach((point, i) => expect(point.from).toBe(points[i].to + 1));
  });

  it("picks readable axis levels", () => {
    expect(axisTicks(-10, 10)).toEqual([-10, -5, 0, 5, 10]);
    expect(axisTicks(-51, 99)).toEqual([-50, 0, 50]);
    expect(axisTicks(0, 18.7)).toEqual([0, 5, 10, 15]);
  });
});

describe("applyQuotes", () => {
  const board = (session: string, at: string) => ({
    status: "DELAYED" as const,
    fetchedAt: at,
    quotes: [{ symbol: "TCS", price: 97, open: 96, high: 99, low: 94, previousClose: 95, volume: 12, session, at }],
    indices: session === "2026-12-23" ? [{ id: "NIFTY 50" as const, value: 250, previousClose: 245, session, at }] : [],
  });

  it("replaces the last close when the quote is from the same session", () => {
    const next = applyQuotes(tiny, board("2026-12-23", "2026-12-23T10:30:00.000Z"));
    expect(next.dates).toHaveLength(7);
    expect(next.stocks[0].close.at(-1)).toBe(97);
    expect(next.stocks[1].close.at(-1)).toBe(110);
    expect(next.indices[0].close).toEqual([240, 241, 242, 243, 244, 245, 250]);
    expect(next.asOf).toBe("2026-12-23T10:30:00.000Z");
  });

  it("adds a session when the quote is newer, and ignores an older one", () => {
    const next = applyQuotes(tiny, board("2026-12-24", "2026-12-24T05:00:00.000Z"));
    expect(next.dates.at(-1)).toBe("2026-12-24");
    expect(next.stocks[1].close.at(-1)).toBe(110);
    expect(next.stocks[1].volume.at(-1)).toBe(0);
    // No index value came with it, and repeating the last close would look like a flat day.
    expect(next.indices).toEqual([]);
    expect(applyQuotes(tiny, board("2026-12-22", "2026-12-22T05:00:00.000Z"))).toBe(tiny);
  });

  it("never mixes fresh quotes into sample data", () => {
    const sample = { ...tiny, status: "SAMPLE" as const };
    expect(applyQuotes(sample, board("2026-12-24", "2026-12-24T05:00:00.000Z"))).toBe(sample);
  });
});

describe("sample data", () => {
  it("is complete, positive and labelled", async () => {
    const sample = await sampleProvider.loadDataset(new Date());
    expect(sample.status).toBe("SAMPLE");
    for (const stock of sample.stocks) {
      expect(stock.close).toHaveLength(sample.dates.length);
      expect(stock.close.every((price) => price > 0)).toBe(true);
    }
    const reliance = summarise(sample).find((stock) => stock.symbol === "RELIANCE")!;
    expect(reliance.price).toBe(1994.5);
    expect(reliance.dayChange).toBeCloseTo(-1.46, 1);
  });
});
