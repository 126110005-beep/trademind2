import { addDays, addMonths } from "./calendar";
import type { DailyBar } from "./adjust";
import type { StockSeries } from "./types";
import { AMFI_WINDOW } from "./universe";

/** Keeps a little over a year so the one-year move always has a starting close. */
export function trimDates(dates: string[]): string[] {
  const last = dates.at(-1);
  if (!last) return [];
  const cutoff = addDays(addMonths(last, -12), -10);
  return dates.filter((date) => date >= cutoff);
}

export function alignSeries(
  symbol: string,
  bars: DailyBar[],
  dates: string[],
  notes: string[],
  amfiCapCr: number | null,
): StockSeries {
  const byDate = new Map(bars.map((bar) => [bar.date, bar]));
  let previous = bars.find((bar) => bar.date >= dates[0])?.close ?? 0;
  const close: number[] = [];
  const volume: number[] = [];
  for (const date of dates) {
    const bar = byDate.get(date);
    if (bar) previous = bar.close;
    // No trade that day: the last close still stands and nothing changed hands.
    close.push(round(previous, 2));
    volume.push(bar ? Math.round(bar.volume) : 0);
  }
  return { symbol, close, volume, sharesCr: estimateShares(bars, amfiCapCr), notes };
}

/** AMFI's average cap over a half-year, divided by the average close in the same half-year. */
export function estimateShares(bars: DailyBar[], amfiCapCr: number | null): number | null {
  if (!amfiCapCr) return null;
  const inWindow = bars.filter((bar) => bar.date >= AMFI_WINDOW.from && bar.date <= AMFI_WINDOW.to);
  // Too few sessions in the window would make the average meaningless.
  if (inWindow.length < 60) return null;
  const mean = inWindow.reduce((sum, bar) => sum + bar.close, 0) / inWindow.length;
  return mean > 0 ? round(amfiCapCr / mean, 3) : null;
}

export function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
