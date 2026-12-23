"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { formatCap, formatDate, formatPercent, formatPrice, formatTimestamp } from "@/lib/format";
import { bubbleSizes, buildBubbles, SIZES, type Bubble, type BubbleFrame, type SizeId } from "@/lib/market/bubbles";
import { SPANS, type Span } from "@/lib/market/overview";
import type { DataStamp as Stamp } from "@/lib/market/summary";
import type { SectorFilter } from "@/lib/market/terrain";
import type { MarketDataset } from "@/lib/market/types";
import { isSectorId, sectorOptions } from "@/lib/market/universe";
import { useMarketData } from "@/lib/market/use-market-data";
import { SceneFrame, ScrollRow } from "../scene/scene-frame";
import { SceneLoading } from "../scene/states";
import { StockCard } from "../scene/stock-card";
import { useStage, type Room } from "../scene/use-stage";
import { Segmented } from "../ui/segmented";
import { BubbleMap } from "./bubble-map";
import type { Spot } from "./types";

const BubbleScene = dynamic(() => import("./bubble-scene"), {
  ssr: false,
  loading: () => <SceneLoading label="Loading: Sector bubbles" />,
});

/** The left side is for the numbers on the height scale. */
const ROOM: Room = {
  wide: { top: 28, right: 96, bottom: 30, left: 76 },
  narrow: { top: 8, right: 14, bottom: 34, left: 48 },
};

interface Props {
  stamp: Stamp;
  children: ReactNode;
}

/** Reads the sector from the address, so a sector can be linked to and the back button works. */
export function LinkedBubbles(props: Props) {
  const requested = useSearchParams().get("sector");
  return <BubblesExperience {...props} sector={isSectorId(requested) ? requested : "all"} />;
}

export function BubblesExperience({ stamp, children, sector }: Props & { sector: SectorFilter }) {
  const { dataset, failed, retry } = useMarketData();
  const [span, setSpan] = useState<Span>("1M");
  const [wanted, setSize] = useState<SizeId>("cap");
  const stage = useStage<Spot>({ viewKey: "sectors-view", room: ROOM });
  const { card, sceneProps } = stage;
  const { spot } = sceneProps;

  const sizes = useMemo(() => (dataset ? bubbleSizes(dataset) : SIZES), [dataset]);
  const size = sizes.some(({ id }) => id === wanted) ? wanted : "traded";
  const sectors = useMemo(() => sectorOptions(dataset?.stocks), [dataset]);
  const frame = useMemo(() => dataset && buildBubbles(dataset, { span, size, sector }), [dataset, span, size, sector]);
  const bubble = spot ? frame?.bubbles.find(({ stock }) => stock.symbol === spot.symbol) : undefined;

  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    stage.clear();
  };
  const showSector = filter<SectorFilter>((next) =>
    window.history.replaceState(null, "", next === "all" ? "/sectors" : `/sectors?sector=${next}`),
  );

  const onArrow = (key: string): boolean => {
    if (!frame || frame.bubbles.length === 0) return false;
    const moveTo = (next: Bubble) => {
      stage.moveTo({ symbol: next.stock.symbol }, describe(next));
      return true;
    };
    const { bubbles } = frame;
    const at = bubble ? bubbles.indexOf(bubble) : -1;
    const group = frame.sectors.findIndex(({ id }) => id === bubble?.stock.sector);
    switch (key) {
      case "ArrowRight":
        return moveTo(bubbles[(at + 1) % bubbles.length]);
      case "ArrowLeft":
        return moveTo(bubbles[at <= 0 ? bubbles.length - 1 : at - 1]);
      case "ArrowDown":
        return moveTo(frame.sectors[(group + 1) % frame.sectors.length].bubbles[0]);
      case "ArrowUp":
        return moveTo(frame.sectors[group <= 0 ? frame.sectors.length - 1 : group - 1].bubbles[0]);
      default:
        return false;
    }
  };

  return (
    <SceneFrame
      stage={stage}
      name="Sector bubbles"
      heading={children}
      about={{
        "3d": "Each bubble is one NSE stock, standing with its sector. The ring on the floor is 0%: bubbles above it rose, bubbles below it fell. Drag to look around, then choose a bubble to open that stock.",
        "2d": "Each bubble is one NSE stock, grouped by sector. Green rose, red fell, and stronger colour is a bigger move. Choose a stock to open it.",
      }}
      stamp={dataset ?? stamp}
      instructions="3D sector bubbles. Left and right arrows change stock, up and down change sector, Enter opens the stock, plus and minus zoom, square brackets turn, 0 resets."
      onArrow={onArrow}
      failed={failed}
      retry={retry}
      loaded={Boolean(frame)}
      flatName="2D bubble map"
      scene={
        frame && (
          <BubbleScene key={stage.visit} {...sceneProps} frame={frame} wide={stage.wide} onSector={showSector} />
        )
      }
      flat={frame && <BubbleMap frame={frame} spot={spot} onPoint={stage.point} />}
      card={
        bubble &&
        frame &&
        dataset && (
          <StockCard
            ref={card}
            stock={bubble.stock}
            status={dataset.status}
            price={bubble.price}
            change={bubble.change}
            since={frame.since}
            facts={facts(dataset, frame, bubble)}
            pinned={stage.pinned}
            onClose={stage.clear}
          />
        )
      }
      legend={frame && legend(frame, stage.view === "3d")}
      controls={
        <>
          <ScrollRow>
            <Segmented legend="Sector" options={sectors} value={sector} onChange={showSector} className="max-md:w-max" />
          </ScrollRow>
          <Segmented legend="Bubble size" options={sizes} value={size} onChange={filter(setSize)} className="max-md:w-full" />
          <Segmented legend="Period" options={SPANS} value={span} onChange={filter(setSpan)} className="max-md:flex-1" />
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

function facts(dataset: MarketDataset, frame: BubbleFrame, { capCr, tradedCr }: Bubble): [string, string][] {
  const rows: [string, string][] = [];
  if (capCr !== null) rows.push(["Market cap (est.)", formatCap(capCr)]);
  rows.push([frame.span === "1D" ? "Value traded (est.)" : "Traded a day (est.)", formatCap(tradedCr)]);
  rows.push(["Price at", formatTimestamp(dataset.asOf)]);
  return rows;
}

const describe = ({ stock, price, change }: Bubble) => `${stock.name}: ${formatPrice(price)}, ${formatPercent(change, 1)}`;

function legend(frame: BubbleFrame, is3d: boolean): string {
  const area = frame.size === "cap" ? "estimated market cap" : `closing price times shares traded${frame.span === "1D" ? "" : ", per day"}`;
  const move = `${is3d ? "Height and colour are" : "Colour is"} the price change since ${formatDate(frame.since)}.`;
  const average = frame.sectors.length > 1 ? " Sector figures count each stock equally." : "";
  return `Bubble area is ${area}. ${move}${average}`;
}
