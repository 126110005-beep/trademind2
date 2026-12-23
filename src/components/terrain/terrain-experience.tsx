"use client";

import { AnimatePresence, domAnimation, LazyMotion, m, MotionConfig } from "framer-motion";
import { Hand, Maximize2, Minimize2, RotateCcw, RotateCw, Scan, ZoomIn, ZoomOut } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatPercent, formatPrice } from "@/lib/format";
import type { SectorId } from "@/lib/market/types";
import { findStock, SECTORS, stockPath } from "@/lib/market/universe";
import {
  buildFrame,
  METRICS,
  PERIODS,
  supportsMetric,
  type MetricId,
  type PeriodId,
  type SectorFilter,
  type TerrainFrame,
} from "@/lib/market/terrain";
import type { DataStamp as Stamp } from "@/lib/market/summary";
import { useTheme, type Theme } from "../shell/preferences";
import { DataStamp } from "../ui/data-stamp";
import { IconButton } from "../ui/icon-button";
import { Segmented } from "../ui/segmented";
import type { Insets } from "./camera";
import { HeatMap } from "./heat-map";
import { InfoCard } from "./info-card";
import type { SceneColours } from "./ridge-field";
import type { TerrainHandle } from "./terrain-scene";
import type { Spot } from "./types";
import { useCapability, useMediaQuery } from "./use-device";
import { useMarketData } from "@/lib/market/use-market-data";

const TerrainScene = dynamic(() => import("./terrain-scene"), { ssr: false, loading: () => <Loading /> });

type View = "3d" | "2d";
const VIEW_KEY = "terrain-view";
const VIEWS = [
  { id: "3d", label: "3D", name: "3D terrain" },
  { id: "2d", label: "2D", name: "2D heat map" },
] as const;

/** Long enough to see where the camera is going, short enough not to feel like waiting. */
const GLIDE_MS = 650;

function savedView(): View | null {
  try {
    const value = localStorage.getItem(VIEW_KEY);
    return value === "3d" || value === "2d" ? value : null;
  } catch {
    return null;
  }
}

export function TerrainExperience({ stamp, children }: { stamp: Stamp; children: ReactNode }) {
  const router = useRouter();
  const theme = useTheme();
  const capability = useCapability();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const wide = useMediaQuery("(min-width: 768px)");
  const { dataset, failed, retry } = useMarketData();

  const [period, setPeriod] = useState<PeriodId>("1Y");
  const [metric, setMetric] = useState<MetricId>("change");
  const [sector, setSector] = useState<SectorFilter>("all");
  const [choice, setChoice] = useState<View | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const [ready, setReady] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [zoomHint, setZoomHint] = useState(false);
  const [visit, setVisit] = useState(0);

  const scene = useRef<TerrainHandle>(null);
  const card = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);

  const view: View | undefined =
    capability === undefined
      ? undefined
      : capability === "none"
        ? "2d"
        : (choice ?? savedView() ?? (capability === "weak" ? "2d" : "3d"));
  const animate = !reducedMotion;

  const metrics = useMemo(() => METRICS.filter(({ id }) => !dataset || supportsMetric(dataset, id)), [dataset]);
  const sectors = useMemo(() => {
    const present = SECTORS.filter(({ id }) => dataset?.stocks.some((stock) => findStock(stock.symbol)?.sector === id));
    return [{ id: "all" as SectorFilter, name: "All sectors", label: "All" }].concat(
      present.map(({ id, name }) => ({ id, name, label: name })),
    );
  }, [dataset]);
  const frame = useMemo(
    () => dataset && buildFrame(dataset, { period, metric, sector }),
    [dataset, period, metric, sector],
  );
  const colours = useMemo(() => readColours(theme), [theme]);
  const insets = useInsets(top, bottom, wide, expanded);

  // Next.js keeps this page alive in the background after navigation, but its WebGL context is gone.
  // Leaving clears the selection and gives the scene a fresh canvas for the way back.
  useEffect(
    () => () => {
      clearTimeout(opening.current);
      clearTimeout(hintTimer.current);
      setSelected(null);
      setSpot(null);
      setExpanded(false);
      setReady(false);
      setVisit((count) => count + 1);
    },
    [],
  );

  useEffect(() => {
    if (!expanded) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => void (document.body.style.overflow = overflow);
  }, [expanded]);

  const row = frame && spot ? frame.rows.find(({ stock }) => stock.symbol === spot.symbol) : undefined;
  const pinned = selected !== null && spot?.symbol === selected;

  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setSpot(null);
    setSelected(null);
  };

  const select = (symbol: string) => {
    if (!frame) return;
    setSelected(symbol);
    setSpot({ symbol, index: frame.points.length - 1 });
  };

  const open = (symbol: string) => {
    clearTimeout(opening.current);
    router.prefetch(stockPath(symbol));
    opening.current = setTimeout(() => router.push(stockPath(symbol)), animate ? GLIDE_MS : 0);
  };

  const pick = (next: Spot, pointer: string) => {
    if (pointer === "mouse") {
      // Hovering already showed the details, so a click means "take me there".
      setSelected(next.symbol);
      setSpot(next);
      open(next.symbol);
    } else if (selected === next.symbol) {
      router.push(stockPath(next.symbol));
    } else {
      setSelected(next.symbol);
      setSpot(next);
    }
  };

  const point = (next: Spot | null) => {
    if (selected && next === null) return;
    if (selected && next && next.symbol !== selected) return;
    setSpot(next);
  };

  const clear = () => {
    setSelected(null);
    setSpot(null);
  };

  const reset = () => {
    clear();
    scene.current?.reset();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!frame || event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    const handled = keyAction(event.key);
    if (handled) event.preventDefault();
  };

  const keyAction = (key: string): boolean => {
    if (!frame) return false;
    const last = frame.points.length - 1;
    const at = spot ? frame.rows.findIndex(({ stock }) => stock.symbol === spot.symbol) : -1;
    const moveTo = (rowIndex: number, index: number) => {
      const next = { symbol: frame.rows[rowIndex].stock.symbol, index };
      setSpot(next);
      if (selected) setSelected(next.symbol);
      setAnnouncement(describe(frame, next));
    };
    const index = spot?.index ?? last;
    switch (key) {
      // Rows run front to back, so "up" goes deeper into the scene.
      case "ArrowUp":
        moveTo(at < 0 ? frame.rows.length - 1 : Math.max(0, at - 1), index);
        return true;
      case "ArrowDown":
        moveTo(at < 0 ? frame.rows.length - 1 : Math.min(frame.rows.length - 1, at + 1), index);
        return true;
      case "ArrowLeft":
        moveTo(Math.max(at, 0), Math.max(0, index - 1));
        return true;
      case "ArrowRight":
        moveTo(Math.max(at, 0), Math.min(last, index + 1));
        return true;
      case "Enter":
        if (!spot) return false;
        setSelected(spot.symbol);
        open(spot.symbol);
        return true;
      case "+":
      case "=":
        scene.current?.zoom(1);
        return true;
      case "-":
        scene.current?.zoom(-1);
        return true;
      case "[":
        scene.current?.rotate(-20);
        return true;
      case "]":
        scene.current?.rotate(20);
        return true;
      case "0":
        reset();
        return true;
      case "Escape":
        if (spot || selected) {
          clear();
          return true;
        }
        if (expanded) setExpanded(false);
        return expanded;
      default:
        return false;
    }
  };

  const onPlainWheel = () => {
    // Someone who has used the terrain and then scrolls over it probably wants to zoom.
    if (!touched.current) return;
    setZoomHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setZoomHint(false), 1600);
  };

  const live = dataset ? { status: dataset.status, asOf: dataset.asOf } : stamp;
  const is3d = view === "3d";

  return (
    <section
      aria-label="Market terrain"
      className={cx(
        "bg-linear-to-b from-bg to-bg-deep",
        expanded ? "fixed inset-0 z-50 flex flex-col" : "relative flex flex-col",
        is3d && !expanded && "md:h-[clamp(38rem,calc(100dvh-3.5rem),62rem)]",
      )}
    >
      <div
        ref={top}
        className="pointer-events-none relative z-10 w-fit px-4 pt-6 md:px-8 md:pt-8"
      >
        {expanded ? (
          <h2 className="text-xl">Market terrain</h2>
        ) : (
          <>
            {children}
            <p className="mt-2.5 max-w-xl text-ink-2">
              {view === "2d"
                ? "Each row is one NSE stock over time. Green is above where it started, red is below. Choose a row to open that stock."
                : "Each ridge is one NSE stock over time. Green rises above where it started, red falls below. Drag to look around, then choose a ridge to open that stock."}
            </p>
          </>
        )}
        <DataStamp {...live} className="pointer-events-auto mt-3" />
      </div>

      <div
        ref={stage}
        role={is3d ? "application" : undefined}
        tabIndex={is3d ? 0 : undefined}
        aria-label={
          is3d
            ? "3D market terrain. Up and down arrows change stock, left and right move through time, Enter opens the stock, plus and minus zoom, square brackets turn, 0 resets."
            : undefined
        }
        onKeyDown={is3d ? onKeyDown : undefined}
        onPointerDown={() => (touched.current = true)}
        data-ready={is3d && ready ? "true" : undefined}
        className={cx(
          is3d
            ? "relative min-h-0 max-md:h-[48svh] max-md:min-h-84 max-md:[&_canvas]:mask-t-from-92% md:absolute md:inset-0 [&_canvas]:cursor-grab focus-visible:-outline-offset-2"
            : "relative mx-auto w-full max-w-6xl px-4 pt-6 md:px-8",
          expanded && (is3d ? "max-md:h-auto max-md:flex-1" : "flex-1 overflow-y-auto"),
        )}
      >
        {failed ? (
          <LoadFailed retry={retry} />
        ) : !frame || !dataset || view === undefined ? (
          <Loading />
        ) : is3d ? (
          <TerrainScene
            key={visit}
            ref={scene}
            frame={frame}
            colours={colours}
            insets={insets}
            spot={spot}
            selected={selected}
            animate={animate}
            panMode={panMode}
            expanded={expanded}
            card={card}
            marker={marker}
            onPoint={point}
            onPick={pick}
            onClear={clear}
            onSector={filter<SectorId>(setSector)}
            onSelect={select}
            onReady={() => setReady(true)}
            onPlainWheel={onPlainWheel}
          />
        ) : (
          <HeatMap frame={frame} spot={spot} onPoint={point} />
        )}

        {is3d && (
          <div ref={marker} aria-hidden className="pointer-events-none invisible absolute top-0 left-0">
            <span data-testid="terrain-marker" className="absolute size-3 -translate-1/2 rounded-full border-2 border-bg bg-ink" />
          </div>
        )}

        <LazyMotion features={domAnimation}>
          <MotionConfig reducedMotion="user">
            <AnimatePresence>
              {row && spot && dataset && frame && (is3d || wide) && (
                <m.div
                  key="card"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className={cx(
                    "z-20",
                    is3d
                      ? "absolute max-md:inset-x-3 max-md:bottom-0 md:top-0 md:left-0"
                      : "fixed right-6 bottom-6",
                    !pinned && "pointer-events-none",
                  )}
                >
                  <InfoCard
                    ref={card}
                    dataset={dataset}
                    frame={frame}
                    row={row}
                    index={spot.index}
                    pinned={pinned}
                    onClose={clear}
                  />
                </m.div>
              )}
              {zoomHint && (
                <m.p
                  key="hint"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="glass pointer-events-none absolute bottom-40 left-1/2 z-20 -translate-x-1/2 px-4 py-2 text-sm"
                >
                  Hold Ctrl or ⌘ while scrolling to zoom
                </m.p>
              )}
            </AnimatePresence>
          </MotionConfig>
        </LazyMotion>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </div>

      {is3d && frame && (
        <div
          role="toolbar"
          aria-label="3D view"
          className="z-10 flex items-center justify-between px-3 md:absolute md:top-1/2 md:right-4 md:-translate-y-1/2 md:flex-col md:rounded-control md:border md:border-line md:bg-surface md:p-1"
        >
          <IconButton label="Zoom in" onClick={() => scene.current?.zoom(1)}>
            <ZoomIn aria-hidden />
          </IconButton>
          <IconButton label="Zoom out" onClick={() => scene.current?.zoom(-1)}>
            <ZoomOut aria-hidden />
          </IconButton>
          <IconButton label="Turn left" onClick={() => scene.current?.rotate(-30)}>
            <RotateCcw aria-hidden />
          </IconButton>
          <IconButton label="Turn right" onClick={() => scene.current?.rotate(30)}>
            <RotateCw aria-hidden />
          </IconButton>
          <IconButton label="Drag to move" aria-pressed={panMode} onClick={() => setPanMode((on) => !on)}>
            <Hand aria-hidden />
          </IconButton>
          <IconButton label="Reset view" onClick={reset}>
            <Scan aria-hidden />
          </IconButton>
          <IconButton
            label={expanded ? "Exit full window" : "Fill the window"}
            aria-pressed={expanded}
            onClick={() => setExpanded((on) => !on)}
          >
            {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          </IconButton>
        </div>
      )}

      <div
        ref={bottom}
        className={cx(
          "relative z-10 px-4 pt-3 pb-5 md:px-8",
          is3d && "md:pointer-events-none md:mt-auto",
          !is3d && "mx-auto w-full max-w-6xl",
        )}
      >
        <p className="mb-3 min-h-5 text-sm text-ink-2" data-testid="legend">
          {frame && legend(frame, is3d)}
        </p>
        <div className="flex flex-wrap items-center gap-2 *:pointer-events-auto max-md:gap-2.5">
          <div className="no-scrollbar overflow-x-auto max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:px-4">
            <Segmented
              legend="Sector"
              options={sectors}
              value={sector}
              onChange={filter(setSector)}
              className="max-md:w-max"
            />
          </div>
          <Segmented legend="Ridge height" options={metrics} value={metric} onChange={filter(setMetric)} className="max-md:w-full" />
          <Segmented legend="Period" options={PERIODS} value={period} onChange={filter(setPeriod)} className="max-md:flex-1" />
          {capability !== "none" && (
            <Segmented
              legend="View"
              options={VIEWS}
              value={view ?? "3d"}
              onChange={(next) => {
                setChoice(next);
                setSpot(null);
                setSelected(null);
                setReady(false);
                try {
                  localStorage.setItem(VIEW_KEY, next);
                } catch {
                  // The choice still applies to this visit.
                }
              }}
              className="md:ml-auto"
            />
          )}
        </div>
        {capability === "none" && (
          <p className="mt-3 text-sm text-ink-2">This browser has no WebGL 2, so the terrain is shown from above in 2D.</p>
        )}
        {dataset && dataset.missing.length > 0 && (
          <p className="mt-3 text-sm text-ink-2">Not available from NSE right now: {dataset.missing.join(", ")}.</p>
        )}
      </div>
    </section>
  );
}

function describe(frame: TerrainFrame, { symbol, index }: Spot): string {
  const row = frame.rows.find(({ stock }) => stock.symbol === symbol);
  if (!row) return "";
  return `${row.stock.name}, ${formatDate(frame.points[index].date)}: ${formatPrice(row.prices[index])}, ${formatPercent(row.changes[index], 1)}`;
}

function legend(frame: TerrainFrame, is3d: boolean): string {
  const measure = is3d ? "Height" : "Colour strength";
  const since = formatDate(frame.points[0].date);
  if (frame.metric === "change") return `${measure} is the price change since ${since}. The strongest sectors are ${is3d ? "at the back" : "at the top"}.`;
  if (frame.metric === "volume")
    return `${measure} is shares traded, as a multiple of each stock's own normal day. Green days closed higher, red days lower.`;
  return `${measure} is estimated market cap. Green is up since ${since}, red is down.`;
}

/** The theme is only a cue to read again: the CSS variables hold the actual values. */
function readColours(theme: Theme): SceneColours {
  if (typeof document === "undefined" || document.documentElement.dataset.theme !== theme) {
    return { up: "#22b583", down: "#e4545f", low: "#22324a", crest: "#f0f6ff", grid: "#33486a", background: "#0b1422" };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    up: read("--scene-up"),
    down: read("--scene-down"),
    low: read("--scene-low"),
    crest: read("--scene-crest"),
    grid: read("--scene-grid"),
    background: read("--bg-deep"),
  };
}

/** Room taken by the heading and controls, which float over the scene on wide screens. */
function useInsets(
  top: RefObject<HTMLElement | null>,
  bottom: RefObject<HTMLElement | null>,
  wide: boolean,
  expanded: boolean,
): Insets {
  const [covered, setCovered] = useState({ top: 0, right: 0, bottom: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const next = {
        top: top.current?.offsetHeight ?? 0,
        right: top.current?.offsetWidth ?? 0,
        bottom: bottom.current?.offsetHeight ?? 0,
      };
      setCovered((now) =>
        now.top === next.top && now.right === next.right && now.bottom === next.bottom ? now : next,
      );
    });
    for (const element of [top.current, bottom.current]) if (element) observer.observe(element);
    return () => observer.disconnect();
  }, [top, bottom, expanded]);
  return useMemo(
    () =>
      wide
        ? {
            top: 36,
            bottom: covered.bottom + 34,
            left: 64,
            right: 190,
            heading: { right: covered.right + 24, bottom: covered.top + 20 },
          }
        : { top: 10, bottom: 30, left: 22, right: 104, heading: { right: 0, bottom: 0 } },
    [wide, covered],
  );
}

function Loading() {
  return (
    <div className="grid h-full min-h-88 place-items-center md:min-h-[inherit]" role="status">
      <span className="sr-only">Loading the terrain</span>
      <span aria-hidden className="grid w-3/5 max-w-2xl gap-3">
        {[62, 84, 48, 73, 90, 55].map((width) => (
          <span key={width} className="skeleton h-3" style={{ width: `${width}%` }} />
        ))}
      </span>
    </div>
  );
}

function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <div className="grid h-full min-h-88 place-content-center justify-items-center gap-4 px-6 text-center" role="alert">
      <p>Market data didn&apos;t load. Check your connection, then try again.</p>
      <button
        type="button"
        onClick={retry}
        className="h-11 rounded-control bg-accent px-5 font-medium text-accent-ink"
      >
        Try again
      </button>
    </div>
  );
}
