import { moveOver, sectorMoves, type Span } from "./overview";
import { summariseStock, type StockSummary } from "./summary";
import { axisTicks, baseIndex, supportsMetric, type SectorFilter } from "./terrain";
import type { MarketDataset, SectorId, StockMeta } from "./types";
import { findStock, SECTORS } from "./universe";

export const SIZES = [
  { id: "cap", label: "Market cap" },
  { id: "traded", label: "Value traded" },
] as const;
export type SizeId = (typeof SIZES)[number]["id"];

export const bubbleSizes = (dataset: MarketDataset) => SIZES.filter(({ id }) => id !== "cap" || supportsMetric(dataset, "cap"));

export interface Bubble {
  stock: StockMeta;
  price: number;
  /** Percentage move over the period: the bubble's height and colour. */
  change: number;
  /** Crore rupees: the bubble's area. */
  size: number;
  capCr: number | null;
  /** Closing price times shares traded, averaged over the sessions of the period, in crore rupees. */
  tradedCr: number;
}

export interface BubbleFrame {
  span: Span;
  size: SizeId;
  /** Session the changes are measured from. */
  since: string;
  /** Sectors keep the same order whatever the period, so each one stays in its place. */
  sectors: { id: SectorId; name: string; change: number; bubbles: Bubble[] }[];
  /** Every bubble, sector by sector, strongest first within each. */
  bubbles: Bubble[];
  /** Largest move in either direction. */
  reach: number;
  /** Labelled levels on the height axis, always including zero. */
  ticks: number[];
}

/** A move of this size over the period gets the full colour. */
const FULL_COLOUR: Record<Span, number> = { "1D": 3, "1W": 6, "1M": 10, "3M": 15, "6M": 20, "1Y": 30 };

/** -1 to 1: sign sets green or red, size sets how strong the colour is. */
export const bubbleTone = (change: number, span: Span) => Math.max(-1, Math.min(1, change / FULL_COLOUR[span]));

export function buildBubbles(
  dataset: MarketDataset,
  { span, size, sector }: { span: Span; size: SizeId; sector: SectorFilter },
): BubbleFrame {
  const last = dataset.dates.length - 1;
  const base = span === "1D" ? last - 1 : baseIndex(dataset.dates, span);

  const bubbles = new Map<string, Bubble>();
  const summaries: StockSummary[] = [];
  for (const series of dataset.stocks) {
    const stock = findStock(series.symbol);
    if (!stock || (sector !== "all" && stock.sector !== sector)) continue;
    const summary = summariseStock(dataset.dates, series);
    const tradedCr =
      series.close.slice(base + 1).reduce((sum, close, i) => sum + close * series.volume[base + 1 + i], 0) /
      (last - base) /
      1e7;
    const area = size === "cap" ? summary.capCr : tradedCr;
    if (!area) continue;
    summaries.push(summary);
    bubbles.set(stock.symbol, {
      stock,
      price: summary.price,
      change: moveOver(summary, span),
      size: area,
      capCr: summary.capCr,
      tradedCr,
    });
  }

  const moves = sectorMoves(summaries, span);
  const sectors = SECTORS.flatMap(({ id, name }) => {
    const move = moves.find((entry) => entry.id === id);
    if (!move) return [];
    const members = move.stocks.map(({ symbol }) => bubbles.get(symbol)!);
    return { id, name, change: move.change, bubbles: members.sort((a, b) => b.change - a.change) };
  });
  const all = sectors.flatMap((entry) => entry.bubbles);
  const changes = all.map(({ change }) => change);
  const low = Math.min(...changes, 0);
  const high = Math.max(...changes, 0);
  return {
    span,
    size,
    since: dataset.dates[base],
    sectors,
    bubbles: all,
    reach: Math.max(high, -low, 0.01),
    ticks: high - low > 0.01 ? axisTicks(low, high, 6) : [0],
  };
}
