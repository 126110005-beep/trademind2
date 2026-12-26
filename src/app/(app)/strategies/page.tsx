import type { Metadata } from "next";
import { Workbench } from "@/components/strategies/workbench";
import { getMarketDataset } from "@/lib/market/service";
import { summarise } from "@/lib/market/summary";
import { getSavedStrategies } from "@/lib/strategy/saved";
import { accountsEnabled } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Strategies",
  description: "Build a trading strategy without code and test it on up to four years of NSE prices, trading costs included.",
};

export default async function StrategiesPage() {
  const dataset = await getMarketDataset();
  return (
    <>
      <h1 className="text-3xl md:text-4xl">Strategies</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        Set rules for buying and selling, then see how they would have done on up to four years of NSE prices, trading
        costs included. No order is ever placed.
      </p>
      {/* Not awaited: reading the session streams in, and the builder does not wait for it. */}
      <Workbench stocks={summarise(dataset)} saved={accountsEnabled ? getSavedStrategies(true) : undefined} />
    </>
  );
}
