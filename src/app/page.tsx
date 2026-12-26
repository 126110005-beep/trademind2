import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MarketLine } from "@/components/landing/market-line";
import { SectorSpread } from "@/components/landing/sector-spread";
import { TerrainExperience } from "@/components/terrain/terrain-experience";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf, summarise } from "@/lib/market/summary";
import { accountsEnabled } from "@/lib/supabase/config";

const BUILT = [
  ["Market terrain", "Turn, zoom and filter it, or switch to the flat view."],
  ["Sector bubbles", "Every stock sized by its market cap or its trading, grouped by sector."],
  ["Dashboard", "Indices, the biggest movers and how the sectors compare."],
  ["Stock pages", "Candlestick chart, moving averages, returns over five periods and sector peers."],
  ["Stock table", "Sort and filter all tracked stocks by return, volume or sector."],
  ["Strategy builder and backtesting", "Rules without code, tested on four years of prices with trading costs included."],
  ["Paper trading, scanner and alerts", "Simulated orders only; alerts are checked in the app."],
  ...(accountsEnabled ? [["Accounts and watchlists", "Free. Your lists and strategies follow you to every device you sign in on."]] : []),
];
const NEXT = [
  ["AI assistant and strategy marketplace", "Last, once the tools they rely on exist."],
];

export default async function Home() {
  const dataset = await getMarketDataset();
  return (
    <main id="content" className="flex-1">
      <TerrainExperience stamp={stampOf(dataset)} glance={<MarketLine />}>
        <h1 className="max-w-2xl text-[clamp(1.875rem,1.4rem+1.9vw,2.875rem)]">The Indian market, drawn as terrain</h1>
      </TerrainExperience>

      <SectorSpread initial={summarise(dataset)} />

      <section aria-labelledby="progress" className="border-t border-line px-4 py-16 md:px-8 md:py-24">
        <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-12 md:grid-cols-[1fr_1.25fr]">
          <div>
            <h2 id="progress" className="text-2xl md:text-3xl">
              Ready to use now
            </h2>
            <Rows items={BUILT} />
            <Link
              href="/stocks"
              className="mt-7 inline-flex h-11 items-center gap-2 rounded-control bg-accent px-5 font-medium text-accent-ink"
            >
              Browse the stocks <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
          <div>
            <h2 className="text-2xl md:text-3xl">Not built yet, in this order</h2>
            <Rows items={NEXT} />
          </div>
        </div>
      </section>
    </main>
  );
}

function Rows({ items }: { items: string[][] }) {
  return (
    <dl className="mt-6 divide-y divide-line border-y border-line">
      {items.map(([title, detail]) => (
        <div key={title} className="py-4">
          <dt className="font-medium">{title}</dt>
          <dd className="text-ink-2">{detail}</dd>
        </div>
      ))}
    </dl>
  );
}
