import { formatDate } from "@/lib/format";
import { addDays } from "./calendar";

export interface DailyBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CorporateAction {
  exDate: string;
  actionType: string;
  purpose: string;
  adjustmentFactor: number;
}

export interface AdjustedBars {
  bars: DailyBar[];
  notes: string[];
}

/** A large-cap stock does not open this far from its last close unless its share structure changed. */
const BREAK_THRESHOLD = 0.3;
/** Over more days than this, for which NSE had no price of the share, a large change can be a real one. */
const NEIGHBOURS = 10;

/** Shareholders sometimes get preference shares or bonds as a bonus. NSE lists a factor, but the share stays as it was. */
const isOtherPaper = ({ purpose }: CorporateAction) => /ncrps|\bncds?\b|preference|debenture/i.test(purpose);

const isDemerger = ({ purpose }: CorporateAction) => /demerg|arrangement|spin/i.test(purpose);

/**
 * Makes prices before a split, bonus or demerger comparable with prices after it.
 *
 * NSE publishes a factor for splits and bonuses but not for demergers, where the parent's price
 * drops because part of the business now trades separately. For those, the ex-date opening price
 * over the previous close is the market's own estimate of the factor, and the result is noted.
 */
export function adjustBars(raw: DailyBar[], listed: CorporateAction[]): AdjustedBars {
  const actions = listed.filter((action) => !isOtherPaper(action));
  const bars = [...raw].sort((a, b) => a.date.localeCompare(b.date)).map((bar) => ({ ...bar }));
  const notes: string[] = [];

  const scalePricesBefore = (index: number, factor: number) => {
    for (let i = 0; i < index; i += 1) {
      bars[i].open *= factor;
      bars[i].high *= factor;
      bars[i].low *= factor;
      bars[i].close *= factor;
    }
  };

  for (const action of actions) {
    const factor = action.adjustmentFactor;
    if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-6) continue;
    const index = bars.findIndex((bar) => bar.date >= action.exDate);
    if (index <= 0) continue;
    scalePricesBefore(index, factor);
    // Splits and bonuses change the number of shares, so past volume has to scale the other way.
    for (let i = 0; i < index; i += 1) bars[i].volume /= factor;
    notes.push(`Earlier prices are adjusted for: ${action.purpose.trim()} (${formatDate(action.exDate)}).`);
  }

  for (let i = 1; i < bars.length; i += 1) {
    const { date: before, close: lastClose } = bars[i - 1];
    const { date, open } = bars[i];
    const factor = open / lastClose;
    const demerger = actions.some((action) => action.exDate > before && action.exDate <= date && isDemerger(action));
    const broken = Math.abs(factor - 1) >= BREAK_THRESHOLD && addDays(before, NEIGHBOURS) >= date;
    // A small part leaving moves the price less than the threshold, so there NSE's own list decides.
    if (!broken && !(demerger && factor < 1)) continue;
    const label = demerger ? "Demerger" : "Price reset";
    scalePricesBefore(i, factor);
    notes.push(
      `${label} on ${formatDate(date)}: the price went from ₹${lastClose.toFixed(2)} to ₹${open.toFixed(2)} overnight. ` +
        `Earlier prices are scaled to match, which is an estimate.`,
    );
  }

  return { bars, notes };
}
