import { packEnclose, packSiblings } from "d3-hierarchy";
import { bubbleTone, type Bubble, type BubbleFrame } from "@/lib/market/bubbles";
import type { SectorId } from "@/lib/market/types";
import { UNIVERSE } from "@/lib/market/universe";

/** Radius of the largest bubble, and height of the largest move, in world units. */
const LARGEST = 1.5;
const HEIGHT = 3.4;
/** Space around each bubble and between sectors. */
const GAP = 0.1;
const AISLE = 0.55;

/** Every stock keeps the same slot for good, so its bubble travels when the view changes. */
const slots = new Map(UNIVERSE.map((stock, index) => [stock.symbol, index]));
export const SLOT_COUNT = UNIVERSE.length;

export interface PlacedBubble {
  slot: number;
  x: number;
  /** Zero is no change; up is a rise. */
  y: number;
  z: number;
  r: number;
  tone: number;
  /** The stock's move over the period, in percent. */
  change: number;
  bubble: Bubble;
}

export interface PlacedSector {
  id: SectorId;
  name: string;
  change: number;
  x: number;
  z: number;
  /** Radius of the ring around the sector's bubbles, on the 0% level. */
  r: number;
}

export interface BubbleLayout {
  bubbles: PlacedBubble[];
  sectors: PlacedSector[];
  toY: (change: number) => number;
}

/**
 * Packs each sector's bubbles into a circle and stands the circles in rows on the floor. Heights are
 * added afterwards: bubbles never share floor space, so they cannot run into each other.
 */
export function layoutBubbles(frame: BubbleFrame, columns: number): BubbleLayout {
  const scale = LARGEST / Math.sqrt(Math.max(...frame.bubbles.map(({ size }) => size)));
  const toY = (change: number) => (change / frame.reach) * HEIGHT;

  const groups = frame.sectors.map((sector) => {
    // Largest first and in the same order for every period, so a sector keeps its shape.
    const circles = [...sector.bubbles]
      .sort((a, b) => b.size - a.size || a.stock.symbol.localeCompare(b.stock.symbol))
      .map((bubble) => ({ bubble, x: 0, y: 0, r: Math.sqrt(bubble.size) * scale + GAP }));
    const packed = packSiblings(circles);
    const ring = packEnclose(packed);
    return { sector, packed, ring };
  });

  const rows = Array.from({ length: Math.ceil(groups.length / columns) }, (_, row) =>
    groups.slice(row * columns, (row + 1) * columns),
  );
  const depths = rows.map((row) => Math.max(...row.map(({ ring }) => ring.r)) * 2);
  const bubbles: PlacedBubble[] = [];
  const sectors: PlacedSector[] = [];
  let z = -(depths.reduce((sum, depth) => sum + depth, 0) + AISLE * (rows.length - 1)) / 2;
  rows.forEach((row, i) => {
    let x = -(row.reduce((sum, { ring }) => sum + ring.r * 2, 0) + AISLE * (row.length - 1)) / 2;
    for (const { sector, packed, ring } of row) {
      const centre = { x: x + ring.r, z: z + depths[i] / 2 };
      sectors.push({ id: sector.id, name: sector.name, change: sector.change, ...centre, r: ring.r });
      for (const { bubble, x: dx, y: dz, r } of packed) {
        bubbles.push({
          slot: slots.get(bubble.stock.symbol)!,
          x: centre.x + dx - ring.x,
          y: toY(bubble.change),
          z: centre.z + dz - ring.y,
          r: r - GAP,
          tone: bubbleTone(bubble.change, frame.span),
          change: bubble.change,
          bubble,
        });
      }
      x += ring.r * 2 + AISLE;
    }
    z += depths[i] + AISLE;
  });
  return { bubbles, sectors, toY };
}

/** Room around each bubble in the flat view, where they all stand level, in units of the largest radius. */
const FLAT_GAP = 0.07;

/**
 * The same bubbles for the flat, two-dimensional view: lying in rows like the lines of a paragraph,
 * largest first, as square a block as can be. All of them are level, so this ignores where the 3D
 * scene stands its sectors; it only needs their bubbles.
 */
export function layoutFlat(bubbles: Pick<PlacedBubble, "bubble" | "tone" | "change">[]): PlacedBubble[] {
  const largest = Math.sqrt(Math.max(...bubbles.map(({ bubble }) => bubble.size)));
  const circles = bubbles.map(({ bubble, tone, change }) => ({ bubble, tone, change, r: Math.sqrt(bubble.size) / largest }));
  const gap = FLAT_GAP;
  const widest = Math.max(...circles.map(({ r }) => r)) * 2 + gap;
  const area = circles.reduce((sum, { r }) => sum + (r * 2 + gap) ** 2, 0);
  // The narrowest block that is about as tall as it is wide, and always room for the widest bubble.
  const target = Math.max(widest, Math.sqrt(area) * 1.04);

  const placed: PlacedBubble[] = [];
  let top = 0;
  let row: typeof circles = [];
  const stand = () => {
    if (row.length === 0) return;
    const deep = Math.max(...row.map(({ r }) => r));
    const wide = row.reduce((sum, { r }) => sum + r * 2 + gap, -gap);
    let x = -wide / 2;
    for (const circle of row) {
      placed.push({ slot: slots.get(circle.bubble.stock.symbol)!, x: x + circle.r, y: 0, z: top + deep, r: circle.r, tone: circle.tone, change: circle.change, bubble: circle.bubble });
      x += circle.r * 2 + gap;
    }
    top += deep * 2 + gap;
    row = [];
  };
  let used = 0;
  for (const circle of [...circles].sort((a, b) => b.r - a.r || a.bubble.stock.symbol.localeCompare(b.bubble.stock.symbol))) {
    const width = circle.r * 2;
    if (row.length > 0 && used + gap + width > target) {
      // Even the row out across the block, unless it is already nearly full.
      stand();
      used = 0;
    }
    used += (row.length > 0 ? gap : 0) + width;
    row.push(circle);
  }
  stand();
  // Centre the block, whatever its width turned out to be.
  const left = Math.min(...placed.map(({ x, r }) => x - r));
  const right = Math.max(...placed.map(({ x, r }) => x + r));
  const bottom = top - gap;
  return placed.map((bubble) => ({ ...bubble, x: bubble.x - (left + right) / 2, z: bubble.z - bottom / 2 }));
}

type Vec = { x: number; y: number; z: number };

/**
 * The bubble under a ray, nearest first. `slack` is how far beside a bubble still counts, per unit of
 * distance from the camera, so that small bubbles can be hit with a finger.
 */
export function pickBubble(layout: BubbleLayout, origin: Vec, dir: Vec, slack: number): PlacedBubble | null {
  let hit: { placed: PlacedBubble; along: number } | null = null;
  let near: { placed: PlacedBubble; beside: number } | null = null;
  for (const placed of layout.bubbles) {
    const [x, y, z] = [placed.x - origin.x, placed.y - origin.y, placed.z - origin.z];
    const along = x * dir.x + y * dir.y + z * dir.z;
    if (along <= 0) continue;
    const miss = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)) - placed.r;
    if (miss <= 0) {
      if (!hit || along < hit.along) hit = { placed, along };
    } else if (miss < slack * along && (!near || miss / along < near.beside)) {
      near = { placed, beside: miss / along };
    }
  }
  return hit?.placed ?? near?.placed ?? null;
}
