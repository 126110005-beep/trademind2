const rupees = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** A real minus sign lines up with digits; a hyphen does not. */
const MINUS = "\u2212";

export function formatPrice(value: number): string {
  return `₹${rupees.format(value)}`;
}

/** For amounts where paise are noise. */
export function formatRupees(value: number): string {
  const rounded = Math.round(Math.abs(value));
  return `${value < 0 && rounded > 0 ? MINUS : ""}₹${whole.format(rounded)}`;
}

/** For chart axes: "₹5.2 lakh". */
export function formatRupeesShort(value: number): string {
  if (value >= 1e7) return `₹${Number((value / 1e7).toFixed(2))} cr`;
  if (value >= 1e5) return `₹${Number((value / 1e5).toFixed(2))} lakh`;
  return formatRupees(value);
}

export function formatPercent(value: number, digits = 2): string {
  const rounded = Number(Math.abs(value).toFixed(digits));
  const sign = rounded === 0 ? "" : value > 0 ? "+" : MINUS;
  return `${sign}${rounded.toFixed(digits)}%`;
}

export function formatVolume(shares: number): string {
  if (shares >= 1e7) return `${(shares / 1e7).toFixed(2)} crore`;
  if (shares >= 1e5) return `${(shares / 1e5).toFixed(2)} lakh`;
  return whole.format(shares);
}

/** Takes crore rupees and shows lakh crore once the number is large enough. */
export function formatCap(crore: number): string {
  return crore >= 1e5 ? `₹${(crore / 1e5).toFixed(2)} lakh cr` : `₹${whole.format(crore)} cr`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-23" to "23 Dec 2026", without going through a time zone. */
export function formatDate(date: string, withYear = true): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ""}`;
}

export function formatMonth(date: string): string {
  const [year, month] = date.split("-");
  return `${MONTHS[Number(month) - 1]} ${year.slice(2)}`;
}

const stamp = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Always India time, whatever the visitor's time zone. */
export function formatTimestamp(iso: string): string {
  const parts = Object.fromEntries(stamp.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  const month = MONTHS.find((name) => parts.month.startsWith(name)) ?? parts.month;
  return `${parts.day} ${month} ${parts.year}, ${parts.hour}:${parts.minute} IST`;
}

export type Direction = "up" | "down" | "flat";

export function direction(value: number): Direction {
  if (Math.abs(value) < 0.005) return "flat";
  return value > 0 ? "up" : "down";
}
