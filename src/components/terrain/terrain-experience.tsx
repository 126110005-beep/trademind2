"use client";

import dynamic from "next/dynamic";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { formatCap, formatDate, formatPercent, formatPrice, formatTimestamp, formatVolume } from "@/lib/format";
import type { DataStamp as Stamp } from "@/lib/market/summary";
import {
  buildFrame,
  METRICS,
  PERIODS,
  supportsMetric,
  type MetricId,
  type PeriodId,
  type SectorFilter,
  type TerrainFrame,
  type TerrainRow,
} from "@/lib/market/terrain";
import type { MarketDataset, SectorId } from "@/lib/market/types";
import { sectorOptions } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { SceneFrame, ScrollRow } from "../scene/scene-frame";
import { SceneLoading } from "../scene/states";
import { StockCard } from "../scene/stock-card";
import { useStage, type Room } from "../scene/use-stage";
import { Segmented } from "../ui/segmented";
import { HeatMap } from "./heat-map";
import type { Spot } from "./types";

const TerrainScene = dynamic(() => import("./terrain-scene"), {
  ssr: false,
  loading: () => <SceneLoading label="Loading: Market terrain" />,
});

/** The right side is for the names of the ridges. */
const ROOM: Room = {
  wide: { top: 36, right: 190, bottom: 34, left: 64 },
  narrow: { top: 10, right: 104, bottom: 30, left: 22 },
};

export function TerrainExperience({ stamp, children }: { stamp: Stamp; children: ReactNode }) {
  const { dataset, failed, retry } = useMarketData();
  const [period, setPeriod] = useState<PeriodId>("1Y");
  const [metric, setMetric] = useState<MetricId>("change");
  const [sector, setSector] = useState<SectorFilter>("all");
  const stage = useStage<Spot>({ viewKey: "terrain-view", room: ROOM });
  const marker = useRef<HTMLDivElement>(null);

  const metrics = useMemo(() => METRICS.filter(({ id }) => !dataset || supportsMetric(dataset, id)), [dataset]);
  const sectors = useMemo(() => sectorOptions(dataset?.stocks), [dataset]);
  const frame = useMemo(
    () => dataset && buildFrame(dataset, { period, metric, sector }),
    [dataset, period, metric, sector],
  );
  const { card, sceneProps } = stage;
  const { spot } = sceneProps;
  const row = frame && spot ? frame.rows.find(({ stock }) => stock.symbol === spot.symbol) : undefined;

  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    stage.clear();
  };

  const onArrow = (key: string): boolean => {
    if (!frame) return false;
    const last = frame.points.length - 1;
    const index = spot?.index ?? last;
    const at = row ? frame.rows.indexOf(row) : -1;
    const moveTo = (rowIndex: number, pointIndex: number) => {
      const next = { symbol: frame.rows[rowIndex].stock.symbol, index: pointIndex };
      stage.moveTo(next, describe(frame, next));
      return true;
    };
    switch (key) {
      // Rows run front to back, so "up" goes deeper into the scene.
      case "ArrowUp":
        return moveTo(at < 0 ? frame.rows.length - 1 : Math.max(0, at - 1), index);
      case "ArrowDown":
        return moveTo(at < 0 ? frame.rows.length - 1 : Math.min(frame.rows.length - 1, at + 1), index);
      case "ArrowLeft":
        return moveTo(Math.max(at, 0), Math.max(0, index - 1));
      case "ArrowRight":
        return moveTo(Math.max(at, 0), Math.min(last, index + 1));
      default:
        return false;
    }
  };

  return (
    <SceneFrame
      stage={stage}
      name="Market terrain"
      heading={children}
      about={{
        "3d": "Each ridge is one NSE stock over time. Green rises above where it started, red falls below. Drag to look around, then choose a ridge to open that stock.",
        "2d": "Each row is one NSE stock over time. Green is above where it started, red is below. Choose a row to open that stock.",
      }}
      stamp={dataset ?? stamp}
      instructions="3D market terrain. Up and down arrows change stock, left and right move through time, Enter opens the stock, plus and minus zoom, square brackets turn, 0 resets."
      onArrow={onArrow}
      failed={failed}
      retry={retry}
      loaded={frame !== undefined && frame !== null}
      flatName="2D heat map"
      scene={
        frame && (
          <>
            <TerrainScene
              key={stage.visit}
              {...sceneProps}
              frame={frame}
              marker={marker}
              onSector={filter<SectorId>(setSector)}
              onSelect={(symbol) => stage.choose({ symbol, index: frame.points.length - 1 })}
            />
            <div ref={marker} aria-hidden className="pointer-events-none invisible absolute top-0 left-0">
              <span
                data-testid="terrain-marker"
                className="absolute size-3 -translate-1/2 rounded-full border-2 border-bg bg-ink"
              />
            </div>
          </>
        )
      }
      flat={frame && <HeatMap frame={frame} spot={spot} onPoint={stage.point} />}
      card={
        row &&
        spot &&
        frame &&
        dataset && (
          <StockCard
            ref={card}
            {...details(dataset, frame, row, spot.index)}
            status={dataset.status}
            pinned={stage.pinned}
            onClose={stage.clear}
          />
        )
      }
      legend={frame && legend(frame, stage.view === "3d")}
      controls={
        <>
          <ScrollRow>
            <Segmented
              legend="Sector"
              options={sectors}
              value={sector}
              onChange={filter(setSector)}
              className="max-md:w-max"
            />
          </ScrollRow>
          <Segmented legend="Ridge height" options={metrics} value={metric} onChange={filter(setMetric)} className="max-md:w-full" />
          <Segmented legend="Period" options={PERIODS} value={period} onChange={filter(setPeriod)} className="max-md:flex-1" />
        </>
      }
      notes={
        dataset &&
        dataset.missing.length > 0 && (
          <p className="mt-3 text-sm text-ink-2">Not available from NSE right now: {dataset.missing.join(", ")}.</p>
        )
      }
    />
  );
}

function details(dataset: MarketDataset, frame: TerrainFrame, row: TerrainRow, index: number) {
  const at = Math.min(index, frame.points.length - 1);
  const point = frame.points[at];
  const weekly = point.to > point.from;
  const sharesCr = dataset.stocks.find(({ symbol }) => symbol === row.stock.symbol)?.sharesCr ?? null;
  const facts: [string, string][] = [[weekly ? "Shares a day" : "Shares traded", formatVolume(row.volumes[at])]];
  if (sharesCr !== null) facts.push(["Market cap (est.)", formatCap(sharesCr * row.prices[at])]);
  facts.push(
    point.to === dataset.dates.length - 1
      ? ["Price at", formatTimestamp(dataset.asOf)]
      : [weekly ? "Week to" : "Close on", formatDate(point.date)],
  );
  return { stock: row.stock, price: row.prices[at], change: row.changes[at], since: frame.points[0].date, facts };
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
