"use client";

import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatPercent, formatPrice, formatVolume } from "@/lib/format";
import { movingAverage, weeklyCandles, type Candle } from "@/lib/market/candles";
import { baseIndex, percentChange, PERIODS, type PeriodId } from "@/lib/market/terrain";
import { useTheme } from "../shell/preferences";
import { Change } from "../ui/change";
import { IconButton } from "../ui/icon-button";
import { Segmented } from "../ui/segmented";

const STYLES = [
  { id: "candles", label: "Candles" },
  { id: "line", label: "Line" },
] as const;
const STEPS = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
] as const;
const AVERAGES = [20, 50] as const;
type Average = (typeof AVERAGES)[number];

interface Parts {
  chart: IChartApi;
  candles: ISeriesApi<"Candlestick">;
  line: ISeriesApi<"Area">;
  volume: ISeriesApi<"Histogram">;
  averages: Record<Average, ISeriesApi<"Line">>;
}

const plain = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
/** The chart library mixes its own transparency, so it needs plain hex colours. */
const faded = (hex: string, alpha: string) => `${hex}${alpha}`;

/** Candles, volume and two moving averages, drawn by TradingView's open-source Lightweight Charts. */
export function PriceChart({ name, daily }: { name: string; daily: Candle[] }) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<Parts | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<PeriodId>("6M");
  const [style, setStyle] = useState<(typeof STYLES)[number]["id"]>("candles");
  const [step, setStep] = useState<(typeof STEPS)[number]["id"]>("day");
  const [shown, setShown] = useState<readonly Average[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  /** Set once someone drags or zooms, so new prices do not pull the view back. */
  const [moved, setMoved] = useState(false);

  const candles = useMemo(() => (step === "week" ? weeklyCandles(daily) : daily), [daily, step]);
  const last = candles.length - 1;
  const first = useMemo(() => {
    const start = daily[baseIndex(daily.map(({ date }) => date), period)].date;
    return Math.max(0, candles.findIndex(({ date }) => date >= start));
  }, [daily, candles, period]);

  useEffect(() => {
    let active = true;
    let chart: IChartApi | undefined;
    import("lightweight-charts")
      .then((library) => {
        if (!active || !box.current) return;
        chart = library.createChart(box.current, {
          autoSize: true,
          localization: { locale: "en-IN", priceFormatter: (price: number) => plain.format(price) },
          rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.06, bottom: 0.24 } },
          timeScale: {
            borderVisible: false,
            fixLeftEdge: true,
            lockVisibleTimeRangeOnResize: true,
            minBarSpacing: 0.5,
          },
          // The page keeps its own scrolling: up and down on touch, and the wheel without Ctrl.
          handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
          handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
        });
        const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false } as const;
        const volume = chart.addSeries(library.HistogramSeries, { ...quiet, priceScaleId: "volume", priceFormat: { type: "volume" } });
        volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
        const average = () => chart!.addSeries(library.LineSeries, { ...quiet, lineWidth: 2 });
        const made: Parts = {
          chart,
          volume,
          line: chart.addSeries(library.AreaSeries, { lineWidth: 2 }),
          candles: chart.addSeries(library.CandlestickSeries, { borderVisible: false }),
          averages: { 20: average(), 50: average() },
        };
        chart.subscribeCrosshairMove(({ time, logical }) => setCursor(time === undefined || logical === undefined ? null : logical));
        setParts(made);
        setFailed(false);
      })
      .catch((error: unknown) => {
        console.warn("The chart did not load:", error);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      chart?.remove();
      setParts(null);
    };
  }, []);

  useEffect(() => {
    if (!parts) return;
    const [up, down, ink, muted, line, strong] = ["up", "down", "ink", "ink-2", "line", "line-strong"].map(colour);
    const rising = candles[last].close >= candles[first].close ? up : down;
    parts.chart.applyOptions({
      layout: {
        background: { color: "transparent" },
        textColor: muted,
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: 12,
        // The logo is a link inside the focusable chart, where screen readers miss it. The credit below replaces it.
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: line } },
      crosshair: {
        vertLine: { color: strong, labelBackgroundColor: ink },
        horzLine: { color: strong, labelBackgroundColor: ink },
      },
    });
    parts.candles.applyOptions({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, visible: style === "candles" });
    parts.line.applyOptions({
      lineColor: rising,
      topColor: faded(rising, "38"),
      bottomColor: faded(rising, "00"),
      visible: style === "line",
    });
    for (const length of AVERAGES) {
      parts.averages[length].applyOptions({ color: colour(`average-${length}`), visible: shown.includes(length) });
      parts.averages[length].setData(
        movingAverage(candles, length).flatMap((value, i) => (value === null ? [] : { time: candles[i].date, value })),
      );
    }
    parts.candles.setData(candles.map(({ date, open, high, low, close }) => ({ time: date, open, high, low, close })));
    parts.line.setData(candles.map(({ date, close }) => ({ time: date, value: close })));
    parts.volume.setData(
      candles.map(({ date, open, close, volume }) => ({
        time: date,
        value: volume,
        color: faded(close >= open ? up : down, "66"),
      })),
    );
  }, [parts, candles, first, last, style, shown, theme]);

  useEffect(() => {
    if (parts && !moved) parts.chart.timeScale().setVisibleLogicalRange({ from: first - 0.5, to: last + 1 });
  }, [parts, first, last, moved]);

  /** Below 1 zooms in, above 1 zooms out. The newest visible candle stays where it is. */
  const zoom = (factor: number) => {
    const scale = parts?.chart.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return;
    const width = Math.max(5, Math.min(candles.length, (range.to - range.from) * factor));
    const from = Math.max(-0.5, range.to - width);
    scale.setVisibleLogicalRange({ from, to: Math.min(last + 1, from + width) });
    setMoved(true);
  };
  const reset = () => {
    // The price axis can be stretched by hand, so it goes back to fitting the prices too.
    parts?.chart.priceScale("right").applyOptions({ autoScale: true });
    parts?.chart.timeScale().setVisibleLogicalRange({ from: first - 0.5, to: last + 1 });
    setMoved(false);
  };
  const noteMove = () => {
    const range = parts?.chart.timeScale().getVisibleLogicalRange();
    if (range && (Math.abs(range.from - first + 0.5) > 0.6 || Math.abs(range.to - last - 1) > 0.6)) setMoved(true);
  };

  const zoomer = useRef(zoom);
  useEffect(() => {
    zoomer.current = zoom;
  });
  useEffect(() => {
    const element = box.current;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomer.current(event.deltaY > 0 ? 1.15 : 1 / 1.15);
    };
    element?.addEventListener("wheel", onWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onWheel);
  }, []);

  const at = Math.min(cursor ?? last, last);
  const candle = candles[at];
  const before = candles[at - 1];
  const change = percentChange(before ? before.close : candle.open, candle.close);

  const pointAt = (index: number) => {
    const target = Math.max(0, Math.min(last, index));
    setCursor(target);
    if (!parts) return;
    const scale = parts.chart.timeScale();
    const range = scale.getVisibleLogicalRange();
    if (range && (target < range.from || target > range.to)) {
      const width = range.to - range.from;
      const from = target < range.from ? target - 0.5 : target + 0.5 - width;
      scale.setVisibleLogicalRange({ from, to: from + width });
      setMoved(true);
    }
    parts.chart.setCrosshairPosition(candles[target].close, candles[target].date, style === "line" ? parts.line : parts.candles);
  };
  const letGo = () => {
    setCursor(null);
    parts?.chart.clearCrosshairPosition();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const jump = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[event.key];
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (jump) pointAt(at + jump);
    else if (event.key === "Home") pointAt(first);
    else if (event.key === "End") pointAt(last);
    else if (event.key === "+" || event.key === "=") zoom(1 / 1.4);
    else if (event.key === "-") zoom(1.4);
    else if (event.key === "0") reset();
    else if (event.key === "Escape") letGo();
    else return;
    event.preventDefault();
  };

  return (
    <section aria-label="Price history" className="mt-8">
      <div className="flex flex-wrap items-center gap-2.5">
        <Segmented
          legend="Period"
          options={PERIODS}
          value={period}
          onChange={(next) => {
            setPeriod(next);
            setMoved(false);
          }}
          className="max-sm:w-full"
        />
        <Segmented
          legend="Candle length"
          options={STEPS}
          value={step}
          onChange={(next) => {
            setStep(next);
            setCursor(null);
            setMoved(false);
          }}
          className="max-sm:grow"
        />
        <Segmented legend="Chart style" options={STYLES} value={style} onChange={setStyle} className="max-sm:grow" />
        <div role="group" aria-label="Moving averages" className="flex flex-wrap gap-2 max-sm:w-full">
          {AVERAGES.map((length) => (
            <button
              key={length}
              type="button"
              aria-pressed={shown.includes(length)}
              onClick={() => setShown((now) => (now.includes(length) ? now.filter((each) => each !== length) : [...now, length]))}
              className="flex h-10 items-center justify-center gap-2 rounded-control border border-line px-3 whitespace-nowrap max-sm:grow text-sm text-ink-2 transition-colors hover:text-ink aria-pressed:border-line-strong aria-pressed:bg-surface-2 aria-pressed:text-ink"
            >
              <span aria-hidden className="h-0.5 w-3.5" style={{ background: `var(--average-${length})` }} />
              {length}-{step} average
            </button>
          ))}
        </div>
        <div className="ml-auto flex">
          <IconButton label="Zoom in" onClick={() => zoom(1 / 1.4)}>
            <ZoomIn aria-hidden />
          </IconButton>
          <IconButton label="Zoom out" onClick={() => zoom(1.4)}>
            <ZoomOut aria-hidden />
          </IconButton>
          <IconButton label="Reset the chart" onClick={reset}>
            <RotateCcw aria-hidden />
          </IconButton>
        </div>
      </div>

      <dl
        data-testid="chart-readout"
        className="num mt-4 flex min-h-12 flex-wrap items-baseline gap-x-4 text-sm sm:min-h-6 [&_dt]:text-ink-2 [&>div]:flex [&>div]:gap-1.5"
      >
        <div>
          <dt className="sr-only">{step === "week" ? "Week ending" : "Session"}</dt>
          <dd className="font-medium">{formatDate(candle.date)}</dd>
        </div>
        {(["open", "high", "low", "close"] as const).map((part) => (
          <div key={part}>
            <dt className="capitalize">{part}</dt>
            <dd>{plain.format(candle[part])}</dd>
          </div>
        ))}
        <div>
          <dt className="sr-only">Change</dt>
          <dd>
            <Change value={change} />
          </dd>
        </div>
        <div>
          <dt>Volume</dt>
          <dd>{formatVolume(candle.volume)}</dd>
        </div>
      </dl>

      <div
        role="slider"
        tabIndex={0}
        aria-label={`${name} price chart. Left and right arrow keys read each ${step}, plus and minus zoom.`}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at}
        aria-valuetext={`${formatDate(candle.date)}, close ${formatPrice(candle.close)}, ${formatPercent(change)}`}
        onKeyDown={onKeyDown}
        onBlur={letGo}
        onPointerUp={noteMove}
        onTouchEnd={noteMove}
        className="relative mt-2 h-80 md:h-[26rem]"
      >
        <div ref={box} className="absolute inset-0" />
        {!parts && (
          <div className={cx("absolute inset-0 grid place-items-center", !failed && "skeleton")}>
            {failed && <p className="text-ink-2">The chart did not load. The figures on this page still work; reload to try again.</p>}
          </div>
        )}
      </div>
      <p className="mt-2 text-sm text-ink-2">
        Drawn with{" "}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
          TradingView Lightweight Charts™
        </a>
        . Copyright © 2025 TradingView, Inc.
      </p>
    </section>
  );
}
