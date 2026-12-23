import type { SectorId, StockMeta } from "./types";

export const SECTORS: { id: SectorId; name: string }[] = [
  { id: "bank", name: "Banks" },
  { id: "it", name: "IT" },
  { id: "pharma", name: "Pharma" },
  { id: "auto", name: "Auto" },
  { id: "energy", name: "Energy" },
  { id: "fmcg", name: "FMCG" },
  { id: "metal", name: "Metals" },
  { id: "realty", name: "Realty" },
];

/** The half-year whose average market cap AMFI published. Update with the figures below. */
export const AMFI_WINDOW = { from: "2026-01-01", to: "2026-06-30", label: "January to June 2026" };

/*
 * Six large listed companies per sector. Market caps are AMFI's six-month average to 30 June 2026:
 * https://portal.amfiindia.com/spages/AverageMarketCapitalization30Jun2026.xlsx
 */
const table: Record<SectorId, [symbol: string, name: string, amfiCapCr: number][]> = {
  bank: [
    ["HDFCBANK", "HDFC Bank", 1286453],
    ["ICICIBANK", "ICICI Bank", 948444],
    ["SBIN", "State Bank of India", 975714],
    ["AXISBANK", "Axis Bank", 405168],
    ["KOTAKBANK", "Kotak Mahindra Bank", 394001],
    ["BANKBARODA", "Bank of Baroda", 146182],
  ],
  it: [
    ["TCS", "Tata Consultancy Services", 934782],
    ["INFY", "Infosys", 536258],
    ["HCLTECH", "HCL Technologies", 371546],
    ["WIPRO", "Wipro", 219094],
    ["TECHM", "Tech Mahindra", 145630],
    ["LTM", "LTM (formerly LTIMindtree)", 138927],
  ],
  pharma: [
    ["SUNPHARMA", "Sun Pharmaceutical", 421557],
    ["DIVISLAB", "Divi's Laboratories", 169325],
    ["TORNTPHARM", "Torrent Pharmaceuticals", 143557],
    ["CIPLA", "Cipla", 108565],
    ["DRREDDY", "Dr. Reddy's Laboratories", 105965],
    ["LUPIN", "Lupin", 103590],
  ],
  auto: [
    ["MARUTI", "Maruti Suzuki", 440749],
    ["M&M", "Mahindra & Mahindra", 406923],
    ["BAJAJ-AUTO", "Bajaj Auto", 272661],
    ["EICHERMOT", "Eicher Motors", 199681],
    ["TVSMOTOR", "TVS Motor", 170886],
    ["TMPV", "Tata Motors Passenger Vehicles", 131044],
  ],
  energy: [
    ["RELIANCE", "Reliance Industries", 1873287],
    ["NTPC", "NTPC", 360546],
    ["ONGC", "Oil & Natural Gas Corp.", 338168],
    ["COALINDIA", "Coal India", 274227],
    ["POWERGRID", "Power Grid Corp.", 271275],
    ["IOC", "Indian Oil Corp.", 215441],
  ],
  fmcg: [
    ["HINDUNILVR", "Hindustan Unilever", 529073],
    ["ITC", "ITC", 386419],
    ["NESTLEIND", "Nestlé India", 256388],
    ["BRITANNIA", "Britannia Industries", 136329],
    ["GODREJCP", "Godrej Consumer Products", 112832],
    ["TATACONSUM", "Tata Consumer Products", 112652],
  ],
  metal: [
    ["JSWSTEEL", "JSW Steel", 300886],
    ["HINDZINC", "Hindustan Zinc", 252528],
    ["TATASTEEL", "Tata Steel", 250563],
    ["HINDALCO", "Hindalco Industries", 221153],
    ["VEDL", "Vedanta", 122260],
    ["JINDALSTEL", "Jindal Steel", 119288],
  ],
  realty: [
    ["DLF", "DLF", 149059],
    ["LODHA", "Lodha Developers", 92580],
    ["PHOENIXLTD", "Phoenix Mills", 62294],
    ["PRESTIGE", "Prestige Estates", 60903],
    ["OBEROIRLTY", "Oberoi Realty", 58172],
    ["GODREJPROP", "Godrej Properties", 52518],
  ],
};

export const UNIVERSE: StockMeta[] = SECTORS.flatMap(({ id }) =>
  table[id].map(([symbol, name, amfiCapCr]) => ({ symbol, name, sector: id, amfiCapCr })),
);

const bySymbol = new Map(UNIVERSE.map((stock) => [stock.symbol, stock]));

export function findStock(symbol: string): StockMeta | undefined {
  return bySymbol.get(symbol.toUpperCase());
}

export function sectorName(id: SectorId): string {
  return SECTORS.find((sector) => sector.id === id)?.name ?? id;
}

export function isSectorId(value: string | null | undefined): value is SectorId {
  return SECTORS.some((sector) => sector.id === value);
}

export function stockPath(symbol: string): string {
  return `/stocks/${encodeURIComponent(symbol)}`;
}
