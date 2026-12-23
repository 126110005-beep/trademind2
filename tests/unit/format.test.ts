import { describe, expect, it } from "vitest";
import { formatCap, formatDate, formatPercent, formatPrice, formatTimestamp, formatVolume } from "@/lib/format";

describe("formatting", () => {
  it("uses Indian grouping and units", () => {
    expect(formatPrice(1234567.5)).toBe("₹12,34,567.50");
    expect(formatVolume(6463204)).toBe("64.63 lakh");
    expect(formatVolume(73870853)).toBe("7.39 crore");
    expect(formatCap(1873287)).toBe("₹18.73 lakh cr");
    expect(formatCap(52518)).toBe("₹52,518 cr");
  });
  it("signs percentages and never shows a negative zero", () => {
    expect(formatPercent(1.234)).toBe("+1.23%");
    expect(formatPercent(-1.234)).toBe("\u22121.23%");
    expect(formatPercent(-0.001)).toBe("0.00%");
  });
  it("shows India time", () => {
    expect(formatTimestamp("2026-12-23T10:30:27.000Z")).toBe("23 Dec 2026, 16:00 IST");
    expect(formatDate("2026-09-05")).toBe("5 Sep 2026");
  });
});
