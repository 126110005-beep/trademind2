export type AlertDirection = "above" | "below";
export type AlertStatus = "active" | "triggered" | "off";

export interface PriceAlert {
  id: string;
  user_id: string;
  symbol: string;
  direction: AlertDirection;
  target_price: number;
  enabled: boolean;
  triggered_at: string | null;
  triggered_price: number | null;
  triggered_session: string | null;
  created_at: string;
}

export function alertStatus(alert: Pick<PriceAlert, "enabled" | "triggered_at">): AlertStatus {
  if (alert.triggered_at) return "triggered";
  return alert.enabled ? "active" : "off";
}
