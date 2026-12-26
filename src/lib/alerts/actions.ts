"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireViewer } from "../account/viewer";
import { getMarketDataset } from "../market/service";
import { findStock } from "../market/universe";
import { createSupabase } from "../supabase/server";
import { dueAlerts } from "./engine";
import type { PriceAlert } from "./types";

export interface AlertActionResult {
  problem?: string;
  id?: string;
  triggered?: number;
}

const alertInput = z.object({
  symbol: z.string(),
  direction: z.enum(["above", "below"]),
  targetPrice: z.coerce.number().positive().max(1_000_000),
});
const idSchema = z.uuid();
const GONE: AlertActionResult = { problem: "That alert no longer exists. Reload the page to see your alerts." };

export async function createAlert(input: { symbol: string; direction: "above" | "below"; targetPrice: number | string }): Promise<AlertActionResult> {
  const viewer = await requireViewer("/alerts");
  const parsed = alertInput.safeParse(input);
  if (!parsed.success || !findStock(parsed.data.symbol)) return { problem: "Choose a tracked stock and a valid target price." };
  const { symbol, direction } = parsed.data;
  const targetPrice = Math.round(parsed.data.targetPrice * 100) / 100;
  if (targetPrice <= 0) return { problem: "Choose a target price greater than zero." };

  const supabase = await createSupabase();
  const { data, error } = await supabase
    .from("alerts")
    .insert({ symbol, direction, target_price: targetPrice })
    .select("id")
    .single();
  if (error) return explain(error);

  // A new alert is checked immediately against the same delayed close used by the checker.
  try {
    await triggerDueAlerts(viewer.id);
  } catch (error) {
    // The alert is saved even if the optional first check cannot finish.
    console.error("[alerts] first check failed:", error);
  }
  refresh();
  return { id: data.id };
}

/** Checks active alerts against the latest daily close and records each trigger once. */
export async function checkAlerts(): Promise<AlertActionResult> {
  const viewer = await requireViewer("/alerts");
  try {
    const triggered = await triggerDueAlerts(viewer.id);
    if (triggered > 0) refresh();
    return { triggered };
  } catch (error) {
    console.error("[alerts] check failed:", error);
    return { problem: "Alerts could not be checked. Try again in a minute." };
  }
}

export async function setAlertEnabled(id: string, enabled: boolean): Promise<AlertActionResult> {
  await requireViewer("/alerts");
  if (!idSchema.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const values = enabled
    ? { enabled: true, triggered_at: null, triggered_price: null, triggered_session: null }
    : { enabled: false };
  const { data, error } = await supabase.from("alerts").update(values).eq("id", id).select("id");
  if (error) return explain(error);
  refresh();
  return data.length ? {} : GONE;
}

export async function deleteAlert(id: string): Promise<AlertActionResult> {
  await requireViewer("/alerts");
  if (!idSchema.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const { error } = await supabase.from("alerts").delete().eq("id", id);
  if (error) return explain(error);
  refresh();
  return {};
}

async function triggerDueAlerts(userId: string): Promise<number> {
  const supabase = await createSupabase();
  const { data, error } = await supabase
    .from("alerts")
    .select("id, user_id, symbol, direction, target_price, enabled, triggered_at, triggered_price, triggered_session, created_at")
    .eq("user_id", userId)
    .eq("enabled", true)
    .is("triggered_at", null);
  if (error) throw new Error(`Active alerts did not load: ${error.message}`);
  if (!data.length) return 0;

  const alerts: PriceAlert[] = data.map((alert) => ({
    ...alert,
    direction: alert.direction as PriceAlert["direction"],
    target_price: Number(alert.target_price),
    triggered_price: alert.triggered_price === null ? null : Number(alert.triggered_price),
  }));
  const dataset = await getMarketDataset();
  const session = dataset.dates.at(-1);
  if (!session) return 0;
  const prices = Object.fromEntries(
    dataset.stocks.flatMap((stock) => {
      const price = stock.close.at(-1);
      return price === undefined ? [] : [[stock.symbol, price] as const];
    }),
  );
  const due = dueAlerts(alerts, prices);
  let triggered = 0;
  for (const alert of due) {
    const price = prices[alert.symbol];
    const { data: changed, error: updateError } = await supabase
      .from("alerts")
      .update({
        enabled: false,
        triggered_at: new Date().toISOString(),
        triggered_price: price,
        triggered_session: session,
      })
      .eq("id", alert.id)
      .eq("user_id", userId)
      .eq("enabled", true)
      .is("triggered_at", null)
      .select("id");
    if (updateError) throw new Error(`Alert could not be updated: ${updateError.message}`);
    triggered += changed.length;
  }
  return triggered;
}

function explain(error: { code: string; message: string; hint: string | null }): AlertActionResult {
  if (error.hint === "alert_limit") return { problem: error.message };
  if (error.code === "23503" || error.code === "42501") return GONE;
  console.error(`[alerts] ${error.code}: ${error.message}`);
  return { problem: "That was not saved. Try again in a minute." };
}
