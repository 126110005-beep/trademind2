/** LIVE is reserved for a real-time feed. No free NSE source offers one, so it is never used today. */
export type DataStatus = "LIVE" | "DELAYED" | "SAMPLE";

export type SectorId = "bank" | "it" | "pharma" | "auto" | "energy" | "fmcg" | "metal" | "realty";

export interface StockMeta {
  symbol: string;
  name: string;
  sector: SectorId;
  /** AMFI six-month average market cap to 30 June 2026, in crore rupees. */
  amfiCapCr: number;
  /** Set when the stock traded under another symbol, up to and including `until`. */
  formerly?: { symbol: string; until: string };
}

export interface StockSeries {
  symbol: string;
  /** Closing prices aligned to MarketDataset.dates, adjusted for splits, bonuses and demergers. */
  close: number[];
  /** Shares traded, aligned to MarketDataset.dates and adjusted the same way. */
  volume: number[];
  /** Estimated shares outstanding in crore, or null when it cannot be estimated. */
  sharesCr: number | null;
  /** Human-readable caveats, such as a demerger adjustment. */
  notes: string[];
}

/** A stock with everything needed to draw candles. Kept on the server; pages get the lighter StockSeries. */
export interface StockHistory extends StockSeries {
  open: number[];
  high: number[];
  low: number[];
}

export type IndexId = "NIFTY 50" | "NIFTY BANK" | "NIFTY IT" | "NIFTY MIDCAP 100" | "INDIA VIX";

export interface IndexSeries {
  id: IndexId;
  /** Closing values aligned to MarketDataset.dates. */
  close: number[];
}

export interface MarketDataset {
  status: DataStatus;
  provider: string;
  /** Plain description of where the prices came from. */
  sourceNote: string;
  /** Moment the newest price refers to, ISO 8601. */
  asOf: string;
  /** Moment this server fetched the data, ISO 8601. */
  fetchedAt: string;
  /** Trading sessions, ascending, YYYY-MM-DD. */
  dates: string[];
  stocks: StockSeries[];
  /** Empty when the provider has no index values, as with the bundled sample. */
  indices: IndexSeries[];
  /** Symbols the provider could not return. */
  missing: string[];
}

export interface MarketHistory extends MarketDataset {
  stocks: StockHistory[];
}

export interface Quote {
  symbol: string;
  price: number;
  open: number;
  high: number;
  low: number;
  previousClose: number;
  volume: number;
  /** Trading session the quote belongs to, YYYY-MM-DD. */
  session: string;
  /** Moment of the quote, ISO 8601. */
  at: string;
}

export interface IndexQuote {
  id: IndexId;
  value: number;
  previousClose: number;
  session: string;
  at: string;
}

export interface QuoteBoard {
  status: DataStatus;
  fetchedAt: string;
  quotes: Quote[];
  indices: IndexQuote[];
}

export interface MarketDataProvider {
  id: string;
  label: string;
  /**
   * Daily history for the tracked universe, long enough to measure a one-year move.
   * `savedOnly` answers from what is already on disk, without asking the source.
   */
  loadDataset(now: Date, options?: { savedOnly?: boolean }): Promise<MarketHistory>;
  /** Latest snapshot, or null when the provider has nothing newer than its history. */
  loadQuotes(now: Date): Promise<QuoteBoard | null>;
}
