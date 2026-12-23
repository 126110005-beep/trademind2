import { describe, expect, it } from "vitest";
import { addMonths, historyLifetime, isMarketOpen, istClock, istToIso, quoteLifetime } from "@/lib/market/calendar";

const ist = (text: string) => new Date(`${text}+05:30`);

describe("market calendar", () => {
  it("reads the clock in India whatever the server time zone", () => {
    expect(istClock(new Date("2026-12-23T20:00:00Z"))).toMatchObject({ date: "2026-12-24", minute: 90 });
    expect(istToIso("2026-12-23", "16:00:27")).toBe("2026-12-23T10:30:27.000Z");
  });

  it("knows regular trading hours", () => {
    expect(isMarketOpen(ist("2026-12-23T09:14:00"))).toBe(false);
    expect(isMarketOpen(ist("2026-12-23T09:15:00"))).toBe(true);
    expect(isMarketOpen(ist("2026-12-23T15:31:00"))).toBe(false);
    expect(isMarketOpen(ist("2026-12-26T11:00:00"))).toBe(false);
  });

  it("clamps month arithmetic to real dates", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -12)).toBe("2025-01-15");
  });

  it("refreshes history after the evening file and skips the weekend", () => {
    // Wednesday noon: wait for 19:00 the same day.
    expect(historyLifetime(ist("2026-12-23T12:00:00"), "2026-12-22")).toBe(7 * 3600);
    // Wednesday 20:00 without Wednesday's file: look again in two hours.
    expect(historyLifetime(ist("2026-12-23T20:00:00"), "2026-12-22")).toBe(2 * 3600);
    // Friday 20:00 with Friday's file: next check is Monday 19:00.
    expect(historyLifetime(ist("2026-12-18T20:00:00"), "2026-12-18")).toBe(71 * 3600);
  });

  it("refreshes quotes often only while prices can move", () => {
    expect(quoteLifetime(ist("2026-12-23T11:00:00"))).toBe(120);
    expect(quoteLifetime(ist("2026-12-23T22:15:00"))).toBe(11 * 3600);
  });
});
