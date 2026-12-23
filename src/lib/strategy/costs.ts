import type { Strategy } from "./schema";

/**
 * What buying and selling shares for delivery costs on NSE, as fractions of the order's value.
 *
 * Checked in December 2026 against Zerodha's list of charges (https://zerodha.com/charges/), NSE circular
 * NSE/FATAX/73524 (transaction tax unchanged for delivery by the Finance Act 2026) and NSE/FA/73061
 * (transaction charge from 1 March 2026). The same rates are used for the whole test, although they have
 * changed a little over the years.
 */
export const RATES = {
  checked: "December 2026",
  /** Securities transaction tax, on buying and on selling. */
  tax: 0.001,
  /** NSE's transaction charge, with its investor protection fund. */
  exchange: 0.0000307,
  /** SEBI's turnover fee. */
  sebi: 0.000001,
  /** Stamp duty, on buying only. */
  stamp: 0.00015,
  /** On brokerage, the transaction charge and SEBI's fee. */
  gst: 0.18,
  /** Rupees per stock and day of selling, for taking the shares out of the demat account, GST included. */
  depository: 15.34,
};

export interface Costs {
  brokerage: number;
  tax: number;
  exchange: number;
  stamp: number;
  gst: number;
  depository: number;
  /** Not a charge: the difference between the quoted price and the one paid or received. */
  slip: number;
}

export const NO_COSTS: Costs = { brokerage: 0, tax: 0, exchange: 0, stamp: 0, gst: 0, depository: 0, slip: 0 };

export const totalCosts = (costs: Costs) => Object.values(costs).reduce((sum: number, cost: number) => sum + cost, 0);

export const addCosts = (a: Costs, b: Costs) =>
  Object.fromEntries((Object.keys(a) as (keyof Costs)[]).map((key) => [key, a[key] + b[key]])) as unknown as Costs;

/** Charges for one order of `value` rupees. */
export function chargesFor(side: "buy" | "sell", value: number, { percent, most }: Strategy["brokerage"]): Costs {
  const brokerage = Math.min((value * percent) / 100, most ?? Infinity);
  const exchange = value * (RATES.exchange + RATES.sebi);
  return {
    brokerage,
    tax: value * RATES.tax,
    exchange,
    stamp: side === "buy" ? value * RATES.stamp : 0,
    gst: (brokerage + exchange) * RATES.gst,
    depository: side === "sell" ? RATES.depository : 0,
    slip: 0,
  };
}
