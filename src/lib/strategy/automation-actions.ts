"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";

const id = z.uuid();
const status = z.enum(["enabled", "paused", "stopped"]);

export interface AutomationActionResult {
  problem?: string;
  status?: "enabled" | "paused" | "stopped";
}

/** Change only the signed-in owner's strategy. The RPC also checks ownership in the database. */
export async function setStrategyAutomation(strategyId: string, next: "enabled" | "paused" | "stopped"): Promise<AutomationActionResult> {
  await requireViewer("/strategies");
  if (!id.safeParse(strategyId).success || !status.safeParse(next).success) {
    return { problem: "That automation setting is not valid." };
  }
  const supabase = await createSupabase();
  const { data, error } = await supabase.rpc("set_strategy_automation", {
    p_strategy_id: strategyId,
    p_status: next,
  });
  if (error) {
    if (error.code === "P0002" || error.code === "42501") return { problem: "That strategy is not available." };
    console.error(`[automation] ${error.code}: ${error.message}`);
    return { problem: "The automation setting was not saved. Try again." };
  }
  const result = data && typeof data === "object" && !Array.isArray(data) ? data as { status?: unknown } : null;
  refresh();
  return { status: result?.status === "enabled" || result?.status === "paused" || result?.status === "stopped" ? result.status : next };
}
