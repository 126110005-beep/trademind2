import "server-only";
import { adjustBars, type DailyBar } from "../market/adjust";
import { readArchive } from "../market/archive";
import { toDailyBars } from "../market/nse-history";
import { getMarketHistory } from "../market/service";
import type { DataStatus, MarketHistory, StockHistory } from "../market/types";
import type { TestHistory, TestStock } from "./backtest";

export interface LongHistory extends TestHistory {
  status: DataStatus;
  asOf: string;
}

/** Read and adjusted once per server process: the file only changes with a new build. */
let archived: Promise<Map<string, DailyBar[]>> | undefined;
const older = () =>
  (archived ??= readArchive().then(
    (archive) =>
      new Map(Object.entries(archive?.stocks ?? {}).map(([symbol, stock]) => [symbol, adjustBars(toDailyBars(stock), stock.actions).bars])),
  ));

let latest: { of: MarketHistory; joined: LongHistory } | undefined;

/** Up to five years of prices: the archive from the last build, continued with the year every page uses. */
export async function getLongHistory(): Promise<LongHistory> {
  const recent = await getMarketHistory();
  // One second of tests can ask many times, and joining takes longer than testing.
  if (latest?.of.fetchedAt === recent.fetchedAt && latest.of.status === recent.status) return latest.joined;
  const archive = recent.status === "SAMPLE" ? new Map<string, DailyBar[]>() : await older();
  const stocks = recent.stocks.map((stock) => ({
    symbol: stock.symbol,
    bars: joinBars(archive.get(stock.symbol) ?? [], tradedBars(stock, recent.dates)),
  }));
  const dates = [...new Set(stocks.flatMap(({ bars }) => bars.map(({ date }) => date)))].sort();
  const position = new Map(dates.map((date, i) => [date, i]));
  const joined = {
    status: recent.status,
    asOf: recent.asOf,
    dates,
    stocks: stocks.filter(({ bars }) => bars.length > 0).map(({ symbol, bars }) => columns(symbol, bars, position)),
  };
  latest = { of: recent, joined };
  return joined;
}

const tradedBars = ({ open, high, low, close, volume }: StockHistory, dates: string[]): DailyBar[] =>
  dates.flatMap((date, i) =>
    volume[i] > 0 ? { date, open: open[i], high: high[i], low: low[i], close: close[i], volume: volume[i] } : [],
  );

/**
 * Continues the archive with the days since the last build. A split after that build has changed the newer prices
 * but not the archive, so the older ones are scaled until both agree on a day they share. That day is the last
 * but one: the very last may have been saved before its trading was over.
 */
export function joinBars(before: DailyBar[], after: DailyBar[]): DailyBar[] {
  const known = new Set(before.map(({ date }) => date));
  const shared = after.filter(({ date }) => known.has(date));
  const seam = shared.at(-2) ?? shared.at(-1);
  // Without a shared day there may be a hole in between, which rules would read as one day.
  if (!seam) return after;
  const old = before.find(({ date }) => date === seam.date)!;
  const price = seam.close / old.close;
  const volume = old.volume > 0 ? seam.volume / old.volume : 1;
  return [
    ...before
      .filter(({ date }) => date < seam.date)
      .map((bar) => ({
        date: bar.date,
        open: bar.open * price,
        high: bar.high * price,
        low: bar.low * price,
        close: bar.close * price,
        volume: bar.volume * volume,
      })),
    ...after.filter(({ date }) => date >= seam.date),
  ];
}

const columns = (symbol: string, bars: DailyBar[], position: Map<string, number>): TestStock => ({
  symbol,
  day: bars.map(({ date }) => position.get(date)!),
  open: bars.map(({ open }) => open),
  high: bars.map(({ high }) => high),
  low: bars.map(({ low }) => low),
  close: bars.map(({ close }) => close),
  volume: bars.map(({ volume }) => volume),
});
