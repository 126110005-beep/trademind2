import type { PriceAlert } from "./types";

/** Alerts use the closing price for a session, never a price from the future. */
export function alertIsDue(alert: PriceAlert, price: number | undefined): boolean {
  if (!alert.enabled || alert.triggered_at || price === undefined || !Number.isFinite(price)) return false;
  return alert.direction === "above" ? price >= alert.target_price : price <= alert.target_price;
}

export function dueAlerts(alerts: PriceAlert[], prices: Record<string, number>): PriceAlert[] {
  return alerts.filter((alert) => alertIsDue(alert, prices[alert.symbol]));
}

export function alertMessage(alert: PriceAlert): string {
  const direction = alert.direction === "above" ? "rises to or above" : "falls to or below";
  return `${alert.symbol} ${direction} ₹${alert.target_price.toFixed(2)}.`;
}
