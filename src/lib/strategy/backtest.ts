import { addMonths } from "../market/calendar";
import { addCosts, chargesFor, NO_COSTS, RATES, totalCosts, type Costs } from "./costs";
import { daysNeeded, measureValues, type Bars } from "./indicators";
import { stocksOf, type Join, type Measure, type Rule, type Strategy } from "./schema";

/*
 * How a test runs, day by day:
 *
 * - Rules are checked at the close. Orders they cause are filled at the next day's opening price, so nothing
 *   is ever bought or sold with prices that were not known yet.
 * - Stop-losses and targets work during the day. A day that opens beyond the limit fills at the opening price.
 *   Daily prices do not show which came first when both are reached, so the stop-loss is assumed.
 * - Money is split into equal parts of the current total, one per stock. Only whole shares are bought.
 * - When more stocks qualify than there are free places, the ones with the most money traded that day go first.
 * - After a sale, the same stock is bought again only once its buy rules have stopped being true.
 */

export interface TestStock extends Bars {
  symbol: string;
  /** Position in `dates` of each bar. */
  day: number[];
}

export interface TestHistory {
  /** Trading sessions, ascending. */
  dates: string[];
  stocks: TestStock[];
}

export type Reason = "rule" | "stop" | "trail" | "target" | "sessions";

export interface Trade {
  symbol: string;
  bought: string;
  boughtAt: number;
  /** Null while the stock is still held on the last day; `soldAt` is then the last close. */
  sold: string | null;
  soldAt: number;
  reason: Reason | null;
  shares: number;
  /** Rupees after costs. */
  profit: number;
  /** The same in percent of the money put in. */
  percent: number;
  /** Trading days held. */
  sessions: number;
}

export interface Fall {
  percent: number;
  from: string;
  to: string;
}

interface Outcome {
  value: number;
  /** Percent over the whole test. */
  change: number;
  /** Percent a year, compounded. */
  yearly: number;
  /** Largest drop from a high, in percent below zero. */
  fall: Fall | null;
}

export interface BacktestResult {
  from: string;
  to: string;
  /** When the test should have begun. Earlier than `from` when the prices do not go back that far. */
  asked: string;
  capital: number;
  dates: string[];
  /** Total worth at each close, in whole rupees. */
  worth: number[];
  /** The same for buying every stock in equal parts on the first day and keeping them. Null when none traded then. */
  held: number[] | null;
  strategy: Outcome & { beforeCosts: number };
  holding: Outcome | null;
  /** Newest first. */
  trades: Trade[];
  counts: {
    closed: number;
    open: number;
    won: number;
    /** Buy signals passed over because every place was taken. */
    crowded: number;
    /** Buy signals passed over because one share cost more than a place's money. */
    tooDear: number;
  };
  /** Of finished trades, in percent after costs. */
  average: { trade: number; win: number; loss: number; sessions: number } | null;
  /** Average share of the money that was in stocks, in percent. */
  invested: number;
  costs: Costs;
  years: { year: string; strategy: number; holding: number | null }[];
  stocks: { symbol: string; trades: number; profit: number }[];
  /** Tested stocks whose prices start too late for the first possible trade, with their first day. */
  late: { symbol: string; from: string }[];
  /** Asked for, but without any prices. */
  missing: string[];
  /** Trading days the rules need before the first signal, and how many there were before the test began. */
  warmUp: { needed: number; available: number };
}

/** Trades sent to the browser. A rule that fires every day can cause thousands. */
const TRADES_SENT = 500;

export function runBacktest(history: TestHistory, strategy: Strategy): BacktestResult {
  const wanted = stocksOf(strategy);
  const stocks = history.stocks.filter(({ symbol }) => wanted.includes(symbol)).map((stock) => prepare(stock, strategy, history.dates.length));
  const { dates } = history;
  const last = dates.length - 1;
  const asked = addMonths(dates[last], -12 * strategy.years);
  // The last session on or before that day, or the first there is.
  const start = Math.max(0, dates.findLastIndex((date) => date <= asked));

  const run = simulate(dates, stocks, start, strategy, true);
  const free = simulate(dates, stocks, start, strategy, false);
  const held = holdAll(stocks, start, last, strategy);
  const closed = run.trades.filter(({ sold }) => sold !== null);
  const wins = closed.filter(({ profit }) => profit > 0);
  const losses = closed.filter(({ profit }) => profit <= 0);
  const tested = dates.slice(start);
  const measures = [...strategy.buy.rules, ...strategy.sell.rules].flatMap(measuresOf);

  return {
    from: dates[start],
    to: dates[last],
    asked,
    capital: strategy.capital,
    dates: tested,
    worth: run.worth.map(Math.round),
    held: held && held.map(Math.round),
    strategy: { ...outcome(tested, run.worth), beforeCosts: percent(strategy.capital, free.worth[free.worth.length - 1]) },
    holding: held && outcome(tested, held),
    trades: run.trades.slice(-TRADES_SENT).reverse(),
    counts: { closed: closed.length, open: run.trades.length - closed.length, won: wins.length, crowded: run.crowded, tooDear: run.tooDear },
    average: closed.length
      ? {
          trade: mean(closed.map((trade) => trade.percent)),
          win: mean(wins.map((trade) => trade.percent)),
          loss: mean(losses.map((trade) => trade.percent)),
          sessions: mean(closed.map((trade) => trade.sessions)),
        }
      : null,
    invested: run.invested * 100,
    costs: run.costs,
    years: byYear(tested, run.worth, held),
    stocks: byStock(run.trades),
    late: stocks.filter(({ day }) => day[0] > start + 1).map(({ symbol, day }) => ({ symbol, from: dates[day[0]] })),
    missing: wanted.filter((symbol) => !stocks.some((stock) => stock.symbol === symbol)),
    warmUp: { needed: Math.max(...measures.map(daysNeeded)), available: start + 1 },
  };
}

export interface ScanMatch {
  symbol: string;
  /** The latest close used for this signal. */
  price: number;
  date: string;
  /** Move from the previous traded close, in percent. */
  change: number;
}

/**
 * Finds stocks whose buy rules are true at the latest session. This deliberately uses the
 * same prepared indicators and rule evaluation as a backtest, so a scan cannot look ahead.
 */
export function scan(history: TestHistory, strategy: Strategy): ScanMatch[] {
  const last = history.dates.length - 1;
  if (last < 0) return [];
  const wanted = stocksOf(strategy);
  return history.stocks
    .filter(({ symbol }) => wanted.includes(symbol))
    .flatMap((raw) => {
      const stock = prepare(raw, strategy, history.dates.length);
      const bar = stock.at[last];
      // A stock that did not trade on the last session is not a current match.
      if (bar < 0 || stock.day[bar] !== last || stock.buy[last] !== 1) return [];
      const previous = bar > 0 ? stock.close[bar - 1] : undefined;
      const price = stock.close[bar];
      return [
        {
          symbol: stock.symbol,
          price,
          date: history.dates[last],
          change: previous && previous > 0 ? (price / previous - 1) * 100 : 0,
        },
      ];
    })
    .sort((a, b) => b.change - a.change || a.symbol.localeCompare(b.symbol));
}

export interface StrategySignals extends TestStock {
  /** Bar on each session, or -1 when the stock did not trade. */
  at: Int32Array;
  /** Whether the rules are true at the close of each bar, using no later prices. */
  buy: Uint8Array;
  sell: Uint8Array;
}

/** The same close-based rule evaluation used by a backtest, exposed for server-side automation. */
export function strategySignals(history: TestHistory, strategy: Strategy): StrategySignals[] {
  const wanted = stocksOf(strategy);
  return history.stocks
    .filter(({ symbol }) => wanted.includes(symbol))
    .map((stock) => prepare(stock, strategy, history.dates.length));
}

interface Prepared extends TestStock {
  /** Bar on each session, or -1 when the stock did not trade. */
  at: Int32Array;
  /** Whether the rules are true at the close of each bar. */
  buy: Uint8Array;
  sell: Uint8Array;
}

function prepare(stock: TestStock, { buy, sell }: Strategy, sessions: number): Prepared {
  const at = new Int32Array(sessions).fill(-1);
  stock.day.forEach((day, bar) => (at[day] = bar));
  const known = new Map<string, ArrayLike<number>>();
  const values = (measure: Measure) => {
    const key = `${measure.id} ${measure.days}`;
    const found = known.get(key) ?? measureValues(stock, measure);
    known.set(key, found);
    return found;
  };
  return { ...stock, at, buy: evaluate(buy, stock.close.length, values), sell: evaluate(sell, stock.close.length, values) };
}

const measuresOf = ({ left, right }: Rule): Measure[] => ("measure" in right ? [left, right.measure] : [left]);

function evaluate(group: { join: Join; rules: Rule[] }, length: number, values: (measure: Measure) => ArrayLike<number>): Uint8Array {
  const result = new Uint8Array(length);
  if (!group.rules.length) return result;
  const tests = group.rules.map(({ left, is, right }) => {
    const a = values(left);
    const b = "measure" in right ? values(right.measure) : null;
    const [value, times] = "measure" in right ? [0, right.times] : [right.value, 1];
    const other = (bar: number) => (b ? b[bar] * times : value);
    return (bar: number): boolean => {
      switch (is) {
        case "above":
          return a[bar] > other(bar);
        case "below":
          return a[bar] < other(bar);
        case "crossesAbove":
          return bar > 0 && a[bar] > other(bar) && a[bar - 1] <= other(bar - 1);
        case "crossesBelow":
          return bar > 0 && a[bar] < other(bar) && a[bar - 1] >= other(bar - 1);
      }
    };
  });
  for (let bar = 0; bar < length; bar += 1) {
    result[bar] = Number(group.join === "all" ? tests.every((test) => test(bar)) : tests.some((test) => test(bar)));
  }
  return result;
}

interface Position {
  stock: Prepared;
  shares: number;
  day: number;
  price: number;
  /** Buying price and charges together. */
  paid: number;
  peak: number;
  /** Set at a close, carried out at the next opening price. */
  leaving: Reason | null;
}

interface Run {
  worth: number[];
  trades: Trade[];
  costs: Costs;
  invested: number;
  crowded: number;
  tooDear: number;
}

function simulate(dates: string[], stocks: Prepared[], start: number, strategy: Strategy, withCosts: boolean): Run {
  const { capital, positions: places, stopLoss, target, trail, sessions, brokerage } = strategy;
  const slip = withCosts ? strategy.slip / 100 : 0;
  const charge = (side: "buy" | "sell", value: number) => (withCosts ? chargesFor(side, value, brokerage) : NO_COSTS);

  let cash = capital;
  let costs = NO_COSTS;
  const held = new Map<string, Position>();
  let queue: Prepared[] = [];
  /** Sold, and the buy rules have been true ever since. */
  const resting = new Set<string>();
  /** Passed over since the buy rules became true, so that each signal counts once however long it lasts. */
  const passed = new Set<string>();
  const trades: Trade[] = [];
  const worth = [capital];
  let invested = 0;
  let crowded = 0;
  let tooDear = 0;

  const sell = (position: Position, day: number, quoted: number, reason: Reason) => {
    const { stock, shares, paid, price } = position;
    const received = quoted * (1 - slip);
    const charges = charge("sell", received * shares);
    const profit = received * shares - totalCosts(charges) - paid;
    cash += paid + profit;
    costs = addCosts(costs, { ...charges, slip: (quoted - received) * shares });
    held.delete(stock.symbol);
    resting.add(stock.symbol);
    trades.push({
      symbol: stock.symbol,
      bought: dates[position.day],
      boughtAt: paise(price),
      sold: dates[day],
      soldAt: paise(received),
      reason,
      shares,
      profit: paise(profit),
      percent: (profit / paid) * 100,
      sessions: day - position.day,
    });
  };

  /** Says whether at least one share could be bought. */
  const buy = (stock: Prepared, day: number, budget: number): boolean => {
    const quoted = stock.open[stock.at[day]];
    const price = quoted * (1 + slip);
    // Charges are a small part of the order, so this starts at most a few shares too high.
    let shares = Math.floor(budget / price);
    let charges = charge("buy", shares * price);
    while (shares > 0 && shares * price + totalCosts(charges) > budget) {
      shares -= 1;
      charges = charge("buy", shares * price);
    }
    if (shares < 1) return false;
    const paid = shares * price + totalCosts(charges);
    cash -= paid;
    costs = addCosts(costs, { ...charges, slip: (price - quoted) * shares });
    held.set(stock.symbol, { stock, shares, day, price, paid, peak: price, leaving: null });
    return true;
  };

  for (let day = start; day < dates.length; day += 1) {
    if (day > start) {
      for (const position of [...held.values()]) {
        const bar = position.stock.at[day];
        if (position.leaving && bar >= 0) sell(position, day, position.stock.open[bar], position.leaving);
      }
      const part = worth[worth.length - 1] / places;
      for (const stock of queue) {
        if (stock.at[day] < 0) continue;
        const full = held.size >= places;
        if (!full && buy(stock, day, Math.min(part, cash))) continue;
        if (passed.has(stock.symbol)) continue;
        passed.add(stock.symbol);
        if (full) crowded += 1;
        else tooDear += 1;
      }

      for (const position of [...held.values()]) {
        const bar = position.stock.at[day];
        if (bar < 0) continue;
        const { open, high, low } = position.stock;
        const stopAt = stopLoss === null ? 0 : position.price * (1 - stopLoss / 100);
        // The day's own high is left out: it may have come after the low.
        const trailAt = trail === null ? 0 : position.peak * (1 - trail / 100);
        const limit = Math.max(stopAt, trailAt);
        const goal = target === null ? Infinity : position.price * (1 + target / 100);
        if (low[bar] <= limit) sell(position, day, Math.min(open[bar], limit), trailAt > stopAt ? "trail" : "stop");
        else if (high[bar] >= goal) sell(position, day, Math.max(open[bar], goal), "target");
        else position.peak = Math.max(position.peak, high[bar]);
      }
    }

    let inStocks = 0;
    for (const { stock, shares } of held.values()) inStocks += shares * lastClose(stock, day);
    if (day > start) {
      worth.push(cash + inStocks);
      invested += inStocks / (cash + inStocks);
    }

    queue = [];
    for (const stock of stocks) {
      const bar = stock.at[day];
      if (bar < 0) continue;
      const position = held.get(stock.symbol);
      const qualifies = stock.buy[bar] === 1;
      if (!qualifies) {
        resting.delete(stock.symbol);
        passed.delete(stock.symbol);
      }
      if (position) {
        if (stock.sell[bar]) position.leaving ??= "rule";
        else if (sessions !== null && day - position.day + 1 >= sessions) position.leaving ??= "sessions";
      } else if (qualifies && !resting.has(stock.symbol)) {
        queue.push(stock);
      }
    }
    queue.sort((a, b) => traded(b, day) - traded(a, day) || a.symbol.localeCompare(b.symbol));
  }

  const end = dates.length - 1;
  for (const { stock, shares, day, price, paid } of held.values()) {
    const close = lastClose(stock, end);
    const profit = shares * close - paid;
    trades.push({
      symbol: stock.symbol,
      bought: dates[day],
      boughtAt: paise(price),
      sold: null,
      soldAt: close,
      reason: null,
      shares,
      profit: paise(profit),
      percent: (profit / paid) * 100,
      sessions: end - day,
    });
  }
  return { worth, trades, costs, invested: worth.length > 1 ? invested / (worth.length - 1) : 0, crowded, tooDear };
}

const traded = ({ at, close, volume }: Prepared, day: number) => close[at[day]] * volume[at[day]];

/** The newest close on or before a session. Only asked for stocks that have traded by then. */
function lastClose({ at, close }: Prepared, day: number): number {
  let back = day;
  while (at[back] < 0) back -= 1;
  return close[at[back]];
}

/**
 * The yardstick: every stock bought in equal parts at the first opening price the strategy could have
 * used, with the same buying costs, and never sold. Allows parts of a share, so that expensive stocks count.
 * A stock without a price on just that day is bought on its next one. One that starts later is left out.
 */
function holdAll(stocks: Prepared[], start: number, last: number, { capital, brokerage, slip }: Strategy): number[] | null {
  const day = start + 1;
  const bought = stocks.flatMap((stock) => {
    const bar = stock.day.findIndex((session) => session >= day);
    return bar >= 0 && stock.day[0] <= day ? [{ stock, from: stock.day[bar], price: stock.open[bar] }] : [];
  });
  if (!bought.length) return null;
  const part = capital / bought.length;
  const { brokerage: fee } = chargesFor("buy", part, brokerage);
  const rate = 1 + RATES.tax + RATES.stamp + (RATES.exchange + RATES.sebi) * (1 + RATES.gst);
  const spent = (part - fee * (1 + RATES.gst)) / rate;
  const shares = bought.map(({ price }) => spent / (price * (1 + slip / 100)));
  const worth = [capital];
  for (let now = day; now <= last; now += 1) {
    worth.push(bought.reduce((sum, { stock, from }, i) => sum + (now < from ? part : shares[i] * lastClose(stock, now)), 0));
  }
  return worth;
}

function outcome(dates: string[], worth: number[]): Outcome {
  const [first, value] = [worth[0], worth[worth.length - 1]];
  const days = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000;
  return {
    value: paise(value),
    change: percent(first, value),
    yearly: days > 0 ? ((value / first) ** (365.25 / days) - 1) * 100 : 0,
    fall: deepestFall(dates, worth),
  };
}

export function deepestFall(dates: string[], worth: number[]): Fall | null {
  let peak = 0;
  let deepest: Fall | null = null;
  for (let i = 1; i < worth.length; i += 1) {
    if (worth[i] >= worth[peak]) peak = i;
    const down = percent(worth[peak], worth[i]);
    if (down < (deepest?.percent ?? 0)) deepest = { percent: down, from: dates[peak], to: dates[i] };
  }
  return deepest;
}

/** From the last close of one calendar year to the last close of the next. */
function byYear(dates: string[], worth: number[], held: number[] | null): BacktestResult["years"] {
  const years: BacktestResult["years"] = [];
  let from = 0;
  for (let i = 1; i < dates.length; i += 1) {
    const year = dates[i].slice(0, 4);
    if (dates[i + 1]?.startsWith(year)) continue;
    years.push({ year, strategy: percent(worth[from], worth[i]), holding: held && percent(held[from], held[i]) });
    from = i;
  }
  return years;
}

function byStock(trades: Trade[]): BacktestResult["stocks"] {
  const stocks = new Map<string, BacktestResult["stocks"][number]>();
  for (const { symbol, profit } of trades) {
    const known = stocks.get(symbol) ?? { symbol, trades: 0, profit: 0 };
    stocks.set(symbol, { symbol, trades: known.trades + 1, profit: paise(known.profit + profit) });
  }
  return [...stocks.values()].sort((a, b) => b.profit - a.profit);
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const percent = (from: number, to: number) => (to / from - 1) * 100;
const paise = (value: number) => Math.round(value * 100) / 100;
