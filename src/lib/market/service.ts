import "server-only";
import { cacheLife } from "next/cache";
import { historyLifetime, quoteLifetime } from "./calendar";
import { activeProvider, sampleProvider } from "./providers";
import type { MarketDataset, MarketHistory, QuoteBoard } from "./types";

const DAY = 86_400;
const isBuild = () => process.env.NEXT_PHASE === "phase-production-build";

/**
 * Daily history shared by every page. On Vercel, "use cache: remote" keeps one copy per region, so
 * NSE is asked about new sessions a few times a day rather than once per page.
 */
export async function getMarketHistory(): Promise<MarketHistory> {
  "use cache: remote";
  const now = new Date();
  const provider = activeProvider();
  try {
    const dataset = await provider.loadDataset(now);
    const revalidate = historyLifetime(now, dataset.dates.at(-1)!);
    // Old prices with an honest timestamp beat an error page, so entries outlive a long outage.
    cacheLife({ stale: 300, revalidate, expire: 30 * DAY });
    return dataset;
  } catch (error) {
    console.error(`[market] ${provider.id} history unavailable:`, error);
    // After launch, throwing keeps the last good copy. During a build there is none, so whatever is
    // saved on disk stands in, then the clearly labelled sample. The source is asked again soon.
    if (!isBuild() && process.env.NODE_ENV === "production") throw error;
    cacheLife({ stale: 60, revalidate: 300, expire: 30 * DAY });
    return provider.loadDataset(now, { savedOnly: true }).catch(() => sampleProvider.loadDataset(now));
  }
}

/** The same data without opens, highs and lows, which only candle charts need. Half the size to send. */
export async function getMarketDataset(): Promise<MarketDataset> {
  const history = await getMarketHistory();
  return {
    ...history,
    stocks: history.stocks.map(({ symbol, close, volume, sharesCr, notes }) => ({ symbol, close, volume, sharesCr, notes })),
  };
}

export async function getQuotes(): Promise<QuoteBoard | null> {
  "use cache";
  const now = new Date();
  try {
    const board = await activeProvider().loadQuotes(now);
    cacheLife({ stale: 60, revalidate: quoteLifetime(now), expire: 30 * DAY });
    return board;
  } catch (error) {
    console.error("[market] quotes unavailable:", error);
    if (!isBuild() && process.env.NODE_ENV === "production") throw error;
    cacheLife({ stale: 60, revalidate: 300, expire: 30 * DAY });
    return null;
  }
}
