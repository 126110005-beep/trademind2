"use client";

import Link from "next/link";
import type { PointerEvent } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatMonth, formatPercent } from "@/lib/format";
import { stockPath } from "@/lib/market/universe";
import type { TerrainFrame, TerrainRow } from "@/lib/market/terrain";
import type { Spot } from "./types";

/**
 * The terrain seen from straight above: same rows, same time axis, height shown as colour strength.
 * Plain links and CSS gradients, so it works without WebGL and with a keyboard.
 */
export function HeatMap({
  frame,
  spot,
  onPoint,
}: {
  frame: TerrainFrame;
  spot: Spot | null;
  onPoint: (spot: Spot | null) => void;
}) {
  const last = frame.points.length - 1;
  const ticks = [0, Math.round(last / 2), last];

  const read = (row: TerrainRow) => (event: PointerEvent<HTMLElement>) => {
    const strip = event.currentTarget.querySelector("[data-strip]")!.getBoundingClientRect();
    const share = Math.max(0, Math.min(0.9999, (event.clientX - strip.left) / strip.width));
    onPoint({ symbol: row.stock.symbol, index: Math.floor(share * frame.points.length) });
  };

  return (
    <div data-testid="heat-map" onPointerLeave={() => onPoint(null)} className="w-full">
      <div className="space-y-3">
        {frame.sectors.map((sector) => {
          const rows = frame.rows.filter(({ stock }) => stock.sector === sector.id);
          return (
            <section key={sector.id} aria-label={sector.name}>
              {frame.sectors.length > 1 && (
                <h3 className="mb-1 text-xs font-medium tracking-normal text-ink-2">{sector.name}</h3>
              )}
              <ul>
                {rows.map((row) => (
                  <li key={row.stock.symbol}>
                    <Link
                      href={stockPath(row.stock.symbol)}
                      onPointerMove={read(row)}
                      onFocus={() => onPoint({ symbol: row.stock.symbol, index: last })}
                      className="group grid grid-cols-[6.5rem_1fr_4.25rem] items-center gap-3 max-md:min-h-9 md:h-[22px]"
                    >
                      <span className="ticker truncate text-xs group-hover:text-accent">{row.stock.symbol}</span>
                      <span
                        data-strip
                        aria-hidden
                        className="relative h-full py-px"
                      >
                        <span className="block h-full rounded-[2px]" style={{ background: strip(row, frame) }} />
                        {spot?.symbol === row.stock.symbol && (
                          <span
                            className="absolute inset-y-0 w-0.5 bg-ink"
                            style={{ left: `${((spot.index + 0.5) / frame.points.length) * 100}%` }}
                          />
                        )}
                      </span>
                      <span
                        className={cx("num text-right text-xs", row.changes[last] >= 0 ? "text-up" : "text-down")}
                      >
                        {formatPercent(row.changes[last], 1)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <div className="num mt-2 grid grid-cols-[6.5rem_1fr_4.25rem] gap-3 text-xs text-ink-2">
        <span />
        <span className="flex justify-between">
          {ticks.map((tick) => (
            <span key={tick}>
              {frame.period === "1Y" ? formatMonth(frame.points[tick].date) : formatDate(frame.points[tick].date, false)}
            </span>
          ))}
        </span>
        <span />
      </div>
    </div>
  );
}

/** Hard-edged gradient: one band per time point. */
function strip(row: TerrainRow, frame: TerrainFrame): string {
  const width = 100 / row.heights.length;
  const bands = row.heights.map((height, i) => {
    const strength = frame.metric === "change" ? Math.sqrt(Math.abs(row.tones[i])) : Math.sqrt(height / frame.max);
    const colour = row.tones[i] >= 0 ? "--scene-up" : "--scene-down";
    return `color-mix(in oklab, var(${colour}) ${Math.round(strength * 92)}%, var(--surface-2)) ${(i * width).toFixed(2)}% ${((i + 1) * width).toFixed(2)}%`;
  });
  return `linear-gradient(90deg, ${bands.join(", ")})`;
}
