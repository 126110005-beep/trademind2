import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";
import { adjustBars } from "../adjust";
import { alignIndex, alignSeries, trimDates } from "../align";
import { istToIso } from "../calendar";
import {
  createHistoryClient,
  fetchRecentSessions,
  joinHistory,
  latestSession,
  readStore,
  storedThrough,
  toDailyBars,
} from "../nse-history";
import { mapLimit, NseMcpClient, NseRefusedError } from "../nse-mcp";
import type { IndexQuote, MarketDataProvider, Quote } from "../types";
import { INDICES, UNIVERSE } from "../universe";

const BASE_URL = process.env.NSE_MCP_BASE_URL || "https://mcp.nseindia.in";
const CONCURRENCY = 4;
/** History checked this recently, as it is during a build, needs no second look. */
const FRESH_MS = 15 * 60_000;
const DAY = 86_400;

const quoteSchema = z.object({
  stock: z.object({
    lastTradedPrice: z.number().positive(),
    openPrice: z.number(),
    highPrice: z.number(),
    lowPrice: z.number(),
    preClosePrice: z.number(),
    volume: z.number(),
    latestTimestamp: z.string(),
  }),
});

const indexQuoteSchema = z.object({
  index: z.object({ last: z.number().positive(), previousClose: z.number(), timeVal: z.string() }),
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Index quotes carry "23-Dec-2026 15:50", in India time. */
export function parseIndexTime(text: string): { session: string; at: string } {
  const [day, month, year, hour, minute] = text.split(/[- :]/);
  const session = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return { session, at: istToIso(session, `${hour}:${minute}:00`) };
}

/** Past sessions never change, so one download serves every refresh until the next session. */
async function recentSessions(after: string, through: string) {
  "use cache: remote";
  const recent = await fetchRecentSessions(after, through);
  const complete =
    Object.keys(recent.stocks).length >= UNIVERSE.length &&
    INDICES.every(({ id }) => recent.indices[id]?.at(-1)?.[0] === through);
  cacheLife({ stale: 300, revalidate: complete ? 7 * DAY : 6 * 3600, expire: 30 * DAY });
  return recent;
}

export const nseProvider: MarketDataProvider = {
  id: "nse",
  label: "NSE MCP server",

  async loadDataset(now, { savedOnly = false } = {}) {
    const store = await readStore();
    if (!store) throw new Error("There is no saved NSE history. Run: npm run data:history");

    const through = storedThrough(store);
    let end = through;
    let fetchedAt = store.checkedAt;
    let { stocks, indices } = store;
    if (!savedOnly && now.getTime() - Date.parse(store.checkedAt) > FRESH_MS) {
      end = await latestSession(createHistoryClient());
      fetchedAt = now.toISOString();
      if (end > through) {
        const recent = await recentSessions(through, end);
        stocks = Object.fromEntries(
          Object.entries(recent.stocks).map(([symbol, added]) => [symbol, joinHistory(store.stocks[symbol], added)]),
        );
        indices = Object.fromEntries(
          Object.entries(recent.indices).map(([id, added]) => [id, [...(store.indices[id] ?? []), ...added]]),
        );
      }
    }

    // A stock whose prices stop early is left out: its last price would otherwise pass for today's.
    const current = UNIVERSE.flatMap((stock) => {
      const history = stocks[stock.symbol];
      return history && history.bars[history.bars.length - 1][0] >= end
        ? [{ stock, ...adjustBars(toDailyBars(history), history.actions) }]
        : [];
    });
    if (current.length < UNIVERSE.length * 0.8) {
      throw new Error(`Only ${current.length} of ${UNIVERSE.length} stocks have current prices`);
    }

    const dates = trimDates([...new Set(current.flatMap(({ bars }) => bars.map((bar) => bar.date)))].sort());
    return {
      status: "DELAYED",
      provider: "NSE MCP server",
      sourceNote: "Daily closing prices from the exchange's own public data server.",
      asOf: istToIso(dates.at(-1)!),
      fetchedAt,
      dates,
      stocks: current.map(({ stock, bars, notes }) => alignSeries(stock.symbol, bars, dates, notes, stock.amfiCapCr)),
      indices: INDICES.flatMap(({ id }) => alignIndex(id, indices[id] ?? [], dates) ?? []),
      missing: UNIVERSE.filter(({ symbol }) => !current.some(({ stock }) => stock.symbol === symbol)).map(
        ({ symbol }) => symbol,
      ),
    };
  },

  async loadQuotes(now) {
    const client = new NseMcpClient(`${BASE_URL}/cmmkt/mcp`);
    const quotes = await mapLimit(UNIVERSE, CONCURRENCY, async ({ symbol }): Promise<Quote | null> => {
      try {
        const { stock } = quoteSchema.parse(await client.call("cm_get_stock_quote", { symbol }));
        const [session, time] = stock.latestTimestamp.split(" ");
        return {
          symbol,
          price: stock.lastTradedPrice,
          open: stock.openPrice || stock.lastTradedPrice,
          high: Math.max(stock.highPrice, stock.openPrice, stock.lastTradedPrice),
          low: Math.min(stock.lowPrice || stock.lastTradedPrice, stock.openPrice || stock.lastTradedPrice, stock.lastTradedPrice),
          previousClose: stock.preClosePrice,
          volume: stock.volume,
          session,
          at: istToIso(session, time),
        };
      } catch (error) {
        if (error instanceof NseRefusedError) throw error;
        console.error(`[market] ${symbol} quote failed: ${error instanceof Error ? error.message : error}`);
        return null;
      }
    });
    const received = quotes.filter((quote) => quote !== null);
    if (received.length < UNIVERSE.length / 2) throw new Error("NSE quotes are unavailable");
    const indices = await mapLimit(INDICES, CONCURRENCY, async ({ id }): Promise<IndexQuote | null> => {
      try {
        const { index } = indexQuoteSchema.parse(await client.call("cm_get_index_quote", { indexName: id }));
        return { id, value: index.last, previousClose: index.previousClose, ...parseIndexTime(index.timeVal) };
      } catch (error) {
        // Stock prices are already in hand, so a missing index is no reason to drop them.
        console.error(`[market] ${id} quote failed: ${error instanceof Error ? error.message : error}`);
        return null;
      }
    });
    return {
      status: "DELAYED",
      fetchedAt: now.toISOString(),
      quotes: received,
      indices: indices.filter((quote) => quote !== null),
    };
  },
};
