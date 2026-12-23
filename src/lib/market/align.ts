import { addDays, addMonths } from "./calendar";
import type { DailyBar } from "./adjust";
import type { IndexSeries, StockHistory } from "./types";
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
): StockHistory {
  const byDate = new Map(bars.map((bar) => [bar.date, bar]));
  let previous = bars.find((bar) => bar.date >= dates[0])?.close ?? 0;
  const series: StockHistory = {
    symbol,
    open: [],
    high: [],
    low: [],
    close: [],
    volume: [],
    sharesCr: estimateShares(bars, amfiCapCr),
    notes,
  };
  for (const date of dates) {
    const bar = byDate.get(date);
    if (bar) previous = bar.close;
    // No trade that day: the last close still stands and nothing changed hands.
    const { open, high, low, close } = bar ?? { open: previous, high: previous, low: previous, close: previous };
    series.open.push(round(open, 2));
    series.high.push(round(high, 2));
    series.low.push(round(low, 2));
    series.close.push(round(close, 2));
    series.volume.push(bar ? Math.round(bar.volume) : 0);
  }
  return series;
}

/** Lines an index up with the stocks' sessions. Null when it does not reach the last one, so old values never pass for new. */
export function alignIndex(id: IndexSeries["id"], bars: [date: string, close: number][], dates: string[]): IndexSeries | null {
  if (!bars.length || bars[bars.length - 1][0] < dates[dates.length - 1]) return null;
  const byDate = new Map(bars);
  let previous = bars.findLast(([date]) => date <= dates[0])?.[1] ?? bars[0][1];
  return { id, close: dates.map((date) => (previous = byDate.get(date) ?? previous)) };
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
