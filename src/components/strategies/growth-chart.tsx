"use client";

import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatDate, formatMonth, formatPercent, formatRupees, formatRupeesShort } from "@/lib/format";
import { axisTicks, percentChange } from "@/lib/market/terrain";
import type { Fall } from "@/lib/strategy/backtest";
import { Change } from "../ui/change";

interface Props {
  dates: string[];
  worth: number[];
  held: number[] | null;
  fall: Fall | null;
}

const STEPS = [1, 2, 3, 6, 12];

/** First sessions of months, spaced so that about six labels fit. */
function monthMarks(dates: string[]): number[] {
  const firsts = dates.flatMap((date, i) => (i > 0 && date.slice(0, 7) !== dates[i - 1].slice(0, 7) ? [i] : []));
  const step = STEPS.find((months) => firsts.length / months <= 6) ?? 12;
  return firsts.filter((i) => (Number(dates[i].slice(5, 7)) - 1) % step === 0);
}

/** What the money was worth on every day of a test, against buying and keeping the same stocks. */
export function GrowthChart({ dates, worth, held, fall }: Props) {
  const [cursor, setCursor] = useState<number | null>(null);
  const last = dates.length - 1;
  const at = Math.min(cursor ?? last, last);

  const drawn = useMemo(() => {
    const values = held ? [...worth, ...held] : worth;
    const [min, max] = [Math.min(...values), Math.max(...values)];
    const room = (max - min || max * 0.1) * 0.06;
    const [low, high] = [min - room, max + room];
    const y = (value: number) => 100 - ((value - low) / (high - low)) * 100;
    const path = (line: number[]) => line.map((value, i) => `${((i / Math.max(last, 1)) * 100).toFixed(3)},${y(value).toFixed(2)}`).join(" ");
    return { y, worth: path(worth), held: held && path(held), ticks: axisTicks(low, high) };
  }, [worth, held, last]);
  const marks = useMemo(() => monthMarks(dates), [dates]);
  const x = (i: number) => (i / Math.max(last, 1)) * 100;

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setCursor(Math.round(Math.max(0, Math.min(1, (event.clientX - left) / width)) * last));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const jump = { ArrowLeft: -1, ArrowRight: 1, PageUp: -21, PageDown: 21, Home: -last, End: last }[event.key];
    if (jump === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    setCursor(Math.max(0, Math.min(last, at + jump)));
  };

  return (
    <div>
      <div data-testid="growth-readout" className="num grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-1 sm:flex sm:flex-wrap">
        <dl className="contents">
          <div className="max-sm:col-span-2">
            <dt className="sr-only">Day</dt>
            <dd className="font-medium">{formatDate(dates[at])}</dd>
          </div>
          <Series label="Strategy" value={worth[at]} start={worth[0]} mark="h-[3px] bg-ink" />
          {held && <Series label="Bought and kept" value={held[at]} start={held[0]} mark="h-0.5 bg-ink-3" />}
        </dl>
        {fall && (
          <p className="flex items-center gap-2 text-sm text-ink-2 max-sm:col-span-2">
            <span aria-hidden className="h-3 w-4 rounded-[2px] bg-bg-deep" />
            Deepest fall
          </p>
        )}
      </div>

      <div className="relative mt-4 h-64 pb-7 md:h-80">
        <div
          role="slider"
          tabIndex={0}
          aria-label="Growth of the money. Left and right arrow keys read each day."
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={at}
          aria-valuetext={`${formatDate(dates[at])}: strategy ${formatRupees(worth[at])}, ${formatPercent(percentChange(worth[0], worth[at]), 1)}${
            held ? `; bought and kept ${formatRupees(held[at])}` : ""
          }`}
          onKeyDown={onKeyDown}
          onBlur={() => setCursor(null)}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setCursor(null)}
          className="relative mr-20 h-full touch-pan-y"
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
            {fall && (
              <rect
                x={x(dates.indexOf(fall.from))}
                width={x(dates.indexOf(fall.to)) - x(dates.indexOf(fall.from))}
                y="0"
                height="100"
                fill="var(--bg-deep)"
              />
            )}
            {drawn.ticks.map((tick) => (
              <line key={tick} x1="0" x2="100" y1={drawn.y(tick)} y2={drawn.y(tick)} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
            ))}
            {drawn.held && <polyline points={drawn.held} fill="none" stroke="var(--ink-3)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
            <polyline points={drawn.worth} fill="none" stroke="var(--ink)" strokeWidth="2.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {cursor !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />}
          </svg>
          {cursor !== null && (
            <span
              aria-hidden
              className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-bg bg-ink"
              style={{ left: `${x(at)}%`, top: `${drawn.y(worth[at])}%` }}
            />
          )}
          {drawn.ticks.map((tick) => (
            <span
              key={tick}
              aria-hidden
              className="num absolute left-full -translate-y-1/2 pl-2.5 text-xs whitespace-nowrap text-ink-2"
              style={{ top: `${drawn.y(tick)}%` }}
            >
              {formatRupeesShort(tick)}
            </span>
          ))}
          {marks.map((i) => (
            <span
              key={i}
              aria-hidden
              className="num absolute top-full -translate-x-1/2 pt-2 text-xs whitespace-nowrap text-ink-2"
              style={{ left: `${x(i)}%` }}
            >
              {formatMonth(dates[i])}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Series({ label, value, start, mark }: { label: string; value: number; start: number; mark: string }) {
  return (
    <div className="contents sm:flex sm:items-baseline sm:gap-2">
      <dt className="text-sm text-ink-2">
        <span aria-hidden className={`mr-2 inline-block w-4 rounded-full align-middle ${mark}`} />
        {label}
      </dt>
      <dd className="font-medium">
        {formatRupees(value)} <Change value={percentChange(start, value)} digits={1} className="ml-1 font-normal" />
      </dd>
    </div>
  );
}
