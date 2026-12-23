"use client";

import Link from "next/link";
import { useMemo } from "react";
import { cx } from "@/lib/cx";
import type { BubbleFrame } from "@/lib/market/bubbles";
import { stockPath } from "@/lib/market/universe";
import { Change } from "../ui/change";
import { layoutBubbles } from "./layout";
import type { Spot } from "./types";

interface Props {
  frame: BubbleFrame;
  spot: Spot | null;
  onPoint: (spot: Spot | null) => void;
}

/**
 * The same bubbles seen from straight above, next to a list with the numbers. The list is what
 * keyboards and screen readers use, so nothing here depends on hitting a small circle.
 */
export function BubbleMap({ frame, spot, onPoint }: Props) {
  const layout = useMemo(() => layoutBubbles(frame, 4), [frame]);
  // One scale for all sectors, so sizes can be compared across them.
  const widest = Math.max(...layout.sectors.map(({ r }) => r));

  return (
    <ul
      data-testid="bubble-map"
      onPointerLeave={() => onPoint(null)}
      className={cx("grid gap-x-12 gap-y-8", frame.sectors.length > 1 && "lg:grid-cols-2")}
    >
      {frame.sectors.map((sector) => {
        const ring = layout.sectors.find(({ id }) => id === sector.id)!;
        const placed = layout.bubbles.filter(({ bubble }) => bubble.stock.sector === sector.id);
        return (
          <li key={sector.id} className="border-t border-line pt-4">
            <h2 className="flex items-baseline justify-between text-lg">
              {sector.name} <Change value={sector.change} digits={1} className="text-base font-medium" />
            </h2>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(9.5rem,0.85fr)] items-center gap-5">
              <svg
                aria-hidden
                viewBox={[ring.x - widest, ring.z - widest, widest * 2, widest * 2].map((value) => value.toFixed(3)).join(" ")}
                className="w-full max-w-60 justify-self-center"
              >
                {placed.map(({ x, z, r, tone, bubble }) => {
                  const { symbol } = bubble.stock;
                  const away = spot !== null && spot.symbol !== symbol;
                  return (
                    <Link key={symbol} href={stockPath(symbol)} tabIndex={-1} onPointerEnter={() => onPoint({ symbol })}>
                      <circle
                        cx={x}
                        cy={z}
                        r={r}
                        className={cx("transition-opacity", away && "opacity-35")}
                        style={{ fill: fill(tone) }}
                      />
                    </Link>
                  );
                })}
              </svg>
              <ul className="text-sm">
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
          </li>
        );
      })}
    </ul>
  );
}

const fill = (tone: number) =>
  `color-mix(in oklab, var(${tone >= 0 ? "--scene-up" : "--scene-down"}) ${Math.round((0.2 + 0.8 * Math.abs(tone) ** 0.7) * 100)}%, var(--scene-low))`;
