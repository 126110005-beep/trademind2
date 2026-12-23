import "server-only";
import { z } from "zod";
import { adjustBars, type DailyBar } from "../adjust";
import { alignSeries, trimDates } from "../align";
import { addDays, addMonths, istClock, istToIso } from "../calendar";
import { mapLimit, NseMcpClient } from "../nse-mcp";
import type { MarketDataProvider, Quote, StockMeta } from "../types";
import { UNIVERSE } from "../universe";

const BASE_URL = process.env.NSE_MCP_BASE_URL || "https://mcp.nseindia.in";
const CONCURRENCY = 6;

const historySchema = z.object({
  data: z.array(
    z.object({ date: z.string(), series: z.string(), open: z.number(), close: z.number(), volume: z.number() }),
  ),
  next_end_date: z.string().nullish(),
});

const actionsSchema = z.object({
  actions: z.array(
    z.object({
      exDate: z.string(),
      actionType: z.string(),
      purpose: z.string(),
      adjustmentFactor: z.number(),
    }),
  ),
});

const quoteSchema = z.object({
  stock: z.object({
    lastTradedPrice: z.number().positive(),
    preClosePrice: z.number(),
    volume: z.number(),
    latestTimestamp: z.string(),
  }),
});

async function loadStock(client: NseMcpClient, stock: StockMeta, today: string) {
  const start = addDays(addMonths(today, -12), -14);
  const bars = new Map<string, DailyBar>();
  let endDate: string | null | undefined = today;
  // The server returns at most three months per call and says where to continue.
  for (let page = 0; page < 6 && endDate && endDate >= start; page += 1) {
    const reply: z.infer<typeof historySchema> = historySchema.parse(
      await client.call("get_stock_history", { symbol: stock.symbol, months: 3, endDate }),
    );
    for (const { date, series, open, close, volume } of reply.data) {
      if (series === "EQ" && close > 0) bars.set(date, { date, open: open || close, close, volume });
    }
    endDate = reply.data.length ? reply.next_end_date : null;
  }
  if (bars.size < 20) throw new Error(`${stock.symbol}: only ${bars.size} sessions returned`);

  const { actions } = actionsSchema.parse(
    await client.call("get_corporate_actions", { symbol: stock.symbol, fromDate: start, toDate: today }),
  );
  return { stock, ...adjustBars([...bars.values()], actions) };
}

export const nseProvider: MarketDataProvider = {
  id: "nse",
  label: "NSE MCP server",

  async loadDataset(now) {
    const client = new NseMcpClient(`${BASE_URL}/bhavcopy/cm/mcp`);
    const today = istClock(now).date;
    const missing: string[] = [];
    const loaded = await mapLimit(UNIVERSE, CONCURRENCY, async (stock) => {
      try {
        return await loadStock(client, stock, today);
      } catch (error) {
        console.error(`[market] ${stock.symbol} history failed:`, error);
        missing.push(stock.symbol);
        return null;
      }
    });
    const stocks = loaded.filter((entry) => entry !== null);
    if (stocks.length < UNIVERSE.length * 0.8) {
      throw new Error(`NSE returned only ${stocks.length} of ${UNIVERSE.length} stocks`);
    }

    const dates = trimDates([...new Set(stocks.flatMap(({ bars }) => bars.map((bar) => bar.date)))].sort());
    return {
      status: "DELAYED",
      provider: "NSE MCP server",
      sourceNote: "Daily closing prices from the exchange's own public data server.",
      asOf: istToIso(dates.at(-1)!),
      fetchedAt: now.toISOString(),
      dates,
      stocks: stocks.map(({ stock, bars, notes }) =>
        alignSeries(stock.symbol, bars, dates, notes, stock.amfiCapCr),
      ),
      missing,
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
          previousClose: stock.preClosePrice,
          volume: stock.volume,
          session,
          at: istToIso(session, time),
        };
      } catch (error) {
        console.error(`[market] ${symbol} quote failed:`, error);
        return null;
      }
    });
    const received = quotes.filter((quote) => quote !== null);
    if (received.length < UNIVERSE.length / 2) throw new Error("NSE quotes are unavailable");
    return { status: "DELAYED", fetchedAt: now.toISOString(), quotes: received };
  },
};
