import { describe, expect, it } from "vitest";
import { layoutFlat } from "@/components/bubbles/layout";
import {
  AIR,
  extentOf,
  insideFont,
  NAME_PX,
  placeNames,
  type NameLayout,
  type PlacedName,
  type Room,
} from "@/components/bubbles/names";

/** Six stocks of a sector, as the flat layout stands them, the largest bubble one unit in radius. */
const group = (sizes: number[], symbols = ["ALPHA", "BETA", "GAMMA", "DELTA", "EPSILON", "ZETA"]): PlacedName[] =>
  layoutFlat(
    sizes.map((size, index) => ({
      bubble: {
        stock: { symbol: symbols[index], name: symbols[index], sector: "bank", amfiCapCr: size },
        price: 100,
        change: 1,
        size,
        capCr: size,
        tradedCr: size,
      },
      tone: 0.4,
      change: 1,
    })),
  );

const room = (over: Partial<Room> = {}): Room => ({ width: 348, height: 216, leastHeight: 216, moves: false, ...over });

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** How far a point stands from a line, in pixels. */
function distanceToLine(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const long = dx * dx + dy * dy;
  const at = long === 0 ? 0 : clamp(((px - x0) * dx + (py - y0) * dy) / long, 0, 1);
  return Math.hypot(px - (x0 + at * dx), py - (y0 + at * dy));
}

const boxOf = (layout: NameLayout, symbol: string, moves = false) => {
  const tag = layout.tags.find((one) => one.symbol === symbol);
  if (!tag) return null;
  const { half, tall } = extentOf(symbol, moves);
  return { x0: tag.x, y0: tag.y - tall * layout.font, x1: tag.x + half * 2 * layout.font, y1: tag.y + tall * layout.font };
};

/** Everything that must hold of any picture, whatever it was made for. */
function faults(layout: NameLayout, placed: PlacedName[], moves = false): string[] {
  const wrong: string[] = [];
  const { width, height, font, bubbles, tags, lines } = layout;
  if (font !== NAME_PX) wrong.push(`names are ${font} px`);
  const named = new Set(tags.map((tag) => tag.symbol));
  for (const one of placed) {
    const symbol = one.bubble.stock.symbol;
    const dot = bubbles.find((bubble) => bubble.symbol === symbol);
    if (!dot) {
      wrong.push(`${symbol} has no bubble`);
      continue;
    }
    if (named.has(symbol) && dot.inside) wrong.push(`${symbol} is named twice`);
    if (!named.has(symbol) && !dot.inside) wrong.push(`${symbol} has no name`);
  }
  for (const bubble of bubbles) {
    if (bubble.x - bubble.r < -0.5 || bubble.x + bubble.r > width + 0.5) wrong.push(`${bubble.symbol} stands off the picture`);
    if (bubble.y - bubble.r < -0.5 || bubble.y + bubble.r > height + 0.5) wrong.push(`${bubble.symbol} stands off the picture`);
    if (bubble.inside) {
      const size = insideFont(bubble.symbol, font, bubble.r);
      if (size <= 0) wrong.push(`${bubble.symbol} is written inside a bubble too small for it`);
      if (Math.hypot(bubble.symbol.length * 0.78, 1.15) * size > 2 * bubble.r + 0.05) wrong.push(`${bubble.symbol} is wider than its bubble`);
    }
  }
  for (const a of bubbles) {
    for (const b of bubbles) {
      if (a !== b && a.symbol < b.symbol && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.3) {
        wrong.push(`${a.symbol} and ${b.symbol} overlap`);
      }
    }
  }
  for (const tag of tags) {
    const box = boxOf(layout, tag.symbol, moves)!;
    if (box.x0 < -0.5 || box.x1 > width + 0.5 || box.y0 < -0.5 || box.y1 > height + 0.5) wrong.push(`${tag.symbol} is written off the picture`);
    for (const bubble of bubbles) {
      if (bubble.symbol === tag.symbol) continue;
      const near = Math.hypot(clamp(bubble.x, box.x0, box.x1) - bubble.x, clamp(bubble.y, box.y0, box.y1) - bubble.y);
      if (near < bubble.r - 0.05) wrong.push(`${tag.symbol} is written across ${bubble.symbol}`);
    }
    for (const other of tags) {
      if (other.symbol <= tag.symbol) continue;
      const mine = box;
      const theirs = boxOf(layout, other.symbol, moves)!;
      const across = Math.min(mine.x1, theirs.x1) - Math.max(mine.x0, theirs.x0);
      const down = Math.min(mine.y1, theirs.y1) - Math.max(mine.y0, theirs.y0);
      if (across > 0.05 && down > 0.05) wrong.push(`${tag.symbol} is written across ${other.symbol}`);
    }
  }
  // The column stands to the right of every bubble, in the order of the bubbles down the page, one to a row.
  const rightmost = Math.max(...bubbles.map((bubble) => bubble.x + bubble.r));
  const column = [...tags].sort((a, b) => a.y - b.y);
  column.forEach((tag, index) => {
    if (tag.x < rightmost - 0.01) wrong.push(`${tag.symbol} is not written to the right of the bubbles`);
    if (index === 0) return;
    const above = column[index - 1];
    if (tag.y - above.y < 2.35 * font - 0.05) wrong.push(`${above.symbol} and ${tag.symbol} stand too close`);
  });
  const down = [...tags].sort((a, b) => {
    const one = bubbles.find((bubble) => bubble.symbol === a.symbol)!;
    const two = bubbles.find((bubble) => bubble.symbol === b.symbol)!;
    return one.y - two.y || two.r - one.r || (a.symbol < b.symbol ? -1 : 1);
  });
  for (let i = 1; i < down.length; i += 1) {
    if (down[i].y < down[i - 1].y - 0.05) wrong.push(`${down[i].symbol} is written above ${down[i - 1].symbol}, which stands above it`);
  }
  for (const line of lines) {
    const tag = tags.find((one) => one.symbol === line.symbol);
    const bubble = bubbles.find((one) => one.symbol === line.symbol);
    if (!tag || !bubble) {
      wrong.push(`${line.symbol} has a line with nothing at its end`);
      continue;
    }
    if (Math.abs(Math.hypot(line.fromX - bubble.x, line.fromY - bubble.y) - bubble.r) > 0.6) wrong.push(`${line.symbol}'s line does not start on its own bubble`);
    if (distanceToLine(bubble.x, bubble.y, line.fromX, line.fromY, line.toX, line.toY) < bubble.r - 0.6) wrong.push(`${line.symbol}'s line crosses back over its own bubble`);
    if (Math.abs(line.toY - tag.y) > 0.05) wrong.push(`${line.symbol}'s line does not end level with its name`);
    if (line.toX > tag.x + 0.05) wrong.push(`${line.symbol}'s line runs into its own name`);
    for (const other of bubbles) {
      if (other.symbol === line.symbol) continue;
      if (distanceToLine(other.x, other.y, line.fromX, line.fromY, line.toX, line.toY) < other.r - 0.05) wrong.push(`${line.symbol}'s line runs through ${other.symbol}`);
    }
    for (const other of lines) {
      if (other === line || other.symbol <= line.symbol) continue;
      const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
      const crosses =
        side(line.fromX, line.fromY, line.toX, line.toY, other.fromX, other.fromY) !== side(line.fromX, line.fromY, line.toX, line.toY, other.toX, other.toY) &&
        side(other.fromX, other.fromY, other.toX, other.toY, line.fromX, line.fromY) !== side(other.fromX, other.fromY, other.toX, other.toY, line.toX, line.toY);
      if (crosses) wrong.push(`${line.symbol}'s line crosses ${other.symbol}'s`);
    }
  }
  return wrong;
}

const roomy: Room[] = [
  room(),
  room({ width: 664 }),
  room({ width: 200 }),
  room({ width: 181, height: 216 }),
  room({ width: 348, height: 160, leastHeight: 160 }),
  room({ width: 358, height: 208, leastHeight: 0, moves: true }),
  room({ width: 288, height: 200, leastHeight: 0, moves: true }),
];
const cramped: Room[] = [
  room({ width: 120, height: 100, leastHeight: 100 }),
  room({ width: 100, height: 216 }),
  room({ width: 40, height: 30, leastHeight: 0 }),
  room({ width: 664, height: 60, leastHeight: 60 }),
];
const groups: PlacedName[][] = [
  group([1, 0.87, 0.81, 0.76, 0.43]),
  group([1, 0.43, 0.41, 0.41, 0.38, 0.33]),
  group([1, 0.99, 0.82, 0.8, 0.78, 0.78]),
  group([1, 0.3, 0.29, 0.28, 0.27, 0.26]),
  group([1]),
  group([1, 1, 1]),
  group([1, 0.95, 0.89, 0.76, 0.67, 0.61], ["MARUTI", "M&M", "BAJAJ-AUTO", "TVSMOTOR", "TMPV", "EICHERMOT"]),
];

describe("the names beside the bubbles", () => {
  it("names every stock, and lets no name touch anything, in any room", () => {
    for (const placed of groups) {
      for (const where of [...roomy, ...cramped]) {
        const layout = placeNames(placed, where);
        expect(faults(layout, placed, where.moves), `${where.width}x${where.height}: ${faults(layout, placed, where.moves).join(", ")}`).toEqual([]);
      }
    }
  });

  it("draws every name at the one size, whether it stands in its bubble or beside it", () => {
    for (const placed of groups) {
      const layout = placeNames(placed, room());
      expect(layout.font).toBe(NAME_PX);
      expect(layout.font).toBe(12);
    }
  });

  it("writes a name across its bubble only where it fits, and every other in the column", () => {
    const layout = placeNames(group([1, 0.87, 0.81, 0.76, 0.43]), room({ width: 348, height: 216 }));
    const inside = layout.bubbles.filter((bubble) => bubble.inside).map((bubble) => bubble.symbol);
    const beside = layout.tags.map((tag) => tag.symbol);
    expect([...inside, ...beside].sort()).toEqual(["ALPHA", "BETA", "DELTA", "EPSILON", "GAMMA"]);
    for (const symbol of inside) expect(insideFont(symbol, layout.font, layout.bubbles.find((b) => b.symbol === symbol)!.r)).toBeGreaterThan(0);
    for (const symbol of beside) expect(insideFont(symbol, layout.font, layout.bubbles.find((b) => b.symbol === symbol)!.r)).toBe(0);
  });

  it("keeps every name in the column to the right of every bubble", () => {
    const layout = placeNames(group([1, 0.43, 0.41, 0.41, 0.38, 0.33]), room({ width: 181, height: 216 }));
    const rightmost = Math.max(...layout.bubbles.map((bubble) => bubble.x + bubble.r));
    expect(layout.tags.length).toBeGreaterThan(0);
    for (const tag of layout.tags) expect(tag.x).toBeGreaterThanOrEqual(rightmost);
  });

  it("lists the column in the order the bubbles stand down the page", () => {
    const placed = group([1, 0.99, 0.82, 0.8, 0.78, 0.78]);
    const layout = placeNames(placed, room({ width: 181, height: 216 }));
    const order = layout.tags.map((tag) => tag.symbol);
    const byBubble = [...layout.bubbles]
      .filter((bubble) => order.includes(bubble.symbol))
      .sort((a, b) => a.y - b.y || b.r - a.r || (a.symbol < b.symbol ? -1 : 1))
      .map((bubble) => bubble.symbol);
    expect(order).toEqual(byBubble);
  });

  it("grows the picture rather than leave a stock without a name", () => {
    // Six stocks, none of whose bubbles can carry its own name, in a room far too low for six names.
    const placed = group([1, 0.3, 0.29, 0.28, 0.27, 0.26]);
    const layout = placeNames(placed, room({ width: 664, height: 30, leastHeight: 30 }));
    expect(layout.tags.length + layout.bubbles.filter((bubble) => bubble.inside).length).toBe(placed.length);
    expect(layout.height).toBeGreaterThan(30);
    expect(faults(layout, placed)).toEqual([]);
  });

  it("never draws a bubble smaller than it is ever drawn", () => {
    for (const placed of groups) {
      for (const where of [...roomy, ...cramped]) {
        const layout = placeNames(placed, where);
        expect(Math.max(...layout.bubbles.map((bubble) => bubble.r)), `${where.width}x${where.height}`).toBeGreaterThanOrEqual(12 - 0.06);
      }
    }
  });

  it("never draws a bubble larger than it is ever drawn", () => {
    const layout = placeNames(group([1, 0.87, 0.81, 0.76, 0.43]), room({ width: 2000, height: 2000, leastHeight: 2000 }));
    expect(Math.max(...layout.bubbles.map((bubble) => bubble.r))).toBeLessThanOrEqual(120 + 0.06);
  });

  it("stands the bubbles as large as the room allows", () => {
    const placed = group([1, 0.87, 0.81, 0.76, 0.43]);
    const wide = placeNames(placed, room({ width: 664 }));
    const narrow = placeNames(placed, room({ width: 200 }));
    expect(Math.max(...wide.bubbles.map((bubble) => bubble.r))).toBeGreaterThan(Math.max(...narrow.bubbles.map((bubble) => bubble.r)));
    expect(wide.width).toBeLessThanOrEqual(664 + 0.5);
    expect(wide.height).toBeLessThanOrEqual(216 + 0.5);
  });

  it("is never shorter than the list beside it, where it fits", () => {
    const layout = placeNames(group([1, 0.87, 0.81, 0.76, 0.43]), room({ width: 664, height: 216, leastHeight: 216 }));
    expect(layout.height).toBeGreaterThanOrEqual(216 - 0.5);
  });

  it("gives every name room for its stock's move where the moves are shown", () => {
    const placed = group([1, 0.43, 0.41, 0.41, 0.38, 0.33]);
    const where = { width: 150, height: 208, leastHeight: 0 };
    const plain = placeNames(placed, room({ ...where, moves: false }));
    const withMoves = placeNames(placed, room({ ...where, moves: true }));
    // A name with a move after it is a wider thing, so the column it stands in is wider.
    expect(extentOf("ALPHA", true).half).toBeGreaterThan(extentOf("ALPHA", false).half);
    expect(withMoves.tags.length).toBeGreaterThan(0);
    expect(plain.tags.length).toBeGreaterThan(0);
    // A wider column leaves the bubbles less room, so the picture comes out no narrower.
    expect(withMoves.width).toBeGreaterThanOrEqual(plain.width - 0.5);
    expect(withMoves.tags.length + withMoves.bubbles.filter((bubble) => bubble.inside).length).toBe(placed.length);
    expect(faults(withMoves, placed, true)).toEqual([]);
    expect(faults(plain, placed, false)).toEqual([]);
  });

  it("joins a name to its own bubble by a line that starts on the bubble's edge", () => {
    const layout = placeNames(group([1, 0.43, 0.41, 0.41, 0.38, 0.33]), room({ width: 150, height: 216 }));
    expect(layout.lines.length).toBeGreaterThan(0);
    for (const line of layout.lines) {
      const bubble = layout.bubbles.find((one) => one.symbol === line.symbol)!;
      expect(Math.hypot(line.fromX - bubble.x, line.fromY - bubble.y)).toBeCloseTo(bubble.r, 1);
    }
  });

  it("always draws the same picture for the same bubbles and room, whatever order they come in", () => {
    const placed = group([1, 0.87, 0.81, 0.76, 0.43, 0.33]);
    const where = room({ width: 300, height: 180, leastHeight: 180 });
    const once = placeNames(placed, where);
    expect(placeNames(placed, where)).toEqual(once);
    expect(placeNames([...placed].reverse(), where)).toEqual(once);
  });

  it("has nothing to draw where there are no bubbles", () => {
    const layout = placeNames([], room());
    expect(layout.bubbles).toEqual([]);
    expect(layout.tags).toEqual([]);
    expect(layout.lines).toEqual([]);
    expect(layout.height).toBeGreaterThanOrEqual(0);
  });

  it("writes every name clear of the edge of its picture", () => {
    for (const placed of groups) {
      for (const where of [...roomy, ...cramped]) {
        const layout = placeNames(placed, where);
        for (const tag of layout.tags) {
          const box = boxOf(layout, tag.symbol, where.moves)!;
          expect(box.x1, `${tag.symbol} in ${where.width}x${where.height}`).toBeLessThanOrEqual(layout.width + 0.5);
          expect(box.y1, `${tag.symbol} in ${where.width}x${where.height}`).toBeLessThanOrEqual(layout.height + 0.5);
        }
      }
    }
  });

  it("keeps the air between a name and its line", () => {
    expect(AIR).toBeCloseTo(0.3, 5);
  });
});
