import { baseIndex, PERIODS, percentChange, type PeriodId } from "./terrain";
import type { DataStatus, MarketDataset, SectorId, StockSeries } from "./types";
import { findStock } from "./universe";

/** The compact per-stock view that pages render on the server. */
export interface StockSummary {
  symbol: string;
  name: string;
  sector: SectorId;
  price: number;
  /** Move over the last session. */
  dayChange: number;
  changes: Record<PeriodId, number>;
  volume: number;
  /** Estimated market cap in crore rupees. */
  capCr: number | null;
  yearHigh: number;
  yearLow: number;
  /** One close per week over the last year, for sparklines. */
  spark: number[];
}

export interface DataStamp {
  status: DataStatus;
  provider: string;
  sourceNote: string;
  asOf: string;
  fetchedAt: string;
}

export const stampOf = ({ status, provider, sourceNote, asOf, fetchedAt }: MarketDataset): DataStamp => ({
  status,
  provider,
  sourceNote,
  asOf,
  fetchedAt,
});

export function summarise(dataset: MarketDataset): StockSummary[] {
  return dataset.stocks.map((series) => summariseStock(dataset.dates, series));
}

export function summariseStock(dates: string[], series: StockSeries): StockSummary {
  const stock = findStock(series.symbol)!;
  const last = series.close.length - 1;
  const price = series.close[last];
  const yearStart = baseIndex(dates, "1Y");
  const year = series.close.slice(yearStart);
  return {
    symbol: stock.symbol,
    name: stock.name,
    sector: stock.sector,
    price,
    dayChange: percentChange(series.close[last - 1], price),
    changes: Object.fromEntries(
      PERIODS.map(({ id }) => [id, percentChange(series.close[baseIndex(dates, id)], price)]),
    ) as Record<PeriodId, number>,
    volume: series.volume[last],
    capCr: series.sharesCr === null ? null : series.sharesCr * price,
    yearHigh: Math.max(...year),
    yearLow: Math.min(...year),
    spark: year.filter((_, i) => (year.length - 1 - i) % 5 === 0),
  };
}
