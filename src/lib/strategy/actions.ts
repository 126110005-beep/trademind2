"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { strategyNameRule, WRONG } from "../account/rules";
import { requireViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import { strategySchema, type Strategy } from "./schema";

/** `problem` is ready to show. `id` and `name` are set as they were saved. */
export interface StrategyResult {
  problem?: string;
  id?: string;
  name?: string;
}

const GONE: StrategyResult = { problem: "That strategy no longer exists. Save it as a new one to keep it." };
const INCOMPLETE: StrategyResult = { problem: "Finish the marked fields first." };
const strategyId = z.uuid();

export async function createStrategy(name: string, strategy: Strategy): Promise<StrategyResult> {
  await requireViewer("/strategies");
  const named = strategyNameRule.safeParse(name);
  if (!named.success) return { problem: WRONG.strategyName };
  const rules = strategySchema.safeParse(strategy);
  if (!rules.success) return INCOMPLETE;
  const supabase = await createSupabase();
  const { data, error } = await supabase
    .from("strategies")
    .insert({ name: named.data, rules: rules.data })
    .select("id, name")
    .single();
  if (error) return explain(error);
  refresh();
  return data;
}

export async function renameStrategy(id: string, name: string): Promise<StrategyResult> {
  await requireViewer("/strategies");
  const named = strategyNameRule.safeParse(name);
  return named.success ? change(id, { name: named.data }) : { problem: WRONG.strategyName };
}

export async function replaceRules(id: string, strategy: Strategy): Promise<StrategyResult> {
  await requireViewer("/strategies");
  const rules = strategySchema.safeParse(strategy);
  return rules.success ? change(id, { rules: rules.data }) : INCOMPLETE;
}

export async function deleteStrategy(id: string): Promise<StrategyResult> {
  await requireViewer("/strategies");
  if (!strategyId.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const { error } = await supabase.from("strategies").delete().eq("id", id);
  if (error) return explain(error);
  refresh();
  return {};
}

async function change(id: string, values: { name?: string; rules?: Strategy }): Promise<StrategyResult> {
  if (!strategyId.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const { data, error } = await supabase.from("strategies").update(values).eq("id", id).select("id, name");
  if (error) return explain(error);
  refresh();
  return data[0] ?? GONE;
}

function explain(error: { code: string; message: string; hint: string | null }): StrategyResult {
  if (error.code === "23505") return { problem: "You already have a strategy with that name." };
  if (error.hint === "strategy_limit") return { problem: error.message };
  console.error(`[strategies] ${error.code}: ${error.message}`);
  return { problem: "That was not saved. Try again in a minute." };
}
