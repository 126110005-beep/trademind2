"use client";

import { ArrowDown } from "lucide-react";
import type { BacktestReply } from "@/app/api/backtest/route";
import { cx } from "@/lib/cx";
import { formatDate, formatRupees } from "@/lib/format";
import { Button } from "../ui/button";
import { Change } from "../ui/change";

const count = (n: number, one: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : `${one}s`}`;
const points = (value: number) =>
  `${Math.abs(value).toFixed(1)} percentage ${Math.abs(value).toFixed(1) === "1.0" ? "point" : "points"}`;

/** The days a test ran over, as a phrase. */
const span = ({ from, to }: { from: string; to: string }) => `From ${formatDate(from)} to ${formatDate(to)}`;

/** Why nothing was bought, when nothing was. */
export function nothingBought(result: BacktestReply): string {
  const { counts, warmUp } = result;
  if (counts.tooDear) return `${span(result)}, every signal was for a share that cost more than its part of the money. Start with more, or hold fewer stocks at once.`;
  if (warmUp.needed > warmUp.available)
    return `${span(result)}, the buy rules were never true. They need ${warmUp.needed} trading days of prices first, so try a longer period or shorter averages.`;
  return `${span(result)}, the buy rules were never all true at a day's close. Try fewer rules, or values that are easier to reach.`;
}

/** What one test came to, in the words the full result begins with. */
export function outcomeOf(result: BacktestReply) {
  const { strategy: own, holding, counts } = result;
  const traded = counts.closed + counts.open > 0;
  const lead = holding ? own.yearly - holding.yearly : null;
  const money = traded ? `${formatRupees(result.capital)} became ${formatRupees(own.value)}` : "No trades";
  const sentence = !traded
    ? nothingBought(result)
    : `${span(result)}, after costs.${
        lead === null
          ? ""
          : Math.abs(lead) < 0.05
            ? " Buying the same stocks on the first day and keeping them did just as well."
            : ` That is ${points(lead)} a year ${lead > 0 ? "more" : "less"} than buying the same stocks on the first day and keeping them.`
      }`;
  return { traded, money, sentence, own, holding, counts };
}

interface Props {
  result: BacktestReply | null;
  running: boolean;
  stale: boolean;
  failed: boolean;
  onShow: () => void;
}

/**
 * For screens where the full result is below the form: the answer in a few words, right after the
 * examples, with a way straight down to the rest. Large screens show the full result beside the form instead.
 */
export function ResultSummary({ result, running, stale, failed, onShow }: Props) {
  if (!result && (running || failed)) return null;
  const outcome = result && outcomeOf(result);
  return (
    <section aria-labelledby="summary" className="mt-6 border-y border-line py-5 lg:hidden">
      <h2 id="summary" className="text-sm font-normal text-ink-2">
        {stale ? "Last result, from before your changes" : "Result of the last test"}
      </h2>
      {outcome ? (
        <div className={cx("transition-opacity", running && "opacity-50")}>
          <p className="num mt-1 text-2xl">{outcome.money}</p>
          {outcome.traded && (
            <dl className="mt-3 grid grid-cols-3 gap-x-4 text-sm">
              <div>
                <dt className="text-ink-2">Strategy</dt>
                <dd>
                  <Change value={outcome.own.change} digits={1} className="text-lg font-medium" />
                </dd>
              </div>
              {outcome.holding && (
                <div>
                  <dt className="text-ink-2">Bought and kept</dt>
                  <dd>
                    <Change value={outcome.holding.change} digits={1} className="text-lg font-medium" />
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-ink-2">Deepest fall</dt>
                <dd className="text-lg font-medium">
                  {outcome.own.fall ? <Change value={outcome.own.fall.percent} digits={1} /> : "None"}
                </dd>
              </div>
            </dl>
          )}
          <p className="mt-3 text-sm text-ink-2">
            {outcome.traded
              ? `${outcome.sentence} ${count(outcome.counts.closed, "finished trade")}.`
              : outcome.sentence}
          </p>
        </div>
      ) : (
        <p className="mt-1 text-ink-2">No test has finished yet.</p>
      )}
      {outcome && (
        <Button look="quiet" onClick={onShow} className="mt-4 h-10 w-full">
          See the full result <ArrowDown aria-hidden />
        </Button>
      )}
      {running && <p className="mt-3 text-sm text-ink-2">Testing…</p>}
    </section>
  );
}
