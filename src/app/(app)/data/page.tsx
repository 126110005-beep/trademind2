import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DataStamp, StatusTag } from "@/components/ui/data-stamp";
import { formatDate, formatTimestamp } from "@/lib/format";
import { getMarketDataset } from "@/lib/market/service";
import { AMFI_WINDOW, UNIVERSE } from "@/lib/market/universe";
import { RATES } from "@/lib/strategy/costs";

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

      <h2 id="tests" className="mt-12 scroll-mt-20 text-xl">
        How a strategy is tested
      </h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Row term="Prices">
          Daily prices from NSE, up to four years for the test and one more before it, so that slow averages have settled.
          They are adjusted for splits, bonuses and demergers. The newest close is included.
        </Row>
        <Row term="Buying">
          Rules are checked at the close and orders are filled at the next day&apos;s opening price, so a test never uses a
          price that was not known yet. Only whole shares are bought. Each place gets an equal part of the money. When too
          few places are free, the stocks with the most money traded that day go first. A stock that was sold is bought
          again only after its buy rules have stopped being true once.
        </Row>
        <Row term="Selling">
          Sell rules and the time limit also act at the next opening price. Stop-losses and targets act during the day; a day
          that opens beyond the limit is filled at that opening price. If a day reaches both, the stop-loss is assumed to
          have come first, because daily prices do not show the order. A trailing stop follows the highest price of the days
          before.
        </Row>
        <Row term="Costs">
          Counted on every order at the rates of {RATES.checked}: transaction tax of 0.1%, NSE&apos;s charge of 0.00307%,
          SEBI&apos;s fee of 0.0001%, stamp duty of 0.015% on buying, GST of 18% on the charges, and ₹15.34 for the demat
          account on each sale. Brokerage and slippage are up to you. Older trades are charged the same rates, although some
          have changed over the years. Income tax is not counted.
        </Row>
        <Row term="Bought and kept">
          The comparison: the same money, spread equally over the same stocks at the first opening price of the test, with
          the same buying costs, and never sold. A stock without a price on that day is bought at its next one. Stocks
          whose prices only start later in the test are left out.
        </Row>
        <Row term="Not counted">
          Dividends, on either side. Companies that shrank or left the market are also missing: only today&apos;s{" "}
          {UNIVERSE.length} are tested, and choosing them with hindsight makes every result look better.
        </Row>
      </dl>

      <h2 className="mt-12 text-xl">Paper trading, scanning and alerts</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Row term="Paper orders">
          Simulated only. A buy or sell is filled at the latest delayed closing price with estimated transaction charges.
          The database checks simulated cash and holdings; no brokerage account or real order is involved.
        </Row>
        <Row term="Scanner">
          The selected strategy&apos;s buy rules are evaluated at the latest available close. Stocks without a bar for that
          session are left out, and scanning never saves or places an order.
        </Row>
        <Row term="Alerts">
          In-app alerts are checked against delayed daily closes when the alerts page opens and when you choose Check now.
          They are not emails, push notifications or real-time trading alerts.
        </Row>
      </dl>

      <h2 className="mt-12 text-xl">What is not covered</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-ink-2">
        <li>
          The free NSE source has daily prices only, so there are no charts of a single day.
        </li>
        <li>
          {UNIVERSE.length} large companies are tracked, six in each of eight sectors. The groups follow NSE&apos;s sector
          themes but are not the official index lists.
        </li>
        <li>Prices are from NSE. BSE prices are not included.</li>
        <li>
          On some days NSE&apos;s free server gives the price of a company&apos;s bond or warrant instead of its share. Those
          days count as days without trading. After more than a month of them, strategy tests only use the stock from
          then on.
        </li>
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
