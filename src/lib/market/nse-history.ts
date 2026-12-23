import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { DailyBar } from "./adjust";
import { addDays, addMonths, istClock } from "./calendar";
import { mapLimit, NseMcpClient, NseRefusedError } from "./nse-mcp";
import { UNIVERSE } from "./universe";

/*
 * A year of prices takes about 270 requests, which NSE refuses when they come in a burst and which is
 * far too slow for a page load. So `npm run data:history` downloads it before a build and saves it
 * here; a running site only asks for the sessions that came after.
 */

const BASE_URL = process.env.NSE_MCP_BASE_URL || "https://mcp.nseindia.in";
const CONCURRENCY = 4;
/** An overnight move this large may be a split or bonus, so NSE's list of corporate actions is checked. */
const GAP = 0.05;

export const createHistoryClient = () => new NseMcpClient(`${BASE_URL}/bhavcopy/cm/mcp`);

const barSchema = z.tuple([z.string(), z.number(), z.number(), z.number()]);
const actionSchema = z.object({
  exDate: z.string(),
  actionType: z.string(),
  purpose: z.string(),
  adjustmentFactor: z.number(),
});
const stockSchema = z.object({
  /** Prices as traded: [date, open, close, volume], oldest first. */
  bars: z.array(barSchema).min(1),
  actions: z.array(actionSchema),
});
const storeSchema = z.object({
  /** Server the prices came from, so test prices can never pass for real ones. */
  source: z.string(),
  /** When NSE last confirmed there was nothing newer. */
  checkedAt: z.string(),
  stocks: z.record(z.string(), stockSchema),
});

export type StoredStock = z.infer<typeof stockSchema>;
export type HistoryStore = z.infer<typeof storeSchema>;

const STORE_FILE = path.join(process.cwd(), ".data", "nse-history.json");
/** Hosts such as Vercel keep this folder between builds, so later builds only fetch new sessions. */
const CACHED_FILE = path.join(process.cwd(), ".next", "cache", "nse-history.json");

async function readFrom(file: string): Promise<HistoryStore | null> {
  try {
    const store = storeSchema.parse(JSON.parse(await readFile(file, "utf8")));
    return store.source === BASE_URL ? store : null;
  } catch {
    return null;
  }
}

/** The history saved for this site, or null when there is none. */
export const readStore = () => readFrom(STORE_FILE);

export async function readNewestStore(): Promise<HistoryStore> {
  const [stored, cached] = await Promise.all([readFrom(STORE_FILE), readFrom(CACHED_FILE)]);
  const newest = stored && cached ? (stored.checkedAt >= cached.checkedAt ? stored : cached) : (stored ?? cached);
  return newest ?? { source: BASE_URL, checkedAt: new Date(0).toISOString(), stocks: {} };
}

export async function writeStore(store: HistoryStore) {
  const text = JSON.stringify(store);
  for (const file of [STORE_FILE, CACHED_FILE]) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }
}

const quotesSchema = z.object({ quotes: z.array(z.object({ date: z.string().nullish() })) });

/** The newest session NSE has closing prices for. Costs one request for the whole universe. */
export async function latestSession(client: NseMcpClient): Promise<string> {
  const { quotes } = quotesSchema.parse(
    await client.call("get_bulk_quote", { symbols: UNIVERSE.map((stock) => stock.symbol) }),
  );
  const newest = quotes.flatMap(({ date }) => date ?? []).sort().at(-1);
  if (!newest) throw new Error("NSE returned no session date");
  return newest;
}

const historySchema = z.object({
  data: z.array(
    z.object({ date: z.string(), series: z.string(), open: z.number(), close: z.number(), volume: z.number() }),
  ),
  next_end_date: z.string().nullish(),
});

/** Trading days for one stock, both ends included. */
async function fetchBars(client: NseMcpClient, symbol: string, from: string, to: string): Promise<StoredStock["bars"]> {
  const bars = new Map<string, StoredStock["bars"][number]>();
  let endDate: string | null | undefined = to;
  // The server returns at most three months per call and says where to continue.
  for (let page = 0; page < 6 && endDate && endDate >= from; page += 1) {
    const months = from > addMonths(endDate, -1) ? 1 : 3;
    const reply: z.infer<typeof historySchema> = historySchema.parse(
      await client.call("get_stock_history", { symbol, months, endDate }),
    );
    for (const { date, series, open, close, volume } of reply.data) {
      if (series === "EQ" && close > 0 && date >= from) bars.set(date, [date, open || close, close, volume]);
    }
    endDate = reply.data.length ? reply.next_end_date : null;
  }
  return [...bars.values()].sort((a, b) => a[0].localeCompare(b[0]));
}

const actionsSchema = z.object({ actions: z.array(actionSchema) });

/**
 * Sessions after the stored ones, plus any corporate actions behind their overnight jumps.
 * `previousClose` is the last stored close, so a split on the first new day is noticed too.
 */
async function fetchStock(
  client: NseMcpClient,
  symbol: string,
  from: string,
  to: string,
  previousClose?: number,
): Promise<StoredStock> {
  const bars = await fetchBars(client, symbol, from, to);
  const jumped = bars.some(([, open], index) => {
    const before = index > 0 ? bars[index - 1][2] : previousClose;
    return before !== undefined && Math.abs(open / before - 1) > GAP;
  });
  if (!jumped) return { bars, actions: [] };
  const { actions } = actionsSchema.parse(
    await client.call("get_corporate_actions", { symbol, fromDate: from, toDate: to }),
  );
  return { bars, actions };
}

/** Joins two stretches of history. Where they overlap, each session and corporate action counts once. */
export function joinHistory(older: StoredStock, newer: StoredStock): StoredStock {
  const bars = new Map([...older.bars, ...newer.bars].map((bar) => [bar[0], bar]));
  const actions = new Map([...older.actions, ...newer.actions].map((action) => [action.exDate + action.purpose, action]));
  return {
    bars: [...bars.values()].sort((a, b) => a[0].localeCompare(b[0])),
    actions: [...actions.values()],
  };
}

const lastBar = (stock: StoredStock) => stock.bars[stock.bars.length - 1];

export const toDailyBars = (stock: StoredStock): DailyBar[] =>
  stock.bars.map(([date, open, close, volume]) => ({ date, open, close, volume }));

/** The last session nine in ten stored stocks have. A suspended or renamed stock must not hold back the rest. */
export function storedThrough(store: HistoryStore): string {
  const ends = Object.values(store.stocks).map((stock) => lastBar(stock)[0]).sort();
  if (!ends.length) throw new Error("The stored history is empty");
  return ends[Math.floor(ends.length / 10)];
}

/**
 * Brings the store up to date, one stock at a time, saving as it goes so that an interrupted run
 * continues where it stopped. Throws NseRefusedError when NSE asks for a pause.
 */
export async function updateStore(store: HistoryStore, now: Date, onProgress?: (done: number, total: number) => void) {
  const client = createHistoryClient();
  const latest = await latestSession(client);
  const start = addDays(addMonths(istClock(now).date, -12), -14);
  for (const [symbol, stock] of Object.entries(store.stocks)) {
    // Drops stocks that are no longer tracked, and prices too old to be shown.
    stock.bars = stock.bars.filter(([date]) => date >= start);
    if (!stock.bars.length || !UNIVERSE.some((tracked) => tracked.symbol === symbol)) delete store.stocks[symbol];
  }

  const due = UNIVERSE.filter(({ symbol }) => !store.stocks[symbol] || lastBar(store.stocks[symbol])[0] < latest);
  const missing: string[] = [];
  let done = UNIVERSE.length - due.length;
  try {
    await mapLimit(due, CONCURRENCY, async ({ symbol }) => {
      const stored = store.stocks[symbol];
      try {
        const from = stored ? addDays(lastBar(stored)[0], 1) : start;
        const added = await fetchStock(client, symbol, from, latest, stored && lastBar(stored)[2]);
        if (!stored && added.bars.length < 20) throw new Error(`only ${added.bars.length} sessions returned`);
        store.stocks[symbol] = stored ? joinHistory(stored, added) : added;
      } catch (error) {
        if (error instanceof NseRefusedError) throw error;
        missing.push(symbol);
        console.error(`[market] ${symbol} history failed: ${error instanceof Error ? error.message : error}`);
      }
      done += 1;
      onProgress?.(done, UNIVERSE.length);
    });
    store.checkedAt = new Date().toISOString();
  } finally {
    await writeStore(store);
  }
  return { latest, missing };
}

/** What each stored stock traded after `after`, up to and including `through`. */
export async function fetchRecentSessions(after: string, through: string): Promise<Record<string, StoredStock>> {
  const store = await readStore();
  const client = createHistoryClient();
  const recent: Record<string, StoredStock> = {};
  await mapLimit(Object.entries(store?.stocks ?? {}), CONCURRENCY, async ([symbol, stored]) => {
    // A stock that is behind the others is picked up from where it stopped, so no gap is left.
    const known = stored.bars.findLast(([date]) => date <= after) ?? lastBar(stored);
    try {
      recent[symbol] = await fetchStock(client, symbol, addDays(known[0], 1), through, known[2]);
    } catch (error) {
      if (error instanceof NseRefusedError) throw error;
      console.error(`[market] ${symbol} recent prices failed: ${error instanceof Error ? error.message : error}`);
    }
  });
  return recent;
}
