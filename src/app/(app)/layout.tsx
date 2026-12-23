import { Suspense, type ReactNode } from "react";
import { Sidebar } from "@/components/shell/sidebar";
import { getMarketDataset } from "@/lib/market/service";
import { findStock } from "@/lib/market/universe";
import { accountsEnabled } from "@/lib/supabase/config";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { stocks } = await getMarketDataset();
  const sectors = [...new Set(stocks.map(({ symbol }) => findStock(symbol)!.sector))];
  return (
    <div className="flex flex-1">
      {/* The sidebar highlights the sector in the URL, which is only known in the browser. */}
      <Suspense fallback={<div className="w-(--sidebar) shrink-0 border-r border-line max-md:hidden" />}>
        <Sidebar sectors={sectors} accounts={accountsEnabled} />
      </Suspense>
      <main id="content" className="min-w-0 flex-1 px-4 py-8 md:px-8 md:py-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
