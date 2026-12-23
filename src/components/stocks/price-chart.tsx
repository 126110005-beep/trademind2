"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatMonth, formatPrice, formatVolume } from "@/lib/format";
import { baseIndex, percentChange, PERIODS, type PeriodId } from "@/lib/market/terrain";
import { Change } from "../ui/change";
import { Segmented } from "../ui/segmented";

const W = 1000;
const H = 300;

interface Props {
  name: string;
  dates: string[];
  close: number[];
  volume: number[];
}

/** Closing prices with volume underneath. Candles and indicators come with the charting phase. */
export function PriceChart({ name, dates, close, volume }: Props) {
  const [period, setPeriod] = useState<PeriodId>("1Y");
  const [cursor, setCursor] = useState<number | null>(null);

  const start = baseIndex(dates, period);
  const days = dates.slice(start);
  const prices = close.slice(start);
  const shares = volume.slice(start);
  const last = prices.length - 1;
  const at = cursor === null ? last : Math.min(cursor, last);

  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const pad = (high - low || high * 0.01) * 0.08;
  const x = (i: number) => (i / last) * W;
  const y = (price: number) => H - ((price - low + pad) / (high - low + pad * 2)) * H;
  const line = prices.map((price, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(price).toFixed(1)}`).join("");
  const colour = prices[last] >= prices[0] ? "var(--up)" : "var(--down)";
  const most = Math.max(...shares, 1);
  const bar = W / prices.length;
  const levels = priceLevels(low, high);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.round(share * last));

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setCursor(Math.max(0, Math.min(last, Math.round(((event.clientX - box.left) / box.width) * last))));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[event.key];
    if (step) setCursor(Math.max(0, Math.min(last, at + step)));
    else if (event.key === "Home") setCursor(0);
    else if (event.key === "End") setCursor(last);
    else return;
    event.preventDefault();
  };

  return (
    <section aria-label="Price history" className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="num flex flex-wrap items-baseline gap-x-3 text-sm text-ink-2" data-testid="chart-readout">
          <span>{formatDate(days[at])}</span>
          <span className="text-base font-medium text-ink">{formatPrice(prices[at])}</span>
          <span>
            <Change value={percentChange(prices[0], prices[at])} /> since {formatDate(days[0])}
          </span>
          <span className="max-sm:hidden">{formatVolume(shares[at])} shares</span>
        </p>
        <Segmented
          legend="Period"
          options={PERIODS}
          value={period}
          onChange={(next) => {
            setPeriod(next);
            setCursor(null);
          }}
          className="max-sm:w-full"
        />
      </div>

      <div className="mt-4 pr-16">
        <div
          role="slider"
          tabIndex={0}
          aria-label={`${name} closing price. Use the left and right arrow keys to read each day.`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={at}
          aria-valuetext={`${formatDate(days[at])}, ${formatPrice(prices[at])}`}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setCursor(null)}
          onKeyDown={onKeyDown}
          className="relative touch-pan-y"
        >
          <div className="relative h-64 md:h-80">
            {levels.map((level) => (
              <span
                key={level}
                aria-hidden
                className="absolute inset-x-0 border-t border-line"
                style={{ top: `${(y(level) / H) * 100}%` }}
              >
                <span className="num absolute left-full -translate-y-1/2 pl-2.5 text-xs text-ink-2">
                  {level.toLocaleString("en-IN")}
                </span>
              </span>
            ))}
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
              <defs>
                <linearGradient id="price-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={colour} stopOpacity="0.22" />
                  <stop offset="1" stopColor={colour} stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={`${line}L${W} ${H}L0 ${H}Z`} fill="url(#price-fill)" />
              <path d={line} fill="none" stroke={colour} strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {cursor !== null && (
              <span
                aria-hidden
                className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-bg bg-ink"
                style={{ left: `${(at / last) * 100}%`, top: `${(y(prices[at]) / H) * 100}%` }}
              />
            )}
          </div>
          <svg viewBox={`0 0 ${W} 50`} preserveAspectRatio="none" aria-hidden className="mt-3 h-12 w-full">
            {shares.map((amount, i) => (
              <rect
                key={days[i]}
                x={i * bar}
                width={bar * 0.72}
                y={50 - (amount / most) * 50}
                height={(amount / most) * 50}
                fill={i === at && cursor !== null ? "var(--ink)" : "var(--line-strong)"}
                opacity={i === at && cursor !== null ? 1 : 0.6}
              />
            ))}
          </svg>
          {cursor !== null && (
            <span aria-hidden className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${(at / last) * 100}%` }} />
          )}
        </div>
        <div aria-hidden className="num relative mt-1.5 h-5 text-xs text-ink-2">
          {ticks.map((tick, i) => (
            <span
              key={tick}
              className={cx(
                "absolute whitespace-nowrap",
                i > 0 && i < ticks.length - 1 && "-translate-x-1/2",
                i === ticks.length - 1 && "-translate-x-full",
                i % 2 === 1 && "max-sm:hidden",
              )}
              style={{ left: `${(tick / last) * 100}%` }}
            >
              {period === "1Y" ? formatMonth(days[tick]) : formatDate(days[tick], false)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function priceLevels(low: number, high: number): number[] {
  const rough = (high - low || 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * magnitude).find((candidate) => candidate >= rough)!;
  const levels: number[] = [];
  for (let level = Math.ceil(low / step) * step; level <= high; level += step) levels.push(Number(level.toPrecision(8)));
  return levels;
}
