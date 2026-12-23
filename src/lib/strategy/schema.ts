import { z } from "zod";
import { formatRupees } from "../format";
import type { SectorId } from "../market/types";
import { SECTORS, sectorName, UNIVERSE } from "../market/universe";
import { about, COMPARISONS, DAYS, LEFT, MEASURES, NUMBERS, RIGHT, type Comparison, type MeasureId } from "./measures";

/*
 * A strategy as it is edited, sent to the test and saved. Saved ones are read back with the same rules, so a
 * new field needs a default here.
 */

export const RULES_MAX = 6;
/** Most the test accepts for each number. Generous, but no typing mistake should take minutes to run. */
export const LIMITS = {
  stopLoss: { min: 0.5, max: 60 },
  target: { min: 0.5, max: 1000 },
  trail: { min: 0.5, max: 60 },
  sessions: { min: 1, max: 750 },
  capital: { min: 10_000, max: 100_000_000 },
  positions: { min: 1, max: UNIVERSE.length },
  brokerage: { min: 0, max: 5 },
  brokerageMost: { min: 0, max: 10_000 },
  slip: { min: 0, max: 3 },
  times: { min: 0.1, max: 20 },
};

const between = ({ min, max }: { min: number; max: number }) => z.number().min(min).max(max);
const optional = (limits: { min: number; max: number }) => between(limits).nullable();

const measure = z
  .object({ id: z.enum(Object.keys(MEASURES) as [MeasureId, ...MeasureId[]]), days: z.int().min(DAYS.min).max(DAYS.max).optional() })
  .refine(({ id, days }) => (about(id).days === undefined) === (days === undefined));
export type Measure = z.infer<typeof measure>;

const rule = z
  .object({
    left: measure,
    is: z.enum(Object.keys(COMPARISONS) as [Comparison, ...Comparison[]]),
    right: z.union([
      z.object({ value: z.number() }).strict(),
      // `times` only matters for volumes: "1.5 times the average volume".
      z.object({ measure, times: between(LIMITS.times) }).strict(),
    ]),
  })
  .refine(({ left, right }) => {
    const { scale } = about(left.id);
    if (!LEFT.includes(left.id)) return false;
    if ("measure" in right) return RIGHT[scale].includes(right.measure.id) && (scale === "volume" || right.times === 1);
    const range = NUMBERS[scale];
    return range !== undefined && right.value >= range.min && right.value <= range.max;
  });
export type Rule = z.infer<typeof rule>;

const join = z.enum(["all", "any"]);
export type Join = z.infer<typeof join>;

export const strategySchema = z
  .object({
    stocks: z.union([
      z.object({ in: z.literal("all") }),
      z.object({ in: z.literal("sector"), sector: z.enum(SECTORS.map(({ id }) => id) as [SectorId, ...SectorId[]]) }),
      z.object({
        in: z.literal("chosen"),
        // Stocks can leave the site after a strategy was saved. The test then goes on without them.
        symbols: z.array(z.string().regex(/^[A-Z0-9&-]{1,20}$/)).min(1).max(UNIVERSE.length),
      }),
    ]),
    buy: z.object({ join, rules: z.array(rule).min(1).max(RULES_MAX) }),
    sell: z.object({ join, rules: z.array(rule).max(RULES_MAX) }),
    /** Percent below the buying price. */
    stopLoss: optional(LIMITS.stopLoss),
    /** Percent above the buying price. */
    target: optional(LIMITS.target),
    /** Percent below the highest price since buying. */
    trail: optional(LIMITS.trail),
    /** Trading days to hold at most. */
    sessions: z.int().min(LIMITS.sessions.min).max(LIMITS.sessions.max).nullable(),
    capital: between(LIMITS.capital),
    /** Most stocks to hold at once. The money is split into as many equal parts. */
    positions: z.int().min(LIMITS.positions.min).max(LIMITS.positions.max),
    years: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    /** Percent of each order, and the most the broker takes for one. */
    brokerage: z.object({ percent: between(LIMITS.brokerage), most: optional(LIMITS.brokerageMost) }),
    /** How much worse than the quoted price an order is filled, in percent. */
    slip: between(LIMITS.slip),
  })
  .refine(hasExit, { path: ["sell"] });
export type Strategy = z.infer<typeof strategySchema>;

interface Exits {
  sell: { rules: Rule[] };
  stopLoss: number | null;
  target: number | null;
  trail: number | null;
  sessions: number | null;
}

/** Whether two strategies do the same. False while either is unfinished. */
export function sameStrategy(a: Strategy, b: Strategy): boolean {
  // Parsing puts the fields in one order; the database keeps them in its own.
  const [one, other] = [a, b].map((strategy) => strategySchema.safeParse(strategy).data);
  return one !== undefined && JSON.stringify(one) === JSON.stringify(other);
}

export function hasExit({ sell, stopLoss, target, trail, sessions }: Exits): boolean {
  return sell.rules.length > 0 || [stopLoss, target, trail, sessions].some((limit) => limit !== null);
}

export const YEARS = [1, 2, 3, 4] as const;

/** The stocks a strategy may buy, as far as they are still on the site. */
export function stocksOf({ stocks }: Pick<Strategy, "stocks">): string[] {
  return UNIVERSE.filter(
    ({ symbol, sector }) => stocks.in === "all" || (stocks.in === "sector" ? stocks.sector === sector : stocks.symbols.includes(symbol)),
  ).map(({ symbol }) => symbol);
}

const phrase = ({ id, days }: Measure) => about(id).phrase(days ?? 0);

export function describeRule({ left, is, right }: Rule): string {
  const { scale } = about(left.id);
  const other =
    "measure" in right
      ? `${right.times === 1 ? "" : `${right.times} times `}${phrase(right.measure)}`
      : scale === "macd"
        ? "zero"
        : `${right.value}${NUMBERS[scale]?.unit ?? ""}`;
  return `${phrase(left)} ${COMPARISONS[is].label} ${other}`;
}

const list = (parts: string[], word: string) =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} ${word} ${parts[parts.length - 1]}`;

const word = (joined: Join) => (joined === "all" ? "and" : "or");

export function describeStocks({ stocks }: Pick<Strategy, "stocks">): string {
  if (stocks.in === "all") return `all ${UNIVERSE.length} stocks`;
  if (stocks.in === "sector") return `the ${stocksOf({ stocks }).length} stocks in ${sectorName(stocks.sector)}`;
  const symbols = stocksOf({ stocks });
  return symbols.length > 3 ? `${symbols.length} chosen stocks` : list(symbols, "and");
}

/** The strategy in plain words, so that people can check it does what they meant. */
export function describeBuying({ buy }: Pick<Strategy, "buy">): string {
  return `Buys a stock when ${list(buy.rules.map(describeRule), word(buy.join))}.`;
}

export function describeSelling(strategy: Pick<Strategy, "sell" | "stopLoss" | "target" | "trail" | "sessions">): string {
  const { sell, stopLoss, target, trail, sessions } = strategy;
  if (!hasExit(strategy)) return "Never sells.";
  const limits = [
    stopLoss !== null && `falls ${stopLoss}% below the buying price`,
    trail !== null && `falls ${trail}% from its high since buying`,
    target !== null && `rises ${target}% above the buying price`,
  ].filter((limit) => limit !== false);
  const ways = [
    sell.rules.length > 0 && `when ${list(sell.rules.map(describeRule), word(sell.join))}`,
    limits.length > 0 && `when it ${list(limits, "or")}`,
    sessions !== null && `after ${sessions} trading ${sessions === 1 ? "day" : "days"}`,
  ].filter((way) => way !== false);
  return `Sells ${list(ways, "or")}.`;
}

export function describeMoney({ positions, capital, stocks }: Pick<Strategy, "positions" | "capital" | "stocks">): string {
  return `Holds up to ${positions} of ${describeStocks({ stocks })}, starting with ${formatRupees(capital)}.`;
}
