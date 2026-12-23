import sample from "@/data/sample-nse-2021.json";
import { istToIso } from "../calendar";
import type { MarketDataProvider } from "../types";

/**
 * Real NSE closes from Rohan Rao's "NIFTY-50 Stock Market Data (2000 - 2021)" (CC0, Kaggle).
 * They are genuine but old, so everything built on them is labelled SAMPLE.
 */
export const sampleProvider: MarketDataProvider = {
  id: "sample",
  label: "Bundled sample",

  async loadDataset(now) {
    return {
      status: "SAMPLE",
      provider: "Bundled sample",
      sourceNote: "Real NSE closing prices, but old: they end on 30 April 2021. Not today's market.",
      asOf: istToIso(sample.dates.at(-1)!),
      fetchedAt: now.toISOString(),
      dates: sample.dates,
      stocks: sample.stocks.map((stock) => ({ ...stock, sharesCr: null })),
      indices: [],
      missing: [],
    };
  },

  async loadQuotes() {
    return null;
  },
};
