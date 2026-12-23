import type { StockSummary } from "./summary";
import { baseIndex, percentChange, PERIODS, type PeriodId } from "./terrain";
import type { IndexId, MarketDataset, SectorId } from "./types";
import { INDICES, SECTORS } from "./universe";

export interface IndexSummary {
  id: IndexId;
  name: string;
  note: string;
  value: number;
  dayChange: number;
  yearChange: number;
  /** One close per week over the last year. */
  spark: number[];
}

/** NSE's indices in display order. Empty for data that has none, such as the sample. */
export function summariseIndices(dataset: MarketDataset): IndexSummary[] {
  const start = baseIndex(dataset.dates, "1Y");
  return INDICES.flatMap(({ id, name, note }) => {
    const close = dataset.indices.find((series) => series.id === id)?.close;
    if (!close || close.length < 2) return [];
    const year = close.slice(start);
    const value = close[close.length - 1];
    return {
      id,
      name,
      note,
      value,
      dayChange: percentChange(close[close.length - 2], value),
      yearChange: percentChange(year[0], value),
      spark: year.filter((_, i) => (year.length - 1 - i) % 5 === 0),
    };
  });
}

export type Span = "1D" | PeriodId;
export const SPANS: { id: Span; label: string; name: string }[] = [{ id: "1D", label: "1D", name: "Last session" }, ...PERIODS];
export const moveOver = (stock: StockSummary, span: Span) => (span === "1D" ? stock.dayChange : stock.changes[span]);

/** The strongest and weakest stocks. Neither list ever holds a stock that moved the other way. */
export function movers(stocks: StockSummary[], span: Span, count: number) {
  const ranked = [...stocks].sort((a, b) => moveOver(b, span) - moveOver(a, span));
  return {
    up: ranked.filter((stock) => moveOver(stock, span) > 0).slice(0, count),
    down: ranked.reverse().filter((stock) => moveOver(stock, span) < 0).slice(0, count),
  };
}

export interface SectorMove {
  id: SectorId;
  name: string;
  /** Plain average of the tracked stocks, each counting the same. */
  change: number;
  stocks: StockSummary[];
}

export function sectorMoves(stocks: StockSummary[], span: Span): SectorMove[] {
  return SECTORS.map(({ id, name }) => {
    const members = stocks.filter((stock) => stock.sector === id);
    return { id, name, stocks: members, change: members.reduce((sum, stock) => sum + moveOver(stock, span), 0) / members.length };
  })
    .filter((sector) => sector.stocks.length > 0)
    .sort((a, b) => b.change - a.change);
}
