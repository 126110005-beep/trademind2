import { describe, expect, it } from "vitest";
import { adjustBars, type DailyBar } from "@/lib/market/adjust";

const bar = (date: string, open: number, close: number, volume = 100): DailyBar => ({
  date,
  open,
  high: Math.max(open, close) + 10,
  low: Math.min(open, close) - 10,
  close,
  volume,
});

describe("adjustBars", () => {
  it("scales prices and volume before a split", () => {
    const { bars, notes } = adjustBars(
      [bar("2026-01-01", 1000, 1000), bar("2026-01-02", 100, 102)],
      [{ exDate: "2026-01-02", actionType: "SPLIT", purpose: "Split 10 to 1", adjustmentFactor: 0.1 }],
    );
    expect(bars[0]).toMatchObject({ open: 100, high: 101, low: 99, close: 100, volume: 1000 });
    expect(bars[1]).toMatchObject({ close: 102, volume: 100 });
    expect(notes).toHaveLength(1);
  });

  it("treats a demerger reset as a price reset, not a crash", () => {
    // Vedanta, 30 April 2026: NSE lists the demerger with a factor of 1.
    const { bars, notes } = adjustBars(
      [bar("2026-04-29", 745, 773.6), bar("2026-04-30", 289.5, 271.55)],
      [{ exDate: "2026-04-30", actionType: "OTHER", purpose: "Demerger", adjustmentFactor: 1 }],
    );
    expect(bars[0].close).toBeCloseTo(289.5);
    expect(bars[0].volume).toBe(100);
    expect(notes[0]).toContain("Demerger on 30 Apr 2026");
    expect(notes[0]).toContain("₹773.60 to ₹289.50");
  });

  it("adjusts a small demerger that NSE lists, but no other small fall", () => {
    // ITC, 6 January 2025: the hotels were a small part of the price.
    const prices = [bar("2025-01-03", 480, 481.6), bar("2025-01-06", 455.6, 449.8)];
    const action = { exDate: "2025-01-06", actionType: "OTHER", purpose: "Scheme Of Arrangement", adjustmentFactor: 1 };
    const { bars, notes } = adjustBars(prices, [action]);
    expect(bars[0].close).toBeCloseTo(455.6);
    expect(notes[0]).toContain("Demerger on 6 Jan 2025");
    expect(adjustBars(prices, []).bars[0].close).toBe(481.6);
    // A day that opens higher has nothing to correct.
    expect(adjustBars([bar("2025-01-03", 440, 440), prices[1]], [action]).bars[0].close).toBe(440);
  });

  it("ignores a bonus in something other than the share", () => {
    // TVS Motor, 25 August 2025: NSE lists a factor for preference shares, but the share did not change.
    const { bars, notes } = adjustBars(
      [bar("2025-08-22", 3280, 3294.6), bar("2025-08-25", 3310, 3300)],
      [{ exDate: "2025-08-25", actionType: "BONUS", purpose: "Scheme Of Arrangement - Bonus Ncrps 4:1", adjustmentFactor: 0.2 }],
    );
    expect(bars[0]).toMatchObject({ close: 3294.6, volume: 100 });
    expect(notes).toHaveLength(0);
  });

  it("keeps a rise that took place while prices were missing", () => {
    // NTPC, August 2023 to March 2024: NSE's server only had the prices of its bonds.
    const { bars, notes } = adjustBars([bar("2023-08-28", 217, 217.9), bar("2024-03-14", 321.05, 318)], []);
    expect(bars[0].close).toBe(217.9);
    expect(notes).toHaveLength(0);
    expect(adjustBars([bar("2024-03-13", 217, 217.9), bar("2024-03-14", 321.05, 318)], []).notes[0]).toContain("Price reset");
  });

  it("finds a demerger on a day without a price", () => {
    const { bars } = adjustBars(
      [bar("2025-01-03", 480, 481.6), bar("2025-01-07", 455.6, 449.8)],
      [{ exDate: "2025-01-06", actionType: "OTHER", purpose: "Demerger", adjustmentFactor: 1 }],
    );
    expect(bars[0].close).toBeCloseTo(455.6);
  });

  it("leaves dividends and genuine bad days alone", () => {
    const { bars, notes } = adjustBars(
      [bar("2026-01-01", 100, 100), bar("2026-01-02", 89, 85)],
      [{ exDate: "2026-01-02", actionType: "DIVIDEND", purpose: "Dividend", adjustmentFactor: 1 }],
    );
    expect(bars[0].close).toBe(100);
    expect(notes).toHaveLength(0);
  });
});
