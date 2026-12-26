import "server-only";

import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import type { PriceAlert } from "./types";

export async function getPriceAlerts(): Promise<PriceAlert[]> {
  const viewer = await getViewer();
  if (!viewer) return [];
  const supabase = await createSupabase();
  const { data, error } = await supabase
    .from("alerts")
    .select("id, user_id, symbol, direction, target_price, enabled, triggered_at, triggered_price, triggered_session, created_at")
    .eq("user_id", viewer.id)
    .order("created_at")
    .order("id");
  if (error) throw new Error(`Alerts did not load: ${error.message}`);
  return data.map((alert) => ({
    ...alert,
    direction: alert.direction as PriceAlert["direction"],
    target_price: Number(alert.target_price),
    triggered_price: alert.triggered_price === null ? null : Number(alert.triggered_price),
  }));
}
