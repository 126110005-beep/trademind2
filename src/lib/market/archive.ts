import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { addDays, addMonths, istClock } from "./calendar";
import { mapLimit, NseRefusedError, type NseMcpClient } from "./nse-mcp";
import {
  BASE_URL,
  CONCURRENCY,
  createHistoryClient,
  fetchActions,
  fetchBars,
  isNothingFound,
  joinHistory,
  lastBar,
  stockSchema,
  type HistoryStore,
  type StoredStock,
} from "./nse-history";
import type { StockMeta } from "./types";
import { UNIVERSE } from "./universe";

/*
 * Five years of daily prices, for testing strategies. Pages show one year at most, so this lives in a
 * file of its own that only the strategy test reads. Filling it takes about 800 requests, a little over
 * five minutes, but only once: later builds find it in their cache and add the new sessions.
 */

/** Four years to test on, after a year that slow averages need to settle. */
const YEARS = 5;

const archivedSchema = stockSchema.extend({
  /** How far back NSE was asked, which can be before the first price. */
  since: z.string(),
  /** Up to which day corporate actions were asked for. */
  checked: z.string(),
});
const archiveSchema = z.object({
  /** Server the prices came from, so test prices can never pass for real ones. */
  source: z.string(),
  stocks: z.record(z.string(), archivedSchema),
});
export type Archive = z.infer<typeof archiveSchema>;

const FILES = [
  path.join(process.cwd(), ".data", "nse-archive.json"),
  // Hosts such as Vercel keep this folder between builds.
  path.join(process.cwd(), ".next", "cache", "nse-archive.json"),
];

async function readFrom(file: string): Promise<Archive | null> {
  try {
    const archive = archiveSchema.parse(JSON.parse(await readFile(file, "utf8")));
    return archive.source === BASE_URL ? archive : null;
  } catch {
    return null;
  }
}

/** The long history saved for this site, or null when there is none. */
export const readArchive = () => readFrom(FILES[0]);

const newest = (archive: Archive | null) =>
  Object.values(archive?.stocks ?? {}).reduce((date, stock) => (lastBar(stock)[0] > date ? lastBar(stock)[0] : date), "");

export async function readNewestArchive(): Promise<Archive> {
  const [stored, cached] = await Promise.all(FILES.map(readFrom));
  const best = newest(cached) > newest(stored) ? cached : stored;
  return best ?? { source: BASE_URL, stocks: {} };
}

/**
 * Adds the saved year to the archive and downloads whatever is missing before it, one stock at a time,
 * so that an interrupted run continues where it stopped. Throws NseRefusedError when NSE asks for a pause.
 */
export async function updateArchive(
  archive: Archive,
  store: HistoryStore,
  now: Date,
  onProgress?: (done: number, total: number) => void,
): Promise<{ missing: string[] }> {
  const start = addMonths(istClock(now).date, -12 * YEARS);
  for (const symbol of Object.keys(archive.stocks)) if (!store.stocks[symbol]) delete archive.stocks[symbol];
  const due = UNIVERSE.filter(({ symbol }) => {
    const recent = store.stocks[symbol];
    const kept = archive.stocks[symbol];
    return recent && !(kept && kept.since <= start && kept.checked >= lastBar(recent)[0]);
  });

  const client = createHistoryClient();
  const missing: string[] = [];
  let done = 0;
  try {
    await mapLimit(due, CONCURRENCY, async (stock) => {
      const recent = store.stocks[stock.symbol];
      const kept = archive.stocks[stock.symbol];
      const checked = lastBar(recent)[0];
      try {
        // Without an overlap there would be a hole between the two.
        const complete = kept && kept.since <= start && lastBar(kept)[0] >= recent.bars[0][0];
        const older = complete ? kept : { bars: await fetchOlder(client, stock, start, addDays(recent.bars[0][0], -1)), actions: [] };
        // Asked for in full, because a small demerger leaves no jump that would give it away.
        const actions = await fetchActions(client, stock.symbol, complete ? addDays(kept.checked, 1) : start, checked);
        const { bars, actions: all } = joinHistory(joinHistory(older, { bars: [], actions }), recent);
        archive.stocks[stock.symbol] = {
          bars: bars.filter(([date]) => date >= start),
          actions: all,
          since: complete ? kept.since : start,
          checked,
        };
      } catch (error) {
        if (error instanceof NseRefusedError) throw error;
        missing.push(stock.symbol);
        console.error(`[market] ${stock.symbol} long history failed: ${error instanceof Error ? error.message : error}`);
      }
      done += 1;
      onProgress?.(done, due.length);
    });
  } finally {
    const text = JSON.stringify(archive);
    for (const file of FILES) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
  }
  return { missing };
}

/** Prices from before the saved year, under every name the company had. Empty when it was not listed yet. */
async function fetchOlder(client: NseMcpClient, { symbol, formerly }: StockMeta, from: string, to: string) {
  const spans = formerly
    ? [
        { symbol, from: addDays(formerly.until, 1), to },
        { symbol: formerly.symbol, from, to: formerly.until < to ? formerly.until : to },
      ]
    : [{ symbol, from, to }];
  const bars: StoredStock["bars"] = [];
  for (const span of spans) {
    if (span.from > span.to) continue;
    const found = await fetchBars(client, span.symbol, span.from, span.to).catch((error: unknown) => {
      if (isNothingFound(error)) return [];
      throw error;
    });
    bars.push(...found);
  }
  return bars;
}
