/** NSE keeps India Standard Time, which has no daylight saving. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MINUTE = 60;

export const OPEN_MINUTE = 9 * 60 + 15;
export const CLOSE_MINUTE = 15 * 60 + 30;
/** NSE's end-of-day file is normally ready in the evening; checking from 19:00 leaves some slack. */
export const EOD_READY_MINUTE = 19 * 60;

interface IstClock {
  /** YYYY-MM-DD in India. */
  date: string;
  /** Minutes since midnight in India. */
  minute: number;
  /** 0 is Sunday. */
  weekday: number;
}

export function istClock(now: Date): IstClock {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

/** Turns NSE's "2026-12-23 16:00:27" (India time) into an ISO instant. */
export function istToIso(date: string, time = "15:30:00"): string {
  return new Date(`${date}T${time}+05:30`).toISOString();
}

const isWeekend = (weekday: number) => weekday === 0 || weekday === 6;

/** Regular hours only. Exchange holidays read as open, but simply produce no new prices. */
export function isMarketOpen(now: Date): boolean {
  const { weekday, minute } = istClock(now);
  return !isWeekend(weekday) && minute >= OPEN_MINUTE && minute <= CLOSE_MINUTE;
}

function secondsUntil(now: Date, targetMinute: number): number {
  const { minute, weekday } = istClock(now);
  let days = minute < targetMinute ? 0 : 1;
  while (isWeekend((weekday + days) % 7)) days += 1;
  return (days * 24 * 60 + targetMinute - minute) * MINUTE;
}

/** How long a daily-history snapshot stays fresh. */
export function historyLifetime(now: Date, lastSession: string): number {
  const { date, minute, weekday } = istClock(now);
  const waitingForToday = !isWeekend(weekday) && minute >= EOD_READY_MINUTE && lastSession < date;
  // Holidays look like a late file, so keep checking, but only every two hours.
  return waitingForToday ? 2 * 60 * MINUTE : Math.max(secondsUntil(now, EOD_READY_MINUTE), 10 * MINUTE);
}

/** How long a quote snapshot stays fresh. */
export function quoteLifetime(now: Date): number {
  const { weekday, minute } = istClock(now);
  // Closing prices settle for a while after 15:30.
  const active = !isWeekend(weekday) && minute >= OPEN_MINUTE && minute <= CLOSE_MINUTE + 45;
  // A refresh is one request per stock, and NSE turns busy callers away.
  return active ? 5 * MINUTE : Math.max(secondsUntil(now, OPEN_MINUTE), 5 * MINUTE);
}

export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
