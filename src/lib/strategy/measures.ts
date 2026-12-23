/** What two things have in common when it makes sense to compare them. */
export type Scale = "price" | "volume" | "points" | "percent" | "macd";

interface About {
  /** In menus. */
  label: string;
  /** In sentences: "its 50-day average". */
  phrase: (days: number) => string;
  /** For the list of explanations. */
  meaning: string;
  scale: Scale;
  /** Days it starts with. Left out when the measure has no length to choose. */
  days?: number;
}

/** Everything a rule can look at, worked out from one stock's daily prices up to that day's close. */
export const MEASURES = {
  close: {
    label: "Closing price",
    phrase: () => "its closing price",
    meaning: "The last price of the day.",
    scale: "price",
  },
  average: {
    label: "Average price (SMA)",
    phrase: (days) => `its ${days}-day average`,
    meaning: "The average closing price of the last so many days. A longer average turns more slowly.",
    scale: "price",
    days: 50,
  },
  ema: {
    label: "Weighted average (EMA)",
    phrase: (days) => `its ${days}-day EMA`,
    meaning: "An average price in which recent days count for more, so it turns sooner.",
    scale: "price",
    days: 20,
  },
  highest: {
    label: "Highest of past days",
    phrase: (days) => `the highest price of the ${days} days before`,
    meaning: "The highest price traded in the days before today. Closing above it is called a breakout.",
    scale: "price",
    days: 20,
  },
  lowest: {
    label: "Lowest of past days",
    phrase: (days) => `the lowest price of the ${days} days before`,
    meaning: "The lowest price traded in the days before today.",
    scale: "price",
    days: 10,
  },
  upper: {
    label: "Upper Bollinger band",
    phrase: (days) => `its upper ${days}-day Bollinger band`,
    meaning: "The average price plus two standard deviations: high compared with its recent range.",
    scale: "price",
    days: 20,
  },
  lower: {
    label: "Lower Bollinger band",
    phrase: (days) => `its lower ${days}-day Bollinger band`,
    meaning: "The average price minus two standard deviations: low compared with its recent range.",
    scale: "price",
    days: 20,
  },
  rsi: {
    label: "RSI",
    phrase: (days) => `its ${days}-day RSI`,
    meaning: "Runs from 0 to 100 and compares recent rises with recent falls. Under 30 is often read as oversold, over 70 as overbought.",
    scale: "points",
    days: 14,
  },
  change: {
    label: "Price change",
    phrase: (days) => `its price change over ${days} days`,
    meaning: "How far the closing price has moved over so many days, in percent.",
    scale: "percent",
    days: 120,
  },
  macd: {
    label: "MACD",
    phrase: () => "its MACD",
    meaning: "The 12-day EMA minus the 26-day EMA. Above zero, recent prices are higher than earlier ones.",
    scale: "macd",
  },
  signal: {
    label: "MACD signal line",
    phrase: () => "its MACD signal line",
    meaning: "The 9-day EMA of the MACD.",
    scale: "macd",
  },
  volume: {
    label: "Volume",
    phrase: () => "its volume",
    meaning: "Shares traded that day.",
    scale: "volume",
  },
  usual: {
    label: "Average volume",
    phrase: (days) => `its ${days}-day average volume`,
    meaning: "The average number of shares traded a day.",
    scale: "volume",
    days: 20,
  },
} as const satisfies Record<string, About>;

export type MeasureId = keyof typeof MEASURES;

export const about = (id: MeasureId): About => MEASURES[id];

/** Measures offered on the left of a rule, and for each scale the ones offered on the right. */
export const LEFT: MeasureId[] = ["close", "average", "ema", "rsi", "change", "macd", "volume"];
export const RIGHT: Record<Scale, MeasureId[]> = {
  price: ["average", "ema", "highest", "lowest", "upper", "lower"],
  volume: ["usual"],
  macd: ["signal"],
  points: [],
  percent: [],
};

/** Fixed numbers a rule can compare with, where there are any. */
export const NUMBERS: Partial<Record<Scale, { min: number; max: number; start: number; unit: string }>> = {
  points: { min: 0, max: 100, start: 30, unit: "" },
  percent: { min: -90, max: 500, start: 10, unit: "%" },
  // A MACD is in rupees, so only its sign means the same for every stock.
  macd: { min: 0, max: 0, start: 0, unit: "" },
};

export const DAYS = { min: 2, max: 200 };

export const COMPARISONS = {
  above: { label: "is above" },
  below: { label: "is below" },
  crossesAbove: { label: "crosses above" },
  crossesBelow: { label: "crosses below" },
} as const;
export type Comparison = keyof typeof COMPARISONS;
