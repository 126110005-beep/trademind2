"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { BacktestReply } from "@/app/api/backtest/route";
import { cx } from "@/lib/cx";
import { formatDate, formatPrice, formatRupees } from "@/lib/format";
import { addDays } from "@/lib/market/calendar";
import { stockPath } from "@/lib/market/universe";
import type { Reason, Trade } from "@/lib/strategy/backtest";
import { RATES, totalCosts } from "@/lib/strategy/costs";
import { describeStocks, type Strategy } from "@/lib/strategy/schema";
import { Change } from "../ui/change";
import { DataStamp } from "../ui/data-stamp";
import { GrowthChart } from "./growth-chart";

const REASONS: Record<Reason, string> = {
  rule: "Sell rule",
  stop: "Stop-loss",
  trail: "Trailing stop",
  target: "Target",
  sessions: "Time limit",
};
/** Below this, a few lucky or unlucky trades decide the result. */
const FEW_TRADES = 30;

const count = (n: number, one: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : `${one}s`}`;
const points = (value: number) => `${Math.abs(value).toFixed(1)} percentage ${Math.abs(value).toFixed(1) === "1.0" ? "point" : "points"}`;

/** Everything one test found, in the order in which it matters. `strategy` is the one that was tested. */
export function Results({ result, strategy }: { result: BacktestReply; strategy: Strategy }) {
  const { strategy: own, holding, counts, average } = result;
  const lead = holding && own.yearly - holding.yearly;
  const traded = counts.closed + counts.open > 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h2 id="results" tabIndex={-1} className="scroll-mt-20 text-2xl outline-none md:text-3xl">
          {traded ? `${formatRupees(result.capital)} became ${formatRupees(own.value)}` : "No trades"}
        </h2>
        <DataStamp status={result.status} asOf={result.asOf} />
      </div>
      <p className="mt-2.5 max-w-2xl text-ink-2">
        {traded ? (
          <>
            From {formatDate(result.from)} to {formatDate(result.to)}, after costs.{" "}
            {lead !== null &&
              (Math.abs(lead) < 0.05
                ? "Buying the same stocks on the first day and keeping them did just as well."
                : `That is ${points(lead)} a year ${lead > 0 ? "more" : "less"} than buying the same stocks on the first day and keeping them.`)}
          </>
        ) : (
          <NoTrades result={result} />
        )}
      </p>

      {traded && (
        <>
          <div className="mt-7">
            <GrowthChart dates={result.dates} worth={result.worth} held={result.held} fall={own.fall} />
          </div>

          <table className="num mt-8 w-full border-y border-line text-left">
            <caption className="sr-only">Strategy compared with buying and keeping the same stocks</caption>
            <thead>
              <tr className="border-b border-line text-sm text-ink-2 [&>th]:py-2.5 [&>th]:font-normal">
                <td />
                <th scope="col" className="text-right">
                  Strategy
                </th>
                <th scope="col" className="pl-4 text-right">
                  Bought and kept
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line [&_td]:py-2.5 [&_td]:text-right [&_th]:py-2.5 [&_th]:font-normal [&_th]:text-ink-2">
              <tr>
                <th scope="row">Whole period</th>
                <td>
                  <Change value={own.change} digits={1} />
                </td>
                <td>{holding && <Change value={holding.change} digits={1} />}</td>
              </tr>
              <tr>
                <th scope="row">Per year</th>
                <td>
                  <Change value={own.yearly} digits={1} />
                </td>
                <td>{holding && <Change value={holding.yearly} digits={1} />}</td>
              </tr>
              <tr>
                <th scope="row">Deepest fall from a high</th>
                <td>{own.fall ? <Change value={own.fall.percent} digits={1} /> : "None"}</td>
                <td>{holding?.fall ? <Change value={holding.fall.percent} digits={1} /> : "None"}</td>
              </tr>
              <tr>
                <th scope="row">Money in stocks, on average</th>
                <td>{result.invested.toFixed(0)}%</td>
                <td>100%</td>
              </tr>
            </tbody>
          </table>

          <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-2">
            <section aria-labelledby="trade-facts">
              <h3 id="trade-facts" className="text-lg">
                {count(counts.closed, "finished trade")}
                {counts.open > 0 && <span className="font-normal text-ink-2">, {counts.open} still open</span>}
              </h3>
              {average ? (
                <Figures>
                  <Figure name="Ended in profit">
                    {counts.won} of {counts.closed} ({((counts.won / counts.closed) * 100).toFixed(0)}%)
                  </Figure>
                  <Figure name="Average result">
                    <Change value={average.trade} digits={1} />
                  </Figure>
                  {counts.won > 0 && (
                    <Figure name="Average profit">
                      <Change value={average.win} digits={1} />
                    </Figure>
                  )}
                  {counts.won < counts.closed && (
                    <Figure name="Average loss">
                      <Change value={average.loss} digits={1} />
                    </Figure>
                  )}
                  <Figure name="Average time held">{count(Math.round(average.sessions), "trading day")}</Figure>
                </Figures>
              ) : (
                <p className="mt-3 text-ink-2">Nothing was sold during the test.</p>
              )}
            </section>
            <CostFacts result={result} strategy={strategy} />
          </div>

          <ByYear years={result.years} from={result.from} to={result.to} />
          <ByStock stocks={result.stocks} />
          <Trades trades={result.trades} total={counts.closed + counts.open} />
        </>
      )}

      <Cautions result={result} strategy={strategy} />
    </>
  );
}

function NoTrades({ result: { from, to, warmUp, counts } }: { result: BacktestReply }) {
  const span = `From ${formatDate(from)} to ${formatDate(to)}`;
  if (counts.tooDear) return `${span}, every signal was for a share that cost more than its part of the money. Start with more, or hold fewer stocks at once.`;
  if (warmUp.needed > warmUp.available)
    return `${span}, the buy rules were never true. They need ${warmUp.needed} trading days of prices first, so try a longer period or shorter averages.`;
  return `${span}, the buy rules were never all true at a day's close. Try fewer rules, or values that are easier to reach.`;
}

const Figures = ({ children }: { children: ReactNode }) => (
  <dl className="num mt-3 divide-y divide-line border-y border-line [&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:py-2.5 [&_dt]:text-ink-2">
    {children}
  </dl>
);
const Figure = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd className="text-right">{children}</dd>
  </div>
);

function CostFacts({ result: { costs, strategy: own }, strategy }: { result: BacktestReply; strategy: Strategy }) {
  const rows = [
    ["Transaction tax (STT)", costs.tax],
    ["Slippage", costs.slip],
    ["Brokerage", costs.brokerage],
    ["Stamp duty", costs.stamp],
    ["Demat charge", costs.depository],
    ["NSE and SEBI charges", costs.exchange],
    ["GST", costs.gst],
  ] as const;
  return (
    <section aria-labelledby="cost-facts">
      <h3 id="cost-facts" className="text-lg">
        {formatRupees(totalCosts(costs))} in costs
      </h3>
      <Figures>
        {rows
          .filter(([, amount]) => amount > 0)
          .map(([name, amount]) => (
            <Figure key={name} name={name}>
              {formatRupees(amount)}
            </Figure>
          ))}
        <Figure name="Result without costs">
          <Change value={own.beforeCosts} digits={1} />
        </Figure>
      </Figures>
      {strategy.brokerage.percent === 0 && (
        <p className="mt-2.5 text-sm text-ink-2">Brokerage is set to zero. Yours may differ; change it under Trading costs.</p>
      )}
    </section>
  );
}

function ByYear({ years, from, to }: { years: BacktestReply["years"]; from: string; to: string }) {
  const reach = Math.max(...years.flatMap(({ strategy, holding }) => [Math.abs(strategy), Math.abs(holding ?? 0)]), 1);
  // Both ends of a test usually fall inside a year.
  const part = (year: string) =>
    year === from.slice(0, 4) && !from.endsWith("-01-01") ? `from ${formatDate(from, false)}` : year === to.slice(0, 4) && to.slice(5) < "12-28" ? `to ${formatDate(to, false)}` : "";
  return (
    <section aria-labelledby="by-year" className="mt-10">
      <h3 id="by-year" className="text-lg">
        Year by year
      </h3>
      <table className="num mt-3 w-full border-y border-line text-left">
        <thead className="text-sm text-ink-2">
          <tr className="border-b border-line [&>th]:py-2.5 [&>th]:font-normal">
            <th scope="col">Year</th>
            <th scope="col" className="max-sm:hidden">
              <span className="sr-only">Compared</span>
            </th>
            <th scope="col" className="text-right">
              Strategy
            </th>
            <th scope="col" className="pl-4 text-right">
              Bought and kept
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {years.map(({ year, strategy, holding }) => (
            <tr key={year}>
              <th scope="row" className="py-2.5 pr-4 font-normal whitespace-nowrap">
                {year} <span className="text-sm text-ink-2 max-sm:block">{part(year)}</span>
              </th>
              <td aria-hidden className="w-2/5 max-sm:hidden">
                <Bar share={strategy / reach} className="h-1.5 bg-ink" />
                {holding !== null && <Bar share={holding / reach} className="mt-1 h-1 bg-ink-3" />}
              </td>
              <td className="text-right">
                <Change value={strategy} digits={1} />
              </td>
              <td className="text-right">{holding !== null && <Change value={holding} digits={1} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Grows from the middle: to the right above zero, to the left below. */
function Bar({ share, className }: { share: number; className: string }) {
  const width = Math.max(Math.abs(share) * 50, 0.4);
  return (
    <div className="relative before:absolute before:-inset-y-1 before:left-1/2 before:w-px before:bg-line-strong">
      <div className={cx("rounded-[1px]", className)} style={{ width: `${width}%`, marginLeft: `${share < 0 ? 50 - width : 50}%` }} />
    </div>
  );
}

const ENDS = 5;

function ByStock({ stocks }: { stocks: BacktestReply["stocks"] }) {
  const [all, setAll] = useState(false);
  const short = stocks.length > ENDS * 2 + 2;
  const rows = all || !short ? stocks : [...stocks.slice(0, ENDS), ...stocks.slice(-ENDS)];
  const reach = Math.max(...stocks.map(({ profit }) => Math.abs(profit)), 1);
  return (
    <section aria-labelledby="by-stock" className="mt-10">
      <h3 id="by-stock" className="text-lg">
        {all || !short ? "Stock by stock" : `The ${ENDS} best and ${ENDS} worst stocks`}
      </h3>
      <table className="num mt-3 w-full border-y border-line text-left">
        <thead className="text-sm text-ink-2">
          <tr className="border-b border-line [&>th]:py-2.5 [&>th]:font-normal">
            <th scope="col">Stock</th>
            <th scope="col" className="max-sm:hidden">
              <span className="sr-only">Compared</span>
            </th>
            <th scope="col" className="text-right">
              Trades
            </th>
            <th scope="col" className="pl-4 text-right">
              Profit or loss
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ symbol, trades, profit }, i) => (
            <tr key={symbol} className={cx("border-line", i > 0 && "border-t", !all && short && i === ENDS && "border-t-line-strong")}>
              <th scope="row" className="py-2 font-normal">
                <Link href={stockPath(symbol)} className="ticker hover:text-accent">
                  {symbol}
                </Link>
              </th>
              <td aria-hidden className="w-2/5 max-sm:hidden">
                <Bar share={profit / reach} className={cx("h-1.5", profit >= 0 ? "bg-up" : "bg-down")} />
              </td>
              <td className="text-right">{trades}</td>
              <td className={cx("text-right", profit > 0 ? "text-up" : profit < 0 && "text-down")}>{signed(profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {short && (
        <button type="button" onClick={() => setAll((on) => !on)} className="mt-1 h-11 font-medium text-accent">
          {all ? "Show fewer" : `Show all ${stocks.length} stocks`}
        </button>
      )}
    </section>
  );
}

const signed = (rupees: number) => `${rupees > 0 ? "+" : ""}${formatRupees(rupees)}`;
const PAGE = 15;

function Trades({ trades, total }: { trades: Trade[]; total: number }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <section aria-labelledby="trades" className="mt-10">
      <h3 id="trades" className="text-lg">
        Trades, newest first
      </h3>
      <table className="num mt-3 w-full border-y border-line text-left">
        <thead className="text-sm text-ink-2">
          <tr className="border-b border-line [&>th]:py-2.5 [&>th]:font-normal">
            <th scope="col">Stock</th>
            <th scope="col">Bought and sold</th>
            <th scope="col" className="text-right">
              Result
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:py-2.5 [&_td]:align-top">
          {trades.slice(0, shown).map((trade) => (
            <tr key={`${trade.symbol} ${trade.bought} ${trade.sold}`}>
              <td className="pr-3">
                <Link href={stockPath(trade.symbol)} className="ticker hover:text-accent">
                  {trade.symbol}
                </Link>
                <span className="block text-sm text-ink-2">{count(trade.shares, "share")}</span>
              </td>
              <td className="pr-3">
                <span className="block">
                  {formatDate(trade.bought)} <span className="text-ink-2">at {formatPrice(trade.boughtAt)}</span>
                </span>
                {trade.sold ? (
                  <span className="block">
                    {formatDate(trade.sold)} <span className="text-ink-2">at {formatPrice(trade.soldAt)}</span>
                  </span>
                ) : (
                  <span className="block">
                    Still held <span className="text-ink-2">at {formatPrice(trade.soldAt)}</span>
                  </span>
                )}
                {trade.reason && <span className="block text-sm text-ink-2">{REASONS[trade.reason]}</span>}
              </td>
              <td className="text-right">
                <Change value={trade.percent} digits={1} />
                <span className="block text-sm text-ink-2">{signed(trade.profit)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex min-h-11 flex-wrap items-center gap-x-5">
        {shown < trades.length && (
          <button type="button" onClick={() => setShown((now) => now + 50)} className="h-11 font-medium text-accent">
            Show more
          </button>
        )}
        <p className="text-sm text-ink-2">
          {Math.min(shown, trades.length)} of {total.toLocaleString("en-IN")}
          {shown >= trades.length && trades.length < total && ". Older trades count in the result but are not listed."}
        </p>
      </div>
    </section>
  );
}

function Cautions({ result, strategy }: { result: BacktestReply; strategy: Strategy }) {
  const { counts, held, late, missing, warmUp, from, asked, status } = result;
  const names = (symbols: string[]) => (symbols.length > 4 ? `${symbols.slice(0, 4).join(", ")} and ${symbols.length - 4} more` : symbols.join(", "));
  const notes = [
    status === "SAMPLE" && "These are sample prices that end in April 2021. Only the way the test works can be judged from them.",
    counts.closed > 0 &&
      counts.closed < FEW_TRADES &&
      `${count(counts.closed, "finished trade")} ${counts.closed === 1 ? "is" : "are"} too few to tell skill from luck.`,
    from > addDays(asked, 10) &&
      `Prices here only go back to ${formatDate(from)}, so the test is shorter than the ${strategy.years === 1 ? "year" : `${strategy.years} years`} you asked for.`,
    warmUp.needed > warmUp.available &&
      `The rules need ${warmUp.needed} trading days of prices, and only ${warmUp.available} came before the test. The first signals are late.`,
    late.length > 0 &&
      `Complete prices start later than the test for ${names(late.map((stock) => `${stock.symbol} (${formatDate(stock.from)})`))}. The rules can only buy ${late.length === 1 ? "it" : "them"} from then on${held ? `, and the comparison leaves ${late.length === 1 ? "it" : "them"} out` : ""}.`,
    missing.length > 0 && `There are no prices for ${names(missing)}.`,
    counts.crowded > 0 &&
      `${count(counts.crowded, "buy signal")} ${counts.crowded === 1 ? "was" : "were"} passed over because all ${strategy.positions} places were taken. The most traded stocks went first.`,
    counts.tooDear > 0 && `${count(counts.tooDear, "buy signal")} ${counts.tooDear === 1 ? "was" : "were"} passed over because one share cost too much.`,
    `The test uses companies that are large today. Those that shrank or failed are missing, which makes every result here look better than it would have been, also for ${describeStocks(strategy)} bought and kept.`,
    `Dividends are left out on both sides. Costs use the rates of ${RATES.checked} for the whole period.`,
    "Changing rules until the past looks good makes them fit the past, not the future.",
  ].filter((note) => note !== false);
  return (
    <section aria-labelledby="cautions" className="mt-10 border-t border-line pt-6">
      <h3 id="cautions" className="text-lg">
        Before you trust this
      </h3>
      <ul className="mt-3 max-w-2xl list-disc space-y-2 pl-5 text-ink-2">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <p className="mt-4 text-ink-2">
        <Link href="/data#tests" className="font-medium text-accent">
          How the test works
        </Link>
      </p>
    </section>
  );
}
