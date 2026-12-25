"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cx } from "@/lib/cx";
import { bubbleTone, type BubbleFrame } from "@/lib/market/bubbles";
import { stockPath } from "@/lib/market/universe";
import { useMediaQuery } from "../scene/use-device";
import { Change } from "../ui/change";
import { layoutFlat } from "./layout";
import { AIR, extentOf, insideFont, placeNames, type NameLayout, type PlacedName } from "./names";
import type { Spot } from "./types";

/**
 * Where the list of stocks stands beside its picture: from this width of the whole page the two sit side
 * by side in each sector, and below it the picture is as wide as the page, with every move shown.
 */
const BESIDE = "(min-width: 26rem)";

const INK = { fontFamily: "inherit", fontStretch: "86%", fontWeight: 640 } as const;
/** The inside of a bubble is written on the crest colour, so it reads on any strength of green or red. */
const fill = (tone: number) =>
  `color-mix(in oklab, var(${tone >= 0 ? "--scene-up" : "--scene-down"}) ${Math.round((0.35 + 0.6 * Math.abs(tone) ** 0.5) * 100)}%, var(--scene-low))`;

/** The width and height of an element in pixels, kept up to date as they change. Zero until laid out. */
function useBox<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      setSize((now) => (Math.abs(now.width - width) < 0.5 && Math.abs(now.height - height) < 0.5 ? now : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [box, size] as const;
}

interface Props {
  frame: BubbleFrame;
  spot: Spot | null;
  onPoint: (spot: Spot | null) => void;
}

/**
 * The same bubbles seen from straight above, next to a list with the numbers. Each bubble carries its
 * ticker where it fits; the others have theirs in a column beside the group, in the same order down the page,
 * each joined to its own bubble by a line. On a phone every name in that column is followed by its stock's
 * move. The list is what keyboards and screen readers use, so nothing here depends on hitting a small circle.
 */
export function BubbleMap({ frame, spot, onPoint }: Props) {
  const several = frame.sectors.length > 1;
  const beside = useMediaQuery(BESIDE);

  return (
    <ul
      data-testid="bubble-map"
      onPointerLeave={() => onPoint(null)}
      className={cx("grid gap-x-12 gap-y-8", several && "md:grid-cols-2")}
    >
      {frame.sectors.map((sector) => {
        // Laid out again for the flat view, which stands every bubble level in rows of its own size.
        const placed = layoutFlat(sector.bubbles.map((bubble) => ({ bubble, tone: bubbleTone(bubble.change, frame.span), change: bubble.change })));
        return (
          <li key={sector.id} className="border-t border-line pt-4">
            <h2 className="flex items-baseline justify-between text-lg">
              {sector.name} <Change value={sector.change} digits={1} className="text-base font-medium" />
            </h2>
            <Sector placed={placed} beside={beside} sector={sector} spot={spot} onPoint={onPoint} />
          </li>
        );
      })}
    </ul>
  );
}

interface SectorProps extends Pick<Props, "spot" | "onPoint"> {
  placed: PlacedName[];
  beside: boolean;
  sector: BubbleFrame["sectors"][number];
}

/** A sector's picture, every bubble in it named, and its list of stocks with their moves. */
function Sector({ placed, beside, sector, spot, onPoint }: SectorProps) {
  const [roomRef, room] = useBox<HTMLDivElement>();
  const [listRef, list] = useBox<HTMLUListElement>();
  const moves = !beside;
  const layout = useMemo(
    () =>
      placeNames(placed, {
        // Until the picture's column has been measured, assume a typical one, so that the page does not jump about.
        width: Math.max(room.width || (beside ? 200 : 330), 40),
        // Where the list stands beside it, the picture is never taller than the list, and never shorter.
        // On a phone it has the whole width, and no more height than the list of six stocks under it.
        height: beside ? Math.max(list.height, 120) : Math.max(list.height - 8, 120),
        leastHeight: beside ? list.height : 0,
        moves,
      }),
    [placed, room.width, beside, list.height, moves],
  );

  return (
    <div
      className={cx(
        "mt-2 grid gap-4 sm:gap-5",
        beside
          ? "grid-cols-[minmax(0,1fr)_minmax(8.5rem,0.8fr)] items-center sm:grid-cols-[minmax(0,1fr)_minmax(9.5rem,0.85fr)]"
          : "grid-cols-[minmax(0,1fr)]",
      )}
    >
      <div
        ref={roomRef}
        // The bubbles stand on the left of their room and the names in a column beside them.
        style={{ display: "flex", justifyContent: "flex-start", minWidth: 0 }}
      >
        <Picture layout={layout} showMove={!beside} spot={spot} onPoint={onPoint} />
      </div>
      <ul ref={listRef} className="text-sm">
        {sector.bubbles.map(({ stock, change }) => (
          <li key={stock.symbol}>
            <Link
              href={stockPath(stock.symbol)}
              title={stock.name}
              onPointerEnter={() => onPoint({ symbol: stock.symbol })}
              onFocus={() => onPoint({ symbol: stock.symbol })}
              className={cx(
                "flex min-h-9 items-center justify-between gap-3 hover:text-accent",
                spot?.symbol === stock.symbol && "text-accent",
              )}
            >
              <span className="ticker truncate">{stock.symbol}</span>
              <Change value={change} digits={1} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface PictureProps extends Pick<Props, "spot" | "onPoint"> {
  layout: NameLayout;
  /** Each line ends with the stock's move, on a phone, where the list under the picture is the second showing. */
  showMove: boolean;
}

/**
 * One sector's bubbles and their names, drawn in pixels at the size they are shown, so that a name is
 * exactly as large as it was measured to be. Every bubble and every name is a link to its stock.
 */
function Picture({ layout, showMove, spot, onPoint }: PictureProps) {
  const { width, height, font, bubbles, tags, lines } = layout;
  const focused = spot?.symbol ?? null;
  const away = (symbol: string) => focused !== null && focused !== symbol;
  const quiet = (symbol: string) => cx("transition-opacity", away(symbol) && "opacity-35");
  const point = (symbol: string) => () => onPoint({ symbol });

  return (
    <div data-testid="bubble-picture" style={{ position: "relative", width, height, fontSize: font, flexShrink: 0 }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ position: "absolute", inset: 0, display: "block" }}
      >
        {bubbles.map(({ symbol, x, y, r, tone, inside }) => (
          <g key={symbol}>
            <Link href={stockPath(symbol)} tabIndex={-1} aria-hidden onPointerEnter={point(symbol)} style={{ display: "block", cursor: "pointer" }}>
              <circle
                cx={x}
                cy={y}
                r={r}
                stroke={focused === symbol ? "var(--ink)" : undefined}
                strokeWidth={2}
                className={quiet(symbol)}
                style={{ fill: fill(tone) }}
              />
            </Link>
            {inside && (
              <text
                x={x}
                y={y}
                textAnchor="middle"
                className={cx("pointer-events-none select-none", quiet(symbol))}
                style={{ ...INK, fontSize: insideFont(symbol, font, r), fill: "var(--scene-crest)", dominantBaseline: "central", fontVariantNumeric: "tabular-nums" }}
                data-name={symbol}
              >
                {symbol}
              </text>
            )}
          </g>
        ))}
        {lines.map(({ symbol, fromX, fromY, toX, toY }) => (
          <line
            key={symbol}
            x1={fromX}
            y1={fromY}
            x2={toX}
            y2={toY}
            stroke="var(--line-strong)"
            strokeWidth={1}
            className={cx("transition-opacity", away(symbol) && "opacity-35")}
          />
        ))}
      </svg>
      {tags.map(({ symbol, x, y }) => {
        // The layout keeps this box, around this point, clear of everything else: the name is drawn in it.
        const { half, tall } = extentOf(symbol, showMove);
        return (
          <Link
            key={symbol}
            href={stockPath(symbol)}
            tabIndex={-1}
            aria-hidden
            data-name={symbol}
            onPointerEnter={point(symbol)}
            onPointerLeave={() => onPoint(null)}
            style={{
              ...INK,
              position: "absolute",
              // The layout keeps this box clear of everything else, and the name is written in it, its own
              // width of air in from the left, where the line from its bubble ends.
              left: x,
              top: y - tall * font,
              width: half * 2 * font,
              height: tall * 2 * font,
              paddingLeft: AIR * font,
              fontSize: font,
              fontVariantNumeric: "tabular-nums",
              lineHeight: 1.2,
            }}
            className={cx(
              "flex items-center gap-[0.6em] whitespace-nowrap select-none transition-opacity",
              focused === symbol ? "bg-accent text-accent-ink" : "text-ink",
              away(symbol) && "opacity-35",
            )}
          >
            <span>{symbol}</span>
            {showMove && <Change value={bubbles.find((bubble) => bubble.symbol === symbol)?.change ?? 0} digits={1} />}
          </Link>
        );
      })}
    </div>
  );
}
