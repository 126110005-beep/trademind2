import type { SectorId } from "@/lib/market/types";
import type { TerrainFrame, TerrainRow } from "@/lib/market/terrain";
import { UNIVERSE } from "@/lib/market/universe";

/** Scene size in world units. Time runs along x, height is y, stocks are stacked along z. */
export const WIDTH = 16;
export const HEIGHT = 4;

/** Every stock keeps the same slot for good, so its ridge travels when the ranking changes. */
const slots = new Map(UNIVERSE.map((stock, index) => [stock.symbol, index]));
export const SLOT_COUNT = UNIVERSE.length;

export interface RidgePlacement {
  slot: number;
  z: number;
  /** Half the ridge's thickness. */
  half: number;
  row: TerrainRow;
}

export interface SceneLayout {
  /** In display order, highest value first and furthest back. */
  ridges: RidgePlacement[];
  sectors: { id: SectorId; name: string; change: number; z: number; from: number; to: number }[];
  depth: number;
  /** Turns a value of the metric into a world height above the floor. */
  toY: (value: number) => number;
  points: number;
}

export function layoutScene(frame: TerrainFrame): SceneLayout {
  const many = frame.sectors.length > 1;
  const pitch = many ? 0.25 : 1.15;
  const gap = many ? 0.34 : 0;
  const depth = frame.rows.length * pitch + (frame.sectors.length - 1) * gap;
  const ridges: RidgePlacement[] = [];
  const sectors: SceneLayout["sectors"] = [];

  let z = -depth / 2;
  let index = 0;
  for (const sector of frame.sectors) {
    const from = z;
    for (let i = 0; i < sector.rows; i += 1, index += 1) {
      const row = frame.rows[index];
      ridges.push({ slot: slots.get(row.stock.symbol)!, z: z + pitch / 2, half: many ? 0.09 : 0.3, row });
      z += pitch;
    }
    sectors.push({ id: sector.id, name: sector.name, change: sector.change, z: (from + z) / 2, from, to: z });
    z += gap;
  }
  const scale = HEIGHT / (frame.max - frame.min);
  return { ridges, sectors, depth, toY: (value) => (value - frame.min) * scale, points: frame.points.length };
}

export const timeToX = (index: number, points: number) => (index / Math.max(points - 1, 1) - 0.5) * WIDTH;

export const crestOf = (layout: SceneLayout, ridge: RidgePlacement, index: number): [number, number, number] => [
  timeToX(index, layout.points),
  layout.toY(ridge.row.heights[index]),
  ridge.z,
];

type Vec = { x: number; y: number; z: number };

/**
 * Finds the ridge under a ray. Each ridge is a thin wall, so the ray is only checked while it is
 * inside that wall's thickness. Works from the same numbers that are drawn, so it is exact.
 */
export function pickRidge(layout: SceneLayout, origin: Vec, dir: Vec): { ridge: RidgePlacement; index: number } | null {
  let best: { ridge: RidgePlacement; index: number } | null = null;
  let bestDistance = Infinity;
  const last = layout.points - 1;

  for (const ridge of layout.ridges) {
    // A little slack makes thin ridges easier to hit.
    const half = ridge.half * 1.2;
    const near = (ridge.z - half - origin.z) / dir.z;
    const far = (ridge.z + half - origin.z) / dir.z;
    const start = Math.max(Math.min(near, far), 0);
    const end = Math.max(near, far);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= bestDistance || end <= start) continue;

    const steps = 10;
    for (let step = 0; step <= steps; step += 1) {
      const distance = start + ((end - start) * step) / steps;
      const x = origin.x + dir.x * distance;
      const position = (x / WIDTH + 0.5) * last;
      if (position < -0.01 || position > last + 0.01) continue;
      const left = Math.max(0, Math.min(last, Math.floor(position)));
      const right = Math.min(last, left + 1);
      const mix = Math.max(0, Math.min(1, position - left));
      const top = layout.toY(ridge.row.heights[left] * (1 - mix) + ridge.row.heights[right] * mix);
      const y = origin.y + dir.y * distance;
      const slack = 0.05;
      if (y <= top + slack && y >= -slack) {
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { ridge, index: Math.max(0, Math.min(last, Math.round(position))) };
        }
        break;
      }
    }
  }
  return best;
}
