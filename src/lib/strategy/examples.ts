import type { Measure, Rule, Strategy } from "./schema";
import type { Comparison, MeasureId } from "./measures";

const measure = (id: MeasureId, days?: number): Measure => (days === undefined ? { id } : { id, days });
const against = (left: Measure, is: Comparison, right: Measure, times = 1): Rule => ({ left, is, right: { measure: right, times } });
const number = (left: Measure, is: Comparison, value: number): Rule => ({ left, is, right: { value } });

/** An empty builder starts here: simple enough to read at a glance, complete enough to test at once. */
export const START: Strategy = {
  stocks: { in: "all" },
  buy: { join: "all", rules: [against(measure("close"), "crossesAbove", measure("average", 50))] },
  sell: { join: "any", rules: [against(measure("close"), "crossesBelow", measure("average", 50))] },
  stopLoss: null,
  target: null,
  trail: null,
  sessions: null,
  capital: 500_000,
  positions: 5,
  years: 4,
  brokerage: { percent: 0, most: null },
  slip: 0.05,
};

export interface Example {
  id: string;
  name: string;
  /** The idea behind it. What it does follows from its rules. */
  idea: string;
  strategy: Strategy;
}

/** Well-known ideas, picked to show different kinds of rules. None is a recommendation. */
export const EXAMPLES: Example[] = [
  {
    id: "golden-cross",
    name: "Golden cross",
    idea: "Follow long trends and ignore the days in between.",
    strategy: {
      ...START,
      buy: { join: "all", rules: [against(measure("average", 50), "crossesAbove", measure("average", 200))] },
      sell: { join: "any", rules: [against(measure("average", 50), "crossesBelow", measure("average", 200))] },
    },
  },
  {
    id: "breakout",
    name: "20-day breakout",
    idea: "Buy strength on heavy trading, and leave when it fades.",
    strategy: {
      ...START,
      buy: {
        join: "all",
        rules: [
          against(measure("close"), "crossesAbove", measure("highest", 20)),
          against(measure("volume"), "above", measure("usual", 20), 1.5),
        ],
      },
      sell: { join: "any", rules: [against(measure("close"), "below", measure("lowest", 10))] },
      stopLoss: 8,
    },
  },
  {
    id: "dip",
    name: "Dip in an uptrend",
    idea: "Buy a short fall in a stock that is rising over the long run.",
    strategy: {
      ...START,
      buy: {
        join: "all",
        rules: [number(measure("rsi", 14), "below", 35), against(measure("close"), "above", measure("average", 200))],
      },
      sell: { join: "any", rules: [number(measure("rsi", 14), "above", 60)] },
      stopLoss: 8,
      sessions: 20,
    },
  },
  {
    id: "momentum",
    name: "Six-month momentum",
    idea: "Hold what has risen most of the past half-year, and let a trailing stop end it.",
    strategy: {
      ...START,
      buy: { join: "all", rules: [number(measure("change", 125), "above", 25)] },
      sell: { join: "any", rules: [number(measure("change", 125), "below", 0)] },
      trail: 15,
    },
  },
  {
    id: "macd",
    name: "MACD turn",
    idea: "Trade the change of direction instead of the direction itself.",
    strategy: {
      ...START,
      buy: {
        join: "all",
        rules: [against(measure("macd"), "crossesAbove", measure("signal")), against(measure("close"), "above", measure("average", 200))],
      },
      sell: { join: "any", rules: [against(measure("macd"), "crossesBelow", measure("signal"))] },
    },
  },
  {
    id: "band",
    name: "Bollinger bounce",
    idea: "Buy an unusually low price, and sell when it is back to normal.",
    strategy: {
      ...START,
      buy: { join: "all", rules: [against(measure("close"), "crossesAbove", measure("lower", 20))] },
      sell: { join: "any", rules: [against(measure("close"), "above", measure("average", 20))] },
      stopLoss: 6,
    },
  },
];
