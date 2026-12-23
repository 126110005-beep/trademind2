import type { Measure } from "./schema";

/** One stock's trading days, oldest first. Days without a trade are left out. */
export interface Bars {
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  volume: number[];
}

/** NaN until there are enough days. Comparing with NaN is never true, so a rule cannot fire too early. */
const empty = (length: number) => new Float64Array(length).fill(NaN);

/** Average of the last `days` values, today included. */
export function average(values: ArrayLike<number>, days: number): Float64Array {
  const result = empty(values.length);
  let sum = 0;
  let counted = 0;
  for (let i = 0; i < values.length; i += 1) {
    // Averages of averages start later, so the first values may be missing.
    if (Number.isNaN(values[i])) continue;
    sum += values[i];
    counted += 1;
    if (counted > days) sum -= values[i - days];
    if (counted >= days) result[i] = sum / days;
  }
  return result;
}

/** Starts from the plain average of the first `days` values, as charting programs do. */
export function weightedAverage(values: ArrayLike<number>, days: number): Float64Array {
  const result = empty(values.length);
  const weight = 2 / (days + 1);
  let sum = 0;
  let counted = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (Number.isNaN(values[i])) continue;
    counted += 1;
    if (counted <= days) sum += values[i];
    if (counted === days) result[i] = sum / days;
    if (counted > days) result[i] = result[i - 1] + weight * (values[i] - result[i - 1]);
  }
  return result;
}

/** Wilder's relative strength index. */
export function rsi(close: ArrayLike<number>, days: number): Float64Array {
  const result = empty(close.length);
  let up = 0;
  let down = 0;
  for (let i = 1; i < close.length; i += 1) {
    const move = close[i] - close[i - 1];
    if (i <= days) {
      up += Math.max(move, 0) / days;
      down += Math.max(-move, 0) / days;
    } else {
      up = (up * (days - 1) + Math.max(move, 0)) / days;
      down = (down * (days - 1) + Math.max(-move, 0)) / days;
    }
    // Without any movement neither side is stronger.
    if (i >= days) result[i] = up + down === 0 ? 50 : (100 * up) / (up + down);
  }
  return result;
}

/** Largest (or smallest) of the `days` values before today, today left out. */
function extreme(values: ArrayLike<number>, days: number, pick: (...values: number[]) => number): Float64Array {
  const result = empty(values.length);
  for (let i = days; i < values.length; i += 1) {
    let best = values[i - 1];
    for (let back = 2; back <= days; back += 1) best = pick(best, values[i - back]);
    result[i] = best;
  }
  return result;
}

function band(close: number[], days: number, side: 1 | -1): Float64Array {
  const middle = average(close, days);
  return middle.map((mean, i) => {
    if (Number.isNaN(mean)) return NaN;
    let squares = 0;
    for (let back = 0; back < days; back += 1) squares += (close[i - back] - mean) ** 2;
    return mean + side * 2 * Math.sqrt(squares / days);
  });
}

function macd(close: number[]): Float64Array {
  const slow = weightedAverage(close, 26);
  return weightedAverage(close, 12).map((fast, i) => fast - slow[i]);
}

/** The value of a measure at every close, using nothing that came later. */
export function measureValues(bars: Bars, { id, days = 0 }: Measure): ArrayLike<number> {
  const { close, high, low, volume } = bars;
  switch (id) {
    case "close":
      return close;
    case "average":
      return average(close, days);
    case "ema":
      return weightedAverage(close, days);
    case "highest":
      return extreme(high, days, Math.max);
    case "lowest":
      return extreme(low, days, Math.min);
    case "upper":
      return band(close, days, 1);
    case "lower":
      return band(close, days, -1);
    case "rsi":
      return rsi(close, days);
    case "change":
      return Float64Array.from(close, (price, i) => (i < days ? NaN : (price / close[i - days] - 1) * 100));
    case "macd":
      return macd(close);
    case "signal":
      return weightedAverage(macd(close), 9);
    case "volume":
      return volume;
    case "usual":
      return average(volume, days);
  }
}

/** Trading days a measure needs before it has a value, today included. */
export function daysNeeded({ id, days = 0 }: Measure): number {
  switch (id) {
    case "close":
    case "volume":
      return 1;
    case "highest":
    case "lowest":
    case "rsi":
    case "change":
      return days + 1;
    case "macd":
      return 26;
    case "signal":
      return 34;
    default:
      return days;
  }
}
