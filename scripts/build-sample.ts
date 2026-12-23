/**
 * Rebuilds src/data/sample-nse-2021.json from the CC0 Kaggle dataset
 * "NIFTY-50 Stock Market Data (2000 - 2021)" by Rohan Rao:
 * https://www.kaggle.com/datasets/rohanrao/nifty50-stock-market-data
 *
 * Usage: npm run data:sample -- <folder containing the CSV files>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { adjustBars, type DailyBar } from "../src/lib/market/adjust";
import { alignSeries, trimDates } from "../src/lib/market/align";
import { UNIVERSE } from "../src/lib/market/universe";

const folder = process.argv[2];
if (!folder) throw new Error("Pass the folder that holds the CSV files.");

// The dataset has no ampersands in file names, and its SPLIT is not listed anywhere, so state it here.
const fileNames: Record<string, string> = { "M&M": "MM" };
const splits: Record<string, { exDate: string; purpose: string; adjustmentFactor: number }[]> = {
  EICHERMOT: [
    { exDate: "2020-08-24", purpose: "Face value split from ₹10 to ₹1", adjustmentFactor: 0.1 },
  ],
};

const loaded = UNIVERSE.flatMap((stock) => {
  const file = path.join(folder, `${fileNames[stock.symbol] ?? stock.symbol}.csv`);
  if (!existsSync(file)) return [];
  const [header, ...lines] = readFileSync(file, "utf8").trim().split("\n");
  const columns = header.split(",");
  const at = (name: string) => columns.indexOf(name);
  const raw: DailyBar[] = lines
    .map((line) => line.split(","))
    .filter((cells) => cells[at("Date")] >= "2020-04-01" && cells[at("Series")] === "EQ")
    .map((cells) => ({
      date: cells[at("Date")],
      open: Number(cells[at("Open")]),
      high: Number(cells[at("High")]),
      low: Number(cells[at("Low")]),
      close: Number(cells[at("Close")]),
      volume: Number(cells[at("Volume")]),
    }));
  const actions = (splits[stock.symbol] ?? []).map((split) => ({ actionType: "SPLIT", ...split }));
  return [{ stock, ...adjustBars(raw, actions) }];
});

const dates = trimDates([...new Set(loaded.flatMap(({ bars }) => bars.map((bar) => bar.date)))].sort());
const stocks = loaded.map(({ stock, bars, notes }) => {
  const { sharesCr, ...series } = alignSeries(stock.symbol, bars, dates, notes, null);
  void sharesCr;
  return series;
});

writeFileSync("src/data/sample-nse-2021.json", `${JSON.stringify({ dates, stocks })}\n`);
console.log(`${stocks.length} stocks, ${dates.length} sessions, ${dates[0]} to ${dates.at(-1)}`);
for (const { symbol, notes } of stocks) if (notes.length) console.log(symbol, notes);
