import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DataStamp, StatusTag } from "@/components/ui/data-stamp";
import { formatDate, formatTimestamp } from "@/lib/format";
import { getMarketDataset } from "@/lib/market/service";
import { AMFI_WINDOW, UNIVERSE } from "@/lib/market/universe";

export const metadata: Metadata = {
  title: "Data and methods",
  description: "Where the prices come from, how old they are, and how returns, volume and market cap are calculated.",
};

export default async function DataPage() {
  const dataset = await getMarketDataset();
  return (
    <article className="max-w-3xl">
      <h1 className="text-3xl md:text-4xl">Data and methods</h1>
      <p className="mt-3 text-ink-2">Every price on this site carries a status and a time. This page explains both.</p>

      <h2 className="mt-12 text-xl">Loaded right now</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Row term="Status">
          <DataStamp status={dataset.status} asOf={dataset.asOf} />
        </Row>
        <Row term="Source">
          {dataset.provider}. {dataset.sourceNote}
        </Row>
        <Row term="Covers">
          {dataset.stocks.length} stocks, {dataset.dates.length} trading sessions from {formatDate(dataset.dates[0])} to{" "}
          {formatDate(dataset.dates[dataset.dates.length - 1])}
        </Row>
        <Row term="Fetched">{formatTimestamp(dataset.fetchedAt)}</Row>
        {dataset.missing.length > 0 && <Row term="Missing">{dataset.missing.join(", ")}</Row>}
      </dl>

      <h2 className="mt-12 text-xl">What the labels mean</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Row term={<StatusTag status="LIVE" />}>
          Real-time prices. Never shown at present, because no free NSE source provides them.
        </Row>
        <Row term={<StatusTag status="DELAYED" />}>
          Real prices from NSE&apos;s public data server. During trading hours they are usually five to ten minutes old:
          NSE delays them by up to three, and this site asks for new ones every five. After hours they are the day&apos;s
          close.
        </Row>
        <Row term={<StatusTag status="SAMPLE" />}>
          Real NSE closes that end on 30 April 2021. They keep the site usable when NSE cannot be reached, and say nothing
          about today&apos;s market.
        </Row>
      </dl>

      <h2 className="mt-12 text-xl">How the numbers are worked out</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Row term="Return">
          Latest price against the last close on or before the start of the period. Dividends are not included.
        </Row>
        <Row term="Volume">
          Shares traded. In the terrain it is divided by that stock&apos;s median day over the past year, so large and small
          companies can be compared.
        </Row>
        <Row term="Market cap">
          An estimate. AMFI publishes each company&apos;s average for {AMFI_WINDOW.label}; dividing that by the average price
          in the same months gives a share count, which is multiplied by the price.
        </Row>
        <Row term="Splits and bonuses">Earlier prices are scaled with the factor NSE publishes.</Row>
        <Row term="Demergers">
          NSE publishes no factor for these. Earlier prices are scaled by the gap between the previous close and the opening
          price on the day, and the stock&apos;s page says so.
        </Row>
      </dl>

      <h2 className="mt-12 text-xl">What is not covered</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-ink-2">
        <li>
          The free NSE source has daily prices only. Without minute-by-minute history, the shortest period is one week.
        </li>
        <li>
          {UNIVERSE.length} large companies are tracked, six in each of eight sectors. The groups follow NSE&apos;s sector
          themes but are not the official index lists.
        </li>
        <li>Prices are from NSE. BSE prices are not included.</li>
        <li>
          NSE offers this data for information and learning. It must not be used for real-time trading or in a commercial
          product.
        </li>
      </ul>
    </article>
  );
}

function Row({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 py-3.5 sm:grid-cols-[10rem_1fr]">
      <dt className="font-medium">{term}</dt>
      <dd className="text-ink-2">{children}</dd>
    </div>
  );
}
