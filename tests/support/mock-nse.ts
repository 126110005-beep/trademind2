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

const END = "2026-12-23";
const DAY = 86_400_000;

interface Bar {
  date: string;
  open: number;
  close: number;
  volume: number;
}

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

function generated(symbol: string): Bar[] {
  let seed = [...symbol].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) >>> 0;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let price = 200 + random() * 3000;
  const drift = (random() - 0.5) * 0.003;
  const bars: Bar[] = [];
  for (let time = Date.parse("2025-06-02"); time <= Date.parse(END); time += DAY) {
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const open = price;
    price *= 1 + drift + (random() - 0.5) * 0.03;
    bars.push({ date: iso(time), open, close: Number(price.toFixed(2)), volume: Math.round(1e6 * (0.5 + random())) });
  }
  return bars;
}

function fromCsv(folder: string, symbol: string): Bar[] {
  const file = path.join(folder, `${symbol.toLowerCase()}.csv`);
  if (!existsSync(file)) return generated(symbol);
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(","))
    .filter((cells) => cells[0] >= "2025-06-01")
    .map(([date, open, , , close, volume]) => ({ date, open: +open, close: +close, volume: +volume }));
}

const memory = new Map<string, Bar[]>();
function barsFor(symbol: string): Bar[] {
  let bars = memory.get(symbol);
  if (!bars) {
    bars = process.env.EOD_DIR ? fromCsv(process.env.EOD_DIR, symbol) : generated(symbol);
    memory.set(symbol, bars);
  }
  return bars;
}

function answer(tool: string, args: Record<string, string>, unknown: string[]): unknown {
  const { symbol } = args;
  if (unknown.includes(symbol)) return { error: `Symbol not found: ${symbol}` };
  const bars = barsFor(symbol);
  if (tool === "get_stock_history") {
    const end = args.endDate < END ? args.endDate : END;
    const start = iso(Date.parse(end) - 91 * DAY);
    const data = bars
      .filter((bar) => bar.date >= start && bar.date <= end)
      .map((bar) => ({ ...bar, series: "EQ" }));
    return { symbol, data, next_end_date: iso(Date.parse(start) - DAY) };
  }
  if (tool === "get_corporate_actions") {
    const actions =
      symbol === "VEDL" && process.env.EOD_DIR
        ? [{ exDate: "2026-04-30", actionType: "OTHER", purpose: "Demerger", adjustmentFactor: 1 }]
        : [];
    return { symbol, count: actions.length, actions };
  }
  if (tool === "cm_get_stock_quote") {
    const last = bars[bars.length - 1];
    return {
      updatedAt: "2026-12-23T18:20:31Z",
      stock: {
        symbol,
        lastTradedPrice: last.close,
        preClosePrice: bars[bars.length - 2].close,
        volume: last.volume,
        latestTimestamp: `${last.date} 16:00:27`,
      },
    };
  }
  return { error: `Unknown tool: ${tool}` };
}

type Rpc = { id?: number; method: string; params?: { name: string; arguments: Record<string, string> } };

function reply(message: Rpc, unknown: string[]) {
  if (message.id === undefined) return null;
  const result =
    message.method === "tools/call" && message.params
      ? { content: [{ type: "text", text: JSON.stringify(answer(message.params.name, message.params.arguments, unknown)) }] }
      : { protocolVersion: "2025-06-18", serverInfo: { name: "mock-nse", version: "0" } };
  return { jsonrpc: "2.0", id: message.id, result };
}

export function mockNseFetch({ unknown = [] as string[] } = {}): typeof fetch {
  return async (_url, init) => {
    const body = reply(JSON.parse(String(init?.body)) as Rpc, unknown);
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
      const body = request.method === "POST" ? reply(JSON.parse(text) as Rpc, []) : null;
      response.writeHead(body ? 200 : 202, { "content-type": "application/json", "mcp-session-id": "test" });
      response.end(body ? JSON.stringify(body) : "");
    });
  }).listen(port, "127.0.0.1", () => console.log(`mock NSE server on ${port}`));
}
