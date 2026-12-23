import { quotedSession, weekOf } from "./terrain";
import type { MarketDataset, QuoteBoard, StockHistory } from "./types";

export interface Candle {
  /** Trading session, or the last session of the week for weekly candles. */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** One candle per session, ending with the newest quote. Days without a trade are left out. */
export function dailyCandles(dataset: MarketDataset, stock: StockHistory, board: QuoteBoard | null): Candle[] {
  const candles: Candle[] = dataset.dates.flatMap((date, i) =>
    stock.volume[i] > 0
      ? {
          date,
          open: stock.open[i],
          high: stock.high[i],
          low: stock.low[i],
          close: stock.close[i],
          volume: stock.volume[i],
        }
      : [],
  );
  const session = quotedSession(dataset, board);
  const quote = session && board?.quotes.find((entry) => entry.symbol === stock.symbol && entry.session === session);
  if (quote) {
    if (candles.at(-1)?.date === session) candles.pop();
    const { open, high, low, price, volume } = quote;
    candles.push({ date: session, open, high, low, close: price, volume });
  }
  return candles;
}

/** Joins sessions that share a Monday-to-Sunday week. */
export function weeklyCandles(daily: Candle[]): Candle[] {
  const weeks: Candle[] = [];
  let current = -1;
  for (const candle of daily) {
    const week = weekOf(candle.date);
    const last = weeks[weeks.length - 1];
    if (week === current) {
      last.date = candle.date;
      last.high = Math.max(last.high, candle.high);
      last.low = Math.min(last.low, candle.low);
      last.close = candle.close;
      last.volume += candle.volume;
    } else {
      weeks.push({ ...candle });
      current = week;
    }
  }
  return weeks;
}

/** Average close of the last `length` candles; null until there are enough of them. */
export function movingAverage(candles: Candle[], length: number): (number | null)[] {
  let sum = 0;
  return candles.map((candle, i) => {
    sum += candle.close;
    if (i >= length) sum -= candles[i - length].close;
    return i >= length - 1 ? sum / length : null;
  });
}
