import type { Metadata } from "next";
import { Suspense } from "react";
import { BubblesExperience, LinkedBubbles } from "@/components/bubbles/bubbles-experience";
import { getMarketDataset } from "@/lib/market/service";
import { stampOf } from "@/lib/market/summary";

export const metadata: Metadata = {
  title: "Sector bubbles",
  description:
    "NSE stocks as 3D bubbles grouped by sector: size is market cap or value traded, height and colour are the price change.",
};

export default async function SectorsPage() {
  const stamp = stampOf(await getMarketDataset());
  const heading = <h1 className="max-w-2xl text-[clamp(1.75rem,1.4rem+1.4vw,2.5rem)]">Which sectors are rising?</h1>;
  return (
    <main id="content" className="flex-1">
      {/* The sector in the address is only known per visit; until then the page shows all of them. */}
      <Suspense
        fallback={
          <BubblesExperience stamp={stamp} sector="all">
            {heading}
          </BubblesExperience>
        }
      >
        <LinkedBubbles stamp={stamp}>{heading}</LinkedBubbles>
      </Suspense>
    </main>
  );
}
