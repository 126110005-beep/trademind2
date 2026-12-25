import type { PlacedBubble } from "./layout";

/**
 * How wide a name is in the page's own font, set narrow: about this much per letter. Measured in the browser.
 */
export const GLYPH = 0.64;
/**
 * The widest a letter is, in font sizes: what a name's box is measured with, so that it is never too small.
 * Measured in the browser, as the page draws it: most tickers are near 0.65 em a letter, and M&M,
 * whose letters are all wide, is 0.756. It is set a little above that, so a name is never wider than it was
 * measured to be.
 */
const WIDEST = 0.78;
/** How tall a name's lettering is, in font sizes. Measured in the browser: 1.09 em. */
const LETTER_TALL = 1.15;
/** A move such as −11.0% is this wide, in font sizes, in the page's font. */
const MOVE_WIDTH = 3.3;
/**
 * The smallest a name is ever drawn, in pixels. It is also the size below which a phone's browser zooms in
 * on a link when it is tapped, so it is never less.
 */
export const NAME_PX = 12;
/** A name is never drawn larger than this, in pixels, however much room there is. */
export const NAME_MOST = 12;
/** The line from a name to its bubble, and the room between that line and the name, in font sizes. */
const LEADER = 0.9;
const LEAD_GAP = 0.25;
/** Room left around every name, so that none quite touches another, in font sizes. */
export const AIR = 0.3;
/** Air kept between the drawing and the edge of its picture, in pixels. */
export const AIR_PIXELS = 0.3 * NAME_PX;
const EDGE = 1;
/** A name's row is this tall around its middle, in font sizes: twice the lettering, so that the air is real. */
const TALL = 1 + AIR / 2;
/** One name's middle is never nearer the next one's than this, in font sizes: two boxes and a hairline between. */
const PITCH = TALL * 2 + 0.05;
/** The bubbles are never larger than this, in pixels of the largest radius. */
export const RADIUS_MOST = 120;
/** The bubbles are never smaller than this, in pixels of the largest radius: below it they show nothing. */
export const RADIUS_LEAST = 12;
/** How large a name is written across its bubble, in font sizes: never below this share of the page's size. */
const INSIDE_SMALLEST = 0.8;
/** A line that is drawn is never shorter than this, in font sizes: shorter, and it shows nothing. */
const LINE_LEAST = 0.6;
/** The angles a line is tried at before it is given up for drawn, in radians either side of the straight one. */
const LINE_TURNS = [0, -0.35, 0.35, -0.7, 0.7, -1.05, 1.05];

/** A name's box around its middle, in font sizes: its width either side and its height either way. */
export interface Extent {
  half: number;
  tall: number;
}

export type PlacedName = Pick<PlacedBubble, "x" | "z" | "r" | "tone" | "change" | "bubble">;

export interface Dot {
  symbol: string;
  /** Centre and radius, in pixels. */
  x: number;
  y: number;
  r: number;
  tone: number;
  /** The stock's move over the period, in percent. */
  change: number;
  /** The name is written in the middle of the bubble. */
  inside: boolean;
}

export interface Tag {
  symbol: string;
  /** Where the name's box starts, and its middle, in pixels. The lettering starts `AIR_PIXELS` further right. */
  x: number;
  y: number;
  /** The box the name fills, in font sizes. */
  half: number;
  tall: number;
}

export interface Line {
  symbol: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface NameLayout {
  /** The whole drawing, in pixels. */
  width: number;
  height: number;
  /** The size of a name, in pixels. */
  font: number;
  bubbles: Dot[];
  /** The names beside the bubbles. */
  tags: Tag[];
  /** The lines from those names to their own bubbles. */
  lines: Line[];
}

export interface Room {
  /** The widest the picture may be, in pixels. */
  width: number;
  /** The tallest it may be, in pixels. */
  height: number;
  /** The least the picture may be, in pixels: as tall as the list beside it, so the two line up. */
  leastHeight: number;
  /** Each name is followed by its stock's move, so that the picture tells all the list beside it does. */
  moves: boolean;
}

/** How wide a name is, in pixels, at `font` pixels. */
export const widthOf = (symbol: string, font: number) => symbol.length * font * GLYPH;

/** The box a name fills around its middle, in font sizes: what is in it and a little air around. */
export function extentOf(symbol: string, moves: boolean): Extent {
  const width = symbol.length * WIDEST + (moves ? 0.6 + MOVE_WIDTH : 0);
  return { half: width / 2 + AIR, tall: TALL };
}

/**
 * How large a name is written across its bubble, in pixels. Zero where the bubble has no room for it: only a
 * bubble that has room for its name carries one. Where it has room for the name at the size every name in
 * the picture is drawn at, it is written at that size; where it has room for a little less, the name is a
 * little smaller, but never much.
 */
export function insideFont(symbol: string, font: number, r: number): number {
  // The name's box, centred in the bubble: as wide as its letters can be, and a little taller than the font.
  // It fits where the far corner of that box is still inside the circle, which is what keeps a name from
  // ever being seen to stick out of its own bubble.
  const wide = symbol.length * WIDEST;
  const fits = Math.min(font, (2 * r) / Math.hypot(wide, LETTER_TALL));
  return fits >= font * INSIDE_SMALLEST ? fits : 0;
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const tenth = (value: number) => Math.round(value * 10) / 10;
const half = (symbol: string, moves: boolean) => extentOf(symbol, moves).half;

/** A bubble as drawn: centre and radius in pixels, and the bubble it stands for. */
interface Drawn {
  symbol: string;
  tone: number;
  change: number;
  x: number;
  y: number;
  r: number;
}

/** A box on the page, in pixels: its near and far edges across (x) and down (y). */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How far a point stands from a line, in pixels. */
function distanceToLine(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const long = dx * dx + dy * dy;
  const at = long === 0 ? 0 : clamp(((px - x0) * dx + (py - y0) * dy) / long, 0, 1);
  return Math.hypot(px - (x0 + at * dx), py - (y0 + at * dy));
}

/** Whether two lines cross each other anywhere along their length. */
function linesCross(a: Line, b: Line): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const one = side(a.fromX, a.fromY, a.toX, a.toY, b.fromX, b.fromY);
  const two = side(a.fromX, a.fromY, a.toX, a.toY, b.toX, b.toY);
  const three = side(b.fromX, b.fromY, b.toX, b.toY, a.fromX, a.fromY);
  const four = side(b.fromX, b.fromY, b.toX, b.toY, a.toX, a.toY);
  return one !== two && three !== four;
}

/** Whether a line runs through a box at all. */
function lineInBox(line: Line, box: Box): boolean {
  let near = 0;
  let far = 1;
  const dx = line.toX - line.fromX;
  const dy = line.toY - line.fromY;
  const across = [-dx, dx, -dy, dy];
  const room = [line.fromX - box.x0, box.x1 - line.fromX, line.fromY - box.y0, box.y1 - line.fromY];
  for (let i = 0; i < 4; i += 1) {
    if (Math.abs(across[i]) < 1e-12) {
      if (room[i] < 0) return false;
      continue;
    }
    const at = room[i] / across[i];
    if (across[i] < 0) near = Math.max(near, at);
    else far = Math.min(far, at);
    if (near > far) return false;
  }
  return true;
}

interface Sizes {
  block: number;
  blockTall: number;
  lead: number;
  column: number;
  height: number;
  width: number;
  font: number;
  radius: number;
}

/**
 * Decides where every name in one sector's picture goes, given the room there is for it. The bubbles keep the
 * shape they were laid out in and stand on the left. A bubble that has room for its name carries it, written
 * across it. Every other stock is named in a column to the right of the bubbles: one name to a row, in the
 * same order down the page as the bubbles they belong to, each as near level with its own bubble as that order
 * and the room between names leave it, and joined to its own by a straight line wherever such a line can be
 * drawn without passing through another bubble or another line. No name ever touches another name, a bubble,
 * or the edge of the picture, and no stock is ever left without a name: every bubble either carries its own or
 * has one in the column.
 *
 * Names are never smaller than NAME_PX and never larger than NAME_MOST, so they are always easy to read and
 * never zoomed in on when tapped. The bubbles are then as large as they can be in what is left, between
 * RADIUS_LEAST and RADIUS_MOST. Where the room is too narrow or too low for both, the bubbles give way: they
 * shrink, and so carry fewer of their names. Only if even that does not fit does the picture come out larger
 * than its room, by no more than the bubbles' least size and the names need.
 *
 * The same bubbles and the same room always give the same picture.
 */
export function placeNames(placed: PlacedName[], room: Room): NameLayout {
  const { moves } = room;
  const font = NAME_PX;
  const gap = font * PITCH;
  /** The first level a name may stand on, and the last, in a picture `height` tall. */
  const firstName = font * TALL + EDGE;
  const lastName = (height: number) => height - firstName;
  /** How tall a picture must be to hold `count` names in its column, one to a row. */
  const columnTall = (count: number) => (count > 0 ? firstName * 2 + (count - 1) * gap : 0);

  if (placed.length === 0) {
    return { width: 0, height: tenth(Math.max(room.leastHeight, 0)), font, bubbles: [], tags: [], lines: [] };
  }

  const left = Math.min(...placed.map(({ x, r }) => x - r));
  const right = Math.max(...placed.map(({ x, r }) => x + r));
  const top = Math.min(...placed.map(({ z, r }) => z - r));
  const bottom = Math.max(...placed.map(({ z, r }) => z + r));
  const across = Math.max(right - left, 1e-6);
  const down = Math.max(bottom - top, 1e-6);
  // The bubbles are always taken smallest first, whatever order they come in: the same bubbles and the same
  // room must always give the same picture.
  const ordered = [...placed].sort((a, b) => a.r - b.r || (a.bubble.stock.symbol < b.bubble.stock.symbol ? -1 : 1));
  const named = ordered.map(({ bubble, r }) => ({ symbol: bubble.stock.symbol, r }));
  /** The names that have to stand in the column with bubbles `radius` in radius, and the widest of them. */
  const columnWith = (radius: number) => {
    const outside = named.filter(({ symbol, r }) => insideFont(symbol, font, r * radius) === 0);
    return { count: outside.length, widest: Math.max(0, ...outside.map(({ symbol }) => half(symbol, moves) * 2 * font)) };
  };

  // ---- How large the bubbles are. The bubbles are as large as the room allows, and never so small that they
  // show nothing: where the room is too narrow for that, they keep their least size and the picture is as wide
  // as they and the names need.
  const sizesWith = (radius: number): Sizes => {
    const block = across * radius;
    const blockTall = down * radius;
    const { count, widest } = columnWith(radius);
    const lead = count > 0 ? font * LEADER : 0;
    const height = Math.max(room.leastHeight, blockTall, columnTall(count), EDGE * 2);
    const width = EDGE + block + lead + widest + EDGE;
    return { block, blockTall, lead, column: widest, height, width, font, radius };
  };
  /**
   * The largest bubbles the room can hold with their names. Null if they would be smaller than a bubble is ever
   * drawn, for then the room is too narrow to hold them and the names both, and the picture must grow instead.
   */
  const largest = (): Sizes | null => {
    const column = Math.max(0, ...named.map(({ symbol }) => half(symbol, moves) * 2 * font));
    const lead = named.length > 0 ? font * LEADER : 0;
    const radius = Math.min((room.width - EDGE * 2 - lead - column) / across, room.height / down, RADIUS_MOST);
    return radius >= RADIUS_LEAST ? sizesWith(radius) : null;
  };
  /**
   * The picture that comes out least larger than its room, in pixels of width and of height together. A larger
   * bubble carries more of the names, and so needs a shorter and narrower column; the column can be counted
   * exactly once the bubbles' size is known, so the sizes are tried until they settle.
   */
  const leastBeyond = (): Sizes => {
    let radius = RADIUS_LEAST;
    let settled = sizesWith(radius);
    for (let pass = 0; pass < 8; pass += 1) {
      const column = columnWith(radius);
      const wide = (room.width - EDGE * 2 - (column.count > 0 ? font * LEADER : 0) - column.widest) / across;
      // The bubbles may stand beside as many names as the picture is tall enough for.
      const tall = Math.max(room.height, columnTall(column.count));
      const grown = clamp(Math.min(wide, tall / down), RADIUS_LEAST, RADIUS_MOST);
      if (Math.abs(grown - radius) < 1e-6) break;
      radius = grown;
      settled = sizesWith(radius);
    }
    return settled;
  };

  let chosen = largest();
  if (!chosen || chosen.width > room.width + 1e-6 || chosen.height > room.height + 1e-6) {
    // The room cannot hold that, so the bubbles give way.
    chosen = leastBeyond();
  } else if (chosen.height < room.height - 0.5) {
    // The drawing is held back only by the list beside it, which is taller than it: the bubbles may be larger.
    const taller = sizesWith(Math.min(room.height / down, RADIUS_MOST));
    if (taller.radius >= RADIUS_LEAST && taller.width <= room.width + 1e-6) chosen = taller;
  }

  // ---- The bubbles as they are drawn, in the picture's own coordinates.
  const { block, blockTall, radius } = chosen;
  let { height, width, lead, column: columnWide } = chosen;
  const blockLeft = EDGE;
  let blockTop = (height - blockTall) / 2;
  let drawn: Drawn[] = [];
  let shown: Drawn[] = [];
  const redraw = () => {
    drawn = ordered.map((bubble) => ({
      symbol: bubble.bubble.stock.symbol,
      tone: bubble.tone,
      change: bubble.change,
      x: blockLeft + (bubble.x - left) * radius,
      y: blockTop + (bubble.z - top) * radius,
      r: bubble.r * radius,
    }));
    // The bubbles as they are finally given back: to a tenth of a pixel, so that they stand where they are said to.
    shown = drawn.map((bubble) => ({ ...bubble, x: tenth(bubble.x), y: tenth(bubble.y), r: tenth(bubble.r) }));
  };
  redraw();

  /** Where every name's box starts: clear of the bubbles, which all stand to the left of it. */
  let boxLeft = blockLeft + block + lead;
  /** Where a line to a name ends: a little short of the name's own box. */
  let toX = boxLeft - font * LEAD_GAP;
  /** The stocks whose names must stand in the column: those whose own bubble cannot carry its name. */
  const inColumn = () => shown.filter((bubble) => insideFont(bubble.symbol, font, bubble.r) === 0);

  // A name is written across its bubble only where it is seen to fit, which is decided on the bubble as it is
  // drawn. Should rounding a bubble to a tenth of a pixel have left a name without a place of its own, the
  // picture grows to hold that name in the column, so that no stock is ever left unnamed.
  for (let pass = 0; pass < 3; pass += 1) {
    const column = inColumn();
    const tallest = Math.max(room.leastHeight, blockTall, columnTall(column.length), EDGE * 2);
    const widest = Math.max(0, ...column.map((bubble) => half(bubble.symbol, moves) * 2 * font));
    const needed = EDGE + block + (column.length > 0 ? font * LEADER : 0) + widest + EDGE;
    if (tallest <= height + 1e-6 && needed <= width + 1e-6) break;
    height = Math.max(height, tallest);
    width = Math.max(width, needed);
    columnWide = Math.max(columnWide, widest);
    lead = column.length > 0 ? font * LEADER : 0;
    boxLeft = blockLeft + block + lead;
    toX = boxLeft - font * LEAD_GAP;
    blockTop = (height - blockTall) / 2;
    redraw();
  }

  // ---- The column. One name to a row, in the same order down the page as the bubbles they belong to.
  const column = inColumn().sort(
    (a, b) => a.y - b.y || b.r - a.r || (a.symbol < b.symbol ? -1 : 1),
  );
  const first = firstName;
  const last = lastName(height);
  /**
   * The level each name in the column stands at. Every name is as near level with its own bubble as it can be,
   * standing below the name above it and on the page: the names are set from the top down, each as low as it
   * must be to stand a row clear of the one above, and where the last is then pushed off the foot of the
   * picture they are drawn up together. The picture is always tall enough to hold them all.
   */
  const levelsOf = (): number[] => {
    const count = column.length;
    if (count === 0) return [];
    const at = column.map((bubble) => clamp(bubble.y, first, Math.max(first, last)));
    const levels: number[] = [];
    for (let i = 0; i < count; i += 1) levels[i] = Math.max(at[i], i === 0 ? first : levels[i - 1] + gap);
    if (levels[count - 1] > last) {
      levels[count - 1] = last;
      for (let i = count - 2; i >= 0; i -= 1) levels[i] = Math.min(levels[i], levels[i + 1] - gap);
    }
    return levels;
  };

  // ---- What is drawn. Every stock either carries its own name or has one in the column, and the column's
  // names can neither touch one another nor any bubble: they stand to the right of them all.
  const levels = levelsOf().map(tenth);
  const tags: Tag[] = [];
  const boxes: Box[] = [];
  column.forEach((bubble, i) => {
    const y = levels[i];
    const { half: wide, tall } = extentOf(bubble.symbol, moves);
    tags.push({ symbol: bubble.symbol, x: tenth(boxLeft), y, half: wide, tall });
    boxes.push({ x0: boxLeft, y0: y - tall * font, x1: boxLeft + wide * 2 * font, y1: y + tall * font });
  });

  // ---- The lines. A line runs from its bubble's own edge to just short of its name. It is drawn only where
  // it is long enough to be seen and passes through no other bubble and across no other line.
  const lines: Line[] = [];
  column.forEach((bubble, i) => {
    const y = levels[i];
    const away = Math.hypot(toX - bubble.x, y - bubble.y);
    if (away <= bubble.r + 1e-9) return;
    const straight = Math.atan2(y - bubble.y, toX - bubble.x);
    for (const turn of LINE_TURNS) {
      const angle = straight + turn;
      const fromX = tenth(bubble.x + Math.cos(angle) * bubble.r);
      const fromY = tenth(bubble.y + Math.sin(angle) * bubble.r);
      const line: Line = { symbol: bubble.symbol, fromX, fromY, toX: tenth(toX), toY: y };
      const long = Math.hypot(line.toX - line.fromX, line.toY - line.fromY) >= font * LINE_LEAST;
      // It leaves its own bubble rather than crossing back over it.
      const outward = (fromX - bubble.x) * (line.toX - fromX) + (fromY - bubble.y) * (line.toY - fromY) >= -1e-9;
      const clearOfBubbles = shown.every(
        (other) => other.symbol === bubble.symbol || distanceToLine(other.x, other.y, fromX, fromY, line.toX, y) >= other.r + 0.5,
      );
      const clearOfNames = !boxes.some((box, k) => k !== i && lineInBox(line, box));
      const clearOfLines = !lines.some((other) => linesCross(other, line));
      if (long && outward && clearOfBubbles && clearOfNames && clearOfLines) {
        lines.push(line);
        return;
      }
    }
  });

  const tagged = new Set(tags.map((tag) => tag.symbol));
  const bubbles: Dot[] = shown.map((bubble) => ({
    symbol: bubble.symbol,
    x: tenth(bubble.x),
    y: tenth(bubble.y),
    r: tenth(bubble.r),
    tone: bubble.tone,
    change: bubble.change,
    inside: !tagged.has(bubble.symbol),
  }));

  return { width: tenth(width), height: tenth(height), font, bubbles, tags, lines };
}
