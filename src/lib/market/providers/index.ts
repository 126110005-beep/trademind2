import type { MarketDataProvider } from "../types";
import { nseProvider } from "./nse";
import { sampleProvider } from "./sample";

const providers: Record<string, MarketDataProvider> = { nse: nseProvider, sample: sampleProvider };

/** Swap the data source with MARKET_DATA_PROVIDER. New providers only need the MarketDataProvider shape. */
export function activeProvider(): MarketDataProvider {
  const id = process.env.MARKET_DATA_PROVIDER || "nse";
  const provider = providers[id];
  if (!provider) throw new Error(`Unknown MARKET_DATA_PROVIDER "${id}". Use one of: ${Object.keys(providers).join(", ")}`);
  return provider;
}

export { sampleProvider };
