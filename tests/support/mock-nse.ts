/**
 * Test double for NSE's MCP servers. It answers with the same shapes as the real ones.
 *
 * Prices are generated unless EOD_DIR points at a folder of real daily CSVs
 * (Date,Open,High,Low,Close,Volume). Never point a deployed app at this.
 *
 * Run it as a server with: npx tsx tests/support/mock-nse.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** NSE's own server also starts in the autumn of 2021. */
const START = "2021-09-01";
const END = "2026-12-23";
const DAY = 86_400_000;

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

function generated(symbol: string): Bar[] {
  let seed = [...symbol].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) >>> 0;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let price = 200 + random() * 3000;
  const drift = (random() - 0.5) * 0.003;
  const bars = earlier(symbol, price);
  for (let time = Date.parse("2025-06-02"); time <= Date.parse(END); time += DAY) {
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const open = price;
    price *= 1 + drift + (random() - 0.5) * 0.03;
    const [top, bottom] = [Math.max(open, price), Math.min(open, price)];
    bars.push({
      date: iso(time),
      open: Number(open.toFixed(2)),
      high: Number((top * (1 + random() * 0.01)).toFixed(2)),
      low: Number((bottom * (1 - random() * 0.01)).toFixed(2)),
      close: Number(price.toFixed(2)),
      volume: Math.round(1e6 * (0.5 + random())),
    });
  }
  return bars;
}

/** The years before, walked backwards from the price they have to end on. */
function earlier(symbol: string, last: number): Bar[] {
  let seed = [...symbol].reduce((sum, char) => sum * 33 + char.charCodeAt(0), 11) >>> 0;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const bars: Bar[] = [];
  let close = last;
  for (let time = Date.parse("2025-06-01"); time >= Date.parse(START); time -= DAY) {
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    // Slow swings on top of the noise, so that trend rules find something to follow.
    const open = close / (1 + 0.004 * Math.sin(time / DAY / 35 + symbol.length) + (random() - 0.49) * 0.028);
    bars.push({
      date: iso(time),
      open: Number(open.toFixed(2)),
      high: Number((Math.max(open, close) * (1 + random() * 0.01)).toFixed(2)),
      low: Number((Math.min(open, close) * (1 - random() * 0.01)).toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Math.round(1e6 * (0.5 + random())),
    });
    close = open;
  }
  return bars.reverse();
}

/** Tata Motors changed its symbol, and NSE files each price under the symbol of the day. */
const RENAMED = { from: "TATAMOTORS", to: "TMPV", on: "2025-10-24" };

function fromCsv(folder: string, symbol: string): Bar[] {
  const file = path.join(folder, `${symbol.toLowerCase()}.csv`);
  if (!existsSync(file)) return generated(symbol);
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(","))
    .filter((cells) => cells[0] >= "2025-06-01")
    .map(([date, open, high, low, close, volume]) => ({
      date,
      open: +open,
      high: +high,
      low: +low,
      close: +close,
      volume: +volume,
    }));
}

const memory = new Map<string, Bar[]>();
function barsFor(symbol: string): Bar[] {
  let bars = memory.get(symbol);
  if (!bars) {
    if (symbol === RENAMED.from) bars = barsFor(RENAMED.to);
    else bars = process.env.EOD_DIR ? fromCsv(process.env.EOD_DIR, symbol) : generated(symbol);
    memory.set(symbol, bars);
  }
  return bars;
}

export interface MockOptions {
  /** Symbols NSE does not know. */
  unknown?: string[];
  /** Newest session. */
  end?: string;
  /** Stocks split two for one, with the first day after the split. */
  splits?: Record<string, string>;
  /** Stocks that lost a part of their business, with the day and the share of the price that stayed. */
  demergers?: Record<string, { on: string; keeps: number }>;
  /** Days on which NSE's server has a bond of the company instead of its share, first and last included. */
  bonds?: Record<string, [from: string, to: string][]>;
  /** Stocks that joined the exchange later, with their first day. */
  listed?: Record<string, string>;
}

type Arguments = Record<string, string> & { symbols?: string[]; months?: number };

function answer(tool: string, args: Arguments, options: MockOptions): unknown {
  const { unknown = [], end: newest = END, splits = {}, demergers = {}, bonds = {}, listed = {} } = options;
  if (tool === "get_bulk_quote") {
    const quotes = (args.symbols ?? []).filter((symbol) => !unknown.includes(symbol)).map((symbol) => ({ symbol, date: newest }));
    return { count: quotes.length, quotes };
  }
  if (tool === "get_index_history" || tool === "cm_get_index_quote") {
    const name = args.indexName;
    const bars = barsFor(name).filter((bar) => bar.date <= newest);
    if (tool === "cm_get_index_quote") {
      const { date, close } = bars[bars.length - 1];
      const [year, month, day] = date.split("-");
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const timeVal = `${day}-${months[Number(month) - 1]}-${year} 15:50`;
      return { index: { indexName: name, last: close, previousClose: bars[bars.length - 2].close, timeVal } };
    }
    const end = args.endDate < newest ? args.endDate : newest;
    const start = iso(Date.parse(end) - (args.months ?? 1) * 30.4 * DAY);
    const data = bars.filter((bar) => bar.date >= start && bar.date <= end).map((bar) => ({ ...bar, indexName: name }));
    return { index: name, data, next_end_date: iso(Date.parse(start) - DAY) };
  }
  const { symbol } = args;
  if (unknown.includes(symbol)) return { error: `Symbol not found: ${symbol}` };
  const splitOn = splits[symbol];
  const demerger = demergers[symbol];
  const bars = barsFor(symbol)
    .filter((bar) => bar.date <= newest && bar.date >= (listed[symbol] ?? START))
    .map((bar) => {
      const times = (splitOn && bar.date < splitOn ? 2 : 1) / (demerger && bar.date < demerger.on ? demerger.keeps : 1);
      return { ...bar, open: bar.open * times, high: bar.high * times, low: bar.low * times, close: bar.close * times };
    });
  if (tool === "get_stock_history") {
    const end = args.endDate < newest ? args.endDate : newest;
    // Asking for more than three months gives three.
    const start = iso(Date.parse(end) - Math.min(args.months ?? 3, 3) * 30.4 * DAY);
    const data = bars
      .filter(({ date }) => date >= start && date <= end)
      .filter(({ date }) => (symbol === RENAMED.to ? date >= RENAMED.on : symbol !== RENAMED.from || date < RENAMED.on))
      .map((bar) =>
        bonds[symbol]?.some(([from, to]) => bar.date >= from && bar.date <= to)
          ? { ...bar, open: 1195, high: 1198, low: 1195, close: 1198, volume: 45, series: "ND" }
          : { ...bar, series: "EQ" },
      );
    if (!data.length) return { error: `Symbol not found: ${symbol}` };
    return { symbol, data, next_end_date: iso(Date.parse(start) - DAY) };
  }
  if (tool === "get_corporate_actions") {
    const actions =
      symbol === "VEDL" && process.env.EOD_DIR
        ? [{ exDate: "2026-04-30", actionType: "OTHER", purpose: "Demerger", adjustmentFactor: 1 }]
        : splitOn
          ? [{ exDate: splitOn, actionType: "SPLIT", purpose: "Face value split", adjustmentFactor: 0.5 }]
          : demerger
            ? [{ exDate: demerger.on, actionType: "OTHER", purpose: "Demerger", adjustmentFactor: 1 }]
            : [];
    const known = actions.filter(({ exDate }) => exDate <= newest);
    return { symbol, count: known.length, actions: known };
  }
  if (tool === "cm_get_stock_quote") {
    const last = bars[bars.length - 1];
    return {
      updatedAt: "2026-12-23T18:20:31Z",
      stock: {
        symbol,
        lastTradedPrice: last.close,
        openPrice: last.open,
        highPrice: last.high,
        lowPrice: last.low,
        preClosePrice: bars[bars.length - 2].close,
        volume: last.volume,
        latestTimestamp: `${last.date} 16:00:27`,
      },
    };
  }
  return { error: `Unknown tool: ${tool}` };
}

type Rpc = { id?: number; method: string; params?: { name: string; arguments: Arguments } };

function reply(message: Rpc, options: MockOptions) {
  if (message.id === undefined) return null;
  const result =
    message.method === "tools/call" && message.params
      ? { content: [{ type: "text", text: JSON.stringify(answer(message.params.name, message.params.arguments, options)) }] }
      : { protocolVersion: "2025-06-18", serverInfo: { name: "mock-nse", version: "0" } };
  return { jsonrpc: "2.0", id: message.id, result };
}

export function mockNseFetch(options: MockOptions = {}): typeof fetch {
  return async (_url, init) => {
    const body = reply(JSON.parse(String(init?.body)) as Rpc, options);
    return new Response(body ? JSON.stringify(body) : "", {
      status: body ? 200 : 202,
      headers: { "content-type": "application/json", "mcp-session-id": "test" },
    });
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MOCK_PORT || 4010);
  createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += chunk));
    request.on("end", () => {
      const body = request.method === "POST" ? reply(JSON.parse(text) as Rpc, {}) : null;
      response.writeHead(body ? 200 : 202, { "content-type": "application/json", "mcp-session-id": "test" });
      response.end(body ? JSON.stringify(body) : "");
    });
  }).listen(port, "127.0.0.1", () => console.log(`mock NSE server on ${port}`));
}
