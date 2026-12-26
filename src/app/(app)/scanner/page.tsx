import type { Metadata } from "next";
import { Scanner } from "@/components/scanner/scanner";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { getSavedStrategies } from "@/lib/strategy/saved";
import { accountsEnabled } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Scanner",
  description: "Scan tracked NSE stocks with the same daily strategy rules used by TradeMind backtests.",
};

export default async function ScannerPage() {
  const dataset = await getMarketDataset();
  return (
    <Scanner
      stocks={summarise(dataset)}
      stamp={stampOf(dataset)}
      saved={accountsEnabled ? getSavedStrategies() : undefined}
    />
  );
}
