import { addDays, addMonths } from "./calendar";
import type { MarketDataset, QuoteBoard, SectorId, StockMeta, StockSeries } from "./types";
import { findStock, SECTORS } from "./universe";

export const PERIODS = [
  { id: "1W", label: "1W", name: "1 week" },
  { id: "1M", label: "1M", name: "1 month" },
  { id: "3M", label: "3M", name: "3 months" },
  { id: "6M", label: "6M", name: "6 months" },
  { id: "1Y", label: "1Y", name: "1 year" },
] as const;
export type PeriodId = (typeof PERIODS)[number]["id"];

export const METRICS = [
  { id: "change", label: "% change" },
  { id: "volume", label: "Volume" },
  { id: "cap", label: "Market cap" },
] as const;
export type MetricId = (typeof METRICS)[number]["id"];

export type SectorFilter = SectorId | "all";

/** One position on the time axis. Weekly points cover several sessions; daily points cover one. */
export interface TimePoint {
  /** Last session in the point. */
  date: string;
  /** First and last index into MarketDataset.dates. */
  from: number;
  to: number;
}

export interface TerrainRow {
  stock: StockMeta;
  /** Price at each time point. */
  prices: number[];
  /** Percentage move since the start of the period at each time point. */
  changes: number[];
  /** Average shares traded per session at each time point. */
  volumes: number[];
  /** Value of the selected metric at each time point: this is the ridge's height. */
  heights: number[];
  /** -1 to 1 at each time point: sign sets green or red, size sets how strong the colour is. */
  tones: number[];
}

export interface TerrainFrame {
  period: PeriodId;
  metric: MetricId;
  points: TimePoint[];
  /** Ranked by the metric at the latest point, highest first, with sectors kept together. */
  rows: TerrainRow[];
  /** Sectors in display order with their average move over the period. */
  sectors: { id: SectorId; name: string; change: number; rows: number }[];
  /** Value at the floor of the scene. Below zero when something fell, so losses stay above ground. */
  min: number;
  /** Highest value, at the full height of the scene. */
  max: number;
  /** Labelled levels on the height axis. */
  ticks: number[];
}

/** Index of the session a period is measured from: the last one on or before its start date. */
export function baseIndex(dates: string[], period: PeriodId): number {
  const last = dates.at(-1);
  if (!last) return 0;
  const start =
    period === "1W" ? addDays(last, -7) : addMonths(last, -{ "1M": 1, "3M": 3, "6M": 6, "1Y": 12 }[period]);
  let index = 0;
  while (index + 1 < dates.length && dates[index + 1] <= start) index += 1;
  return index;
}

/** Daily points up to six months, weekly points for a year. */
export function timePoints(dates: string[], period: PeriodId): TimePoint[] {
  const base = baseIndex(dates, period);
  if (period !== "1Y") {
    return dates.slice(base).map((date, i) => ({ date, from: base + i, to: base + i }));
  }
  const points: TimePoint[] = [{ date: dates[base], from: base, to: base }];
  for (let i = base + 1; i < dates.length; i += 1) {
    const current = points[points.length - 1];
    if (points.length > 1 && weekOf(dates[i]) === weekOf(current.date)) {
      current.date = dates[i];
      current.to = i;
    } else {
      points.push({ date: dates[i], from: i, to: i });
    }
  }
  return points;
}

/** Weeks since a Monday, so Monday to Sunday share a number. */
export function weekOf(date: string): number {
  return Math.floor((Date.parse(`${date}T00:00:00Z`) / 86_400_000 + 3) / 7);
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function percentChange(from: number, to: number): number {
  return from > 0 ? (to / from - 1) * 100 : 0;
}

export function supportsMetric(dataset: MarketDataset, metric: MetricId): boolean {
  return metric !== "cap" || dataset.stocks.some((stock) => stock.sharesCr !== null);
}

export function buildFrame(
  dataset: MarketDataset,
  options: { period: PeriodId; metric: MetricId; sector: SectorFilter },
): TerrainFrame {
  const { period, metric, sector } = options;
  const points = timePoints(dataset.dates, period);
  const rows = dataset.stocks
    .filter((series) => {
      const stock = findStock(series.symbol);
      return stock && (sector === "all" || stock.sector === sector) && (metric !== "cap" || series.sharesCr);
    })
    .map((series) => buildRow(series, points, metric));

  const last = points.length - 1;
  const sectors = SECTORS.map(({ id, name }) => ({ id, name, members: rows.filter((row) => row.stock.sector === id) }))
    .filter(({ members }) => members.length > 0)
    .map(({ members, ...rest }) => ({
      ...rest,
      members: members.sort((a, b) => b.heights[last] - a.heights[last]),
      change: mean(members.map((row) => row.changes[last])),
      rank: mean(members.map((row) => row.heights[last])),
    }))
    .sort((a, b) => b.rank - a.rank);

  const ordered = sectors.flatMap(({ members }) => members);
  const heights = ordered.flatMap((row) => row.heights);
  const max = Math.max(...heights, 1e-6);
  const lowest = Math.min(...heights, 0);
  // A price change starts at zero, so the floor sits a little lower to leave every ridge visible.
  const min = metric === "change" ? lowest - (max - lowest) * 0.06 : 0;
  return {
    period,
    metric,
    points,
    rows: ordered,
    sectors: sectors.map(({ id, name, change, members }) => ({ id, name, change, rows: members.length })),
    min,
    max,
    ticks: axisTicks(min, max),
  };
}

function buildRow(series: StockSeries, points: TimePoint[], metric: MetricId): TerrainRow {
  const stock = findStock(series.symbol)!;
  const start = series.close[points[0].to];
  const prices = points.map((point) => series.close[point.to]);
  const changes = prices.map((price) => percentChange(start, price));
  const volumes = points.map((point) => mean(series.volume.slice(point.from, point.to + 1)));
  const usual = usualVolume(series);

  const heights =
    metric === "change"
      ? changes
      : metric === "volume"
        ? volumes.map((volume) => (usual > 0 ? volume / usual : 0))
        : prices.map((price) => (price * (series.sharesCr ?? 0)) / 1e5);

  // Volume is coloured by that point's own price move; the other views by the move since the start.
  const tones =
    metric === "volume"
      ? prices.map((price, i) => tone(percentChange(series.close[Math.max(points[i].from - 1, 0)], price), 3))
      : changes.map((change) => tone(change, metric === "cap" ? 20 : 25));

  return { stock, prices, changes, volumes, heights, tones };
}

const tone = (change: number, full: number) => Math.max(-1, Math.min(1, change / full));

/** Median session volume over the loaded year: what a normal day looks like for this stock. */
export function usualVolume(series: StockSeries): number {
  const traded = series.volume.filter((volume) => volume > 0).sort((a, b) => a - b);
  return traded.length ? traded[Math.floor(traded.length / 2)] : 0;
}

/** Round levels between the floor and the peak, at most `most` steps apart. */
export function axisTicks(min: number, max: number, most = 4): number[] {
  const rough = (max - min) / most;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * magnitude).find((candidate) => candidate >= rough)!;
  const ticks: number[] = [];
  for (let i = Math.ceil(min / step); i * step <= max * 1.001; i += 1) ticks.push(Number((i * step).toPrecision(6)) + 0);
  return ticks;
}

/** Lays the newest snapshot over the daily history so the last point is as fresh as the source allows. */
export function applyQuotes(dataset: MarketDataset, board: QuoteBoard | null): MarketDataset {
  const session = quotedSession(dataset, board);
  if (!board || !session) return dataset;

  const last = dataset.dates.length - 1;
  const isNewSession = session > dataset.dates[last];
  const put = (values: number[], value: number) => (isNewSession ? [...values, value] : [...values.slice(0, -1), value]);
  const stocks = new Map(board.quotes.filter((quote) => quote.session === session).map((quote) => [quote.symbol, quote]));
  const indices = new Map(board.indices.filter((quote) => quote.session === session).map((quote) => [quote.id, quote]));
  const asOf = board.quotes.reduce((latest, quote) => (quote.at > latest ? quote.at : latest), dataset.asOf);

  return {
    ...dataset,
    asOf,
    fetchedAt: board.fetchedAt > dataset.fetchedAt ? board.fetchedAt : dataset.fetchedAt,
    dates: isNewSession ? [...dataset.dates, session] : dataset.dates,
    stocks: dataset.stocks.map((series) => {
      const quote = stocks.get(series.symbol);
      return {
        ...series,
        close: put(series.close, quote?.price ?? series.close[last]),
        volume: put(series.volume, quote?.volume ?? (isNewSession ? 0 : series.volume[last])),
      };
    }),
    // An index without a value for the new session is left out: repeating its last close would read as "no change".
    indices: dataset.indices.flatMap((series) => {
      const quote = indices.get(series.id);
      if (!quote) return isNewSession ? [] : series;
      return { ...series, close: put(series.close, quote.value) };
    }),
  };
}

/** The session the quotes belong to, or null when they add nothing to the dataset. */
export function quotedSession(dataset: Pick<MarketDataset, "status" | "dates">, board: QuoteBoard | null): string | null {
  if (!board || dataset.status === "SAMPLE" || board.quotes.length === 0) return null;
  const session = board.quotes.reduce((latest, quote) => (quote.session > latest ? quote.session : latest), "");
  return session < dataset.dates[dataset.dates.length - 1] ? null : session;
}
