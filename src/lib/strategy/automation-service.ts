import "server-only";

import { istClock } from "../market/calendar";
import { getMarketHistory } from "../market/service";
import type { MarketDataset, MarketHistory } from "../market/types";
import { validatePaperFill } from "../paper/engine";
import { readPaperStateForUser, syncPaperHistory } from "../paper/execution";
import type { PaperFillCandidate } from "../paper/types";
import { createSupabaseService } from "../supabase/server";
import type { Json } from "../supabase/database";
import {
  automationMarketSkip,
  planAutomation,
  type AutomationOrder,
  type AutomationPlan,
  type AutomationSkip,
} from "./automation";
import { getLongHistory, type LongHistory } from "./history";
import { strategySchema } from "./schema";
import { AUTOMATION_FREE_TIER_NOTE } from "./automation-shared";

export { AUTOMATION_FREE_TIER_NOTE } from "./automation-shared";

export interface EnabledAutomation {
  userId: string;
  strategyId: string;
  name: string;
  rules: unknown;
  cursor: string | null;
  enabledFrom: string;
}

export interface AutomationRunResult {
  strategyId: string;
  status: "succeeded" | "skipped" | "failed" | "already_running" | "already_succeeded" | "ignored";
  reason?: string;
  filled: number;
  skipped: number;
}

export interface AutomationBatchResult {
  runs: AutomationRunResult[];
  filled: number;
  skipped: number;
  failed: number;
  ignored: number;
  freeTierNote: string;
}

interface AutomationHistory {
  recent: MarketHistory;
  long: LongHistory;
  dataset: MarketDataset;
}

interface RpcObject {
  [key: string]: unknown;
}

function object(value: Json | null): RpcObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RpcObject : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Convert the archived trading-day columns back to aligned closes for paper risk replay. */
function alignedDataset(long: LongHistory, recent: MarketHistory): MarketDataset {
  const through = recent.dates.at(-1) ?? long.dates.at(-1) ?? "";
  const dates = long.dates.filter((date) => date <= through);
  const stocks = long.stocks.map((stock) => {
    const bars = new Map(stock.day.map((day, index) => [long.dates[day], index] as const));
    let previous = stock.close[0] ?? 0;
    const close: number[] = [];
    const volume: number[] = [];
    for (const date of dates) {
      const index = bars.get(date);
      if (index !== undefined) previous = stock.close[index];
      close.push(previous);
      volume.push(index === undefined ? 0 : stock.volume[index]);
    }
    return { symbol: stock.symbol, close, volume, sharesCr: null, notes: [] };
  });
  return {
    status: long.status,
    provider: recent.provider,
    sourceNote: recent.sourceNote,
    asOf: long.asOf,
    fetchedAt: recent.fetchedAt,
    dates,
    stocks,
    indices: [],
    missing: [],
  };
}

async function automationHistory(now: Date): Promise<{ history?: AutomationHistory; reason?: string }> {
  const recent = await getMarketHistory();
  const reason = automationMarketSkip(recent, now);
  if (reason) return { reason };
  const long = await getLongHistory();
  if (long.status !== "DELAYED") return { reason: "Automated trades require delayed, exchange closing prices." };
  const latest = recent.dates.at(-1);
  if (!latest || long.dates.at(-1) !== latest) return { reason: "The long history and latest closing prices do not agree." };
  return { history: { recent, long, dataset: alignedDataset(long, recent) } };
}

/** Read only rows whose owner is also the owner on the saved strategy and open activation period. */
export async function listEnabledAutomation(): Promise<{ rows: EnabledAutomation[]; ignored: number }> {
  const supabase = await createSupabaseService();
  const { data: states, error: stateError } = await supabase
    .from("strategy_automation_state")
    .select("strategy_id,user_id,cursor_session,starts_at")
    .eq("status", "enabled")
    .order("user_id")
    .order("strategy_id");
  if (stateError) throw new Error(`Automation states did not load: ${stateError.message}`);
  if (!states.length) return { rows: [], ignored: 0 };
  const ids = states.map((row) => row.strategy_id);
  const [strategyResult, periodResult] = await Promise.all([
    supabase.from("strategies").select("id,user_id,name,rules").in("id", ids),
    supabase
      .from("strategy_automation_periods")
      .select("strategy_id,user_id,starts_at,ends_at")
      .in("strategy_id", ids)
      .eq("status", "enabled")
      .is("ends_at", null)
      .order("starts_at"),
  ]);
  if (strategyResult.error) throw new Error(`Automation strategies did not load: ${strategyResult.error.message}`);
  if (periodResult.error) throw new Error(`Automation periods did not load: ${periodResult.error.message}`);

  const rows: EnabledAutomation[] = [];
  let ignored = 0;
  for (const state of states) {
    const strategy = strategyResult.data.find((row) => row.id === state.strategy_id);
    const periods = periodResult.data.filter((row) => row.strategy_id === state.strategy_id);
    const period = periods.at(-1);
    if (
      !strategy ||
      strategy.user_id !== state.user_id ||
      period?.user_id !== state.user_id ||
      periods.length !== 1
    ) {
      ignored += 1;
      continue;
    }
    rows.push({
      userId: state.user_id,
      strategyId: state.strategy_id,
      name: strategy.name,
      rules: strategy.rules,
      cursor: state.cursor_session,
      enabledFrom: period.starts_at,
    });
  }
  return { rows, ignored };
}

async function record(
  runId: string,
  userId: string,
  strategyId: string,
  kind: string,
  status: string,
  details: {
    session?: string | null;
    signalSession?: string | null;
    requestId?: string | null;
    orderId?: string | null;
    reason?: string | null;
  } = {},
): Promise<void> {
  const supabase = await createSupabaseService();
  const { error } = await supabase.rpc("record_strategy_automation_event", {
    p_run_id: runId,
    p_user_id: userId,
    p_strategy_id: strategyId,
    p_kind: kind,
    p_status: status,
    p_session: details.session ?? null,
    p_signal_session: details.signalSession ?? null,
    p_request_id: details.requestId ?? null,
    p_order_id: details.orderId ?? null,
    p_reason: details.reason ?? null,
  });
  if (error) throw new Error(`Automation event was not saved: ${error.message}`);
}

async function finish(
  runId: string,
  userId: string,
  status: "succeeded" | "failed" | "skipped" | "stopped",
  cursor: string | null,
): Promise<void> {
  const supabase = await createSupabaseService();
  const { data, error } = await supabase.rpc("finish_strategy_automation_run", {
    p_run_id: runId,
    p_user_id: userId,
    p_status: status,
    p_cursor_to: cursor,
  });
  if (error) throw new Error(`Automation run did not finish: ${error.message}`);
  const result = object(data);
  if (result.status === "error") throw new Error(text(result.reason) ?? "Automation run could not be finished.");
}

async function claimedRun(runId: string, userId: string, strategyId: string) {
  const supabase = await createSupabaseService();
  const { data, error } = await supabase
    .from("strategy_automation_runs")
    .select("id,user_id,strategy_id,status,lease_expires_at")
    .eq("id", runId)
    .maybeSingle();
  if (error) throw new Error(`Automation run did not load: ${error.message}`);
  if (!data || data.user_id !== userId || data.strategy_id !== strategyId || data.status !== "running") return null;
  return data;
}

function candidateFor(order: AutomationOrder, userId: string, strategyId: string, runId: string, requestedAt: string): PaperFillCandidate {
  return {
    id: order.requestId,
    sequence: 0,
    user_id: userId,
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price: order.price,
    fees: order.fees,
    gross: Math.round(order.quantity * order.price * 100) / 100,
    session: order.fillSession,
    created_at: requestedAt,
    request_id: order.requestId,
    requested_at: requestedAt,
    order_type: "market",
    limit_order_id: null,
    automation_strategy_id: strategyId,
    automation_run_id: runId,
    automation_signal_session: order.signalSession,
  };
}

type FillResult =
  | { status: "filled"; orderId: string; duplicate: boolean }
  | { status: "rejected"; reason: string }
  | { status: "skipped"; reason: string }
  | { status: "stale"; reason: string };

async function fillOrder(
  order: AutomationOrder,
  userId: string,
  strategyId: string,
  runId: string,
  dataset: MarketDataset,
): Promise<FillResult> {
  const supabase = await createSupabaseService();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const state = await readPaperStateForUser(userId);
    if (!state) return { status: "skipped", reason: "Your paper portfolio is not ready yet." };
    const existing = state.orders.find((row) => row.request_id === order.requestId);
    if (existing) {
      if (
        existing.automation_strategy_id !== strategyId ||
        existing.automation_signal_session !== order.signalSession ||
        existing.session !== order.fillSession ||
        existing.symbol !== order.symbol ||
        existing.side !== order.side
      ) {
        return { status: "rejected", reason: "The request id belongs to a different automation order." };
      }
      return { status: "filled", orderId: existing.id, duplicate: true };
    }
    const requestedAt = order.requestedAt;
    const candidate = candidateFor(order, userId, strategyId, runId, requestedAt);
    const validation = validatePaperFill(state, candidate, dataset);
    const { data, error } = await supabase.rpc("place_strategy_automation_order", {
      p_run_id: runId,
      p_user_id: userId,
      p_strategy_id: strategyId,
      p_request_id: order.requestId,
      p_signal_session: order.signalSession,
      p_fill_session: order.fillSession,
      p_symbol: order.symbol,
      p_side: order.side,
      p_quantity: order.quantity,
      p_price: order.price,
      p_fees: order.fees,
      p_requested_at: requestedAt,
      p_expected_revision: state.portfolio.revision ?? 0,
      p_daily_pnl: validation.dailyPnl,
      p_validation_problem: validation.problem,
    });
    if (error?.hint === "paper_stale") continue;
    if (error) throw new Error(`Automation fill failed: ${error.message}`);
    const result = object(data);
    const status = text(result.status);
    if (status === "stale") continue;
    if (status === "filled") {
      const orderId = text(result.order_id);
      if (!orderId) throw new Error("Automation fill returned no order id.");
      return { status: "filled", orderId, duplicate: result.duplicate === true };
    }
    if (status === "rejected" || status === "skipped" || status === "error") {
      return { status: status === "error" ? "skipped" : status, reason: text(result.reason) ?? "The automated order was not filled." };
    }
    throw new Error("Automation fill returned an unknown result.");
  }
  return { status: "stale", reason: "The paper portfolio kept changing; retry the run." };
}

async function skipEvent(
  runId: string,
  userId: string,
  strategyId: string,
  skip: AutomationSkip,
): Promise<void> {
  await record(runId, userId, strategyId, "signal", "skipped", {
    session: skip.fillSession,
    signalSession: skip.signalSession,
    requestId: skip.requestId ?? null,
    reason: skip.reason,
  });
}

async function executeClaimed(
  row: EnabledAutomation,
  runId: string,
  now: Date,
): Promise<Omit<AutomationRunResult, "strategyId">> {
  const supabase = await createSupabaseService();
  const [stateResult, strategyResult, periodResult] = await Promise.all([
    supabase.from("strategy_automation_state").select("user_id,status,cursor_session,starts_at").eq("strategy_id", row.strategyId).maybeSingle(),
    supabase.from("strategies").select("user_id,rules").eq("id", row.strategyId).maybeSingle(),
    supabase.from("strategy_automation_periods").select("user_id,starts_at,ends_at").eq("strategy_id", row.strategyId).eq("status", "enabled").is("ends_at", null).maybeSingle(),
  ]);
  if (stateResult.error || strategyResult.error || periodResult.error) throw new Error("Automation state did not load.");
  const state = stateResult.data;
  const strategy = strategyResult.data;
  const period = periodResult.data;
  if (!state || !strategy || !period || state.user_id !== row.userId || strategy.user_id !== row.userId || period.user_id !== row.userId || state.status !== "enabled") {
    await record(runId, row.userId, row.strategyId, "run", "skipped", { reason: "The strategy is no longer enabled for this owner." });
    await finish(runId, row.userId, "skipped", state?.cursor_session ?? row.cursor);
    return { status: "skipped", reason: "The strategy is no longer enabled.", filled: 0, skipped: 1 };
  }

  let history: AutomationHistory;
  try {
    const loaded = await automationHistory(now);
    if (!loaded.history) {
      const reason = loaded.reason ?? "Market data is unavailable.";
      await record(runId, row.userId, row.strategyId, "market", "skipped", { reason });
      await finish(runId, row.userId, "skipped", state.cursor_session);
      return { status: "skipped", reason, filled: 0, skipped: 1 };
    }
    history = loaded.history;
  } catch {
    const reason = "Market history could not be loaded; no automated order was placed.";
    await record(runId, row.userId, row.strategyId, "market", "skipped", { reason });
    await finish(runId, row.userId, "skipped", state.cursor_session);
    return { status: "skipped", reason, filled: 0, skipped: 1 };
  }

  const parsed = strategySchema.safeParse(strategy.rules);
  if (!parsed.success) {
    const reason = "The saved strategy rules are incomplete; no automated order was placed.";
    await record(runId, row.userId, row.strategyId, "strategy", "skipped", { reason });
    await finish(runId, row.userId, "skipped", state.cursor_session);
    return { status: "skipped", reason, filled: 0, skipped: 1 };
  }
  const paper = await readPaperStateForUser(row.userId);
  if (!paper) {
    const reason = "Your paper portfolio is not ready yet.";
    await record(runId, row.userId, row.strategyId, "portfolio", "skipped", { reason });
    await finish(runId, row.userId, "skipped", state.cursor_session);
    return { status: "skipped", reason, filled: 0, skipped: 1 };
  }

  const plan: AutomationPlan = planAutomation({
    history: history.long,
    strategy: parsed.data,
    state: paper,
    userId: row.userId,
    strategyId: row.strategyId,
    cursor: state.cursor_session,
    enabledFrom: period.starts_at,
    through: history.recent.dates.at(-1),
  });
  let filled = 0;
  let skipped = 0;
  let duplicate = 0;

  for (const step of plan.steps) {
    if (step.type === "skip") {
      await skipEvent(runId, row.userId, row.strategyId, step.skip);
      skipped += 1;
      continue;
    }
    const result = await fillOrder(step.order, row.userId, row.strategyId, runId, history.dataset);
    if (result.status === "stale") throw new Error(result.reason);
    if (result.status === "rejected" || result.status === "skipped") {
      await record(runId, row.userId, row.strategyId, "order", result.status, {
        session: step.order.fillSession,
        signalSession: step.order.signalSession,
        requestId: step.order.requestId,
        reason: result.reason,
      });
      await finish(runId, row.userId, "skipped", state.cursor_session);
      return { status: "skipped", reason: result.reason, filled, skipped: skipped + 1 };
    }
    await record(runId, row.userId, row.strategyId, "order", result.duplicate ? "duplicate" : "filled", {
      session: step.order.fillSession,
      signalSession: step.order.signalSession,
      requestId: step.order.requestId,
      orderId: result.orderId,
      reason: result.duplicate ? "The original fill was returned; no duplicate was created." : step.order.reason,
    });
    if (result.duplicate) duplicate += 1;
    else filled += 1;
  }

  if (filled > 0 || duplicate > 0) await syncPaperHistory(row.userId, history.recent);
  const cursor = plan.through ?? state.cursor_session;
  await finish(runId, row.userId, "succeeded", cursor);
  await record(runId, row.userId, row.strategyId, "run", "succeeded", {
    session: cursor,
    reason: `${filled} filled, ${duplicate} already present, ${skipped} skipped.`,
  });
  return { status: "succeeded", filled, skipped: skipped + duplicate };
}

/** Run every enabled strategy without cookies, a browser page, or a caller-supplied user id. */
export async function runEnabledAutomations(now = new Date()): Promise<AutomationBatchResult> {
  const listed = await listEnabledAutomation();
  const runs: AutomationRunResult[] = [];
  let ignored = listed.ignored;
  for (const row of listed.rows) {
    const supabase = await createSupabaseService();
    const { data, error } = await supabase.rpc("claim_strategy_automation_run", {
      p_user_id: row.userId,
      p_strategy_id: row.strategyId,
      p_occurrence: istClock(now).date,
      p_scheduled_for: now.toISOString(),
    });
    if (error) {
      runs.push({ strategyId: row.strategyId, status: "failed", reason: "The run could not be claimed.", filled: 0, skipped: 0 });
      continue;
    }
    const claim = object(data);
    const runId = text(claim.run_id);
    if (claim.claimed !== true || !runId) {
      const reason = text(claim.reason) ?? "The run is already claimed.";
      runs.push({
        strategyId: row.strategyId,
        status: reason === "already_succeeded" ? "already_succeeded" : "already_running",
        reason,
        filled: 0,
        skipped: 0,
      });
      continue;
    }
    try {
      if (!await claimedRun(runId, row.userId, row.strategyId)) {
        ignored += 1;
        try {
          // This is a no-op when the run belongs to somebody else; never use another owner's id here.
          await finish(runId, row.userId, "failed", row.cursor);
        } catch {
          // The lease expiry remains the final safeguard for an unverified claim.
        }
        runs.push({ strategyId: row.strategyId, status: "ignored", reason: "The claimed run owner did not match.", filled: 0, skipped: 0 });
        continue;
      }
      const result = await executeClaimed(row, runId, now);
      runs.push({ strategyId: row.strategyId, ...result });
    } catch (error) {
      const reason = error instanceof Error && error.message.includes("Automation fill failed")
        ? "An automated fill could not be saved; no further orders were placed."
        : "The automation run failed; no further orders were placed.";
      console.error(`[automation] ${row.strategyId}:`, error);
      try {
        await record(runId, row.userId, row.strategyId, "run", "failed", { reason });
        await finish(runId, row.userId, "failed", row.cursor);
      } catch (finishError) {
        console.error(`[automation] could not finish ${row.strategyId}:`, finishError);
      }
      runs.push({ strategyId: row.strategyId, status: "failed", reason, filled: 0, skipped: 0 });
    }
  }
  return {
    runs,
    filled: runs.reduce((sum, run) => sum + run.filled, 0),
    skipped: runs.reduce((sum, run) => sum + run.skipped, 0),
    failed: runs.filter((run) => run.status === "failed").length,
    ignored,
    freeTierNote: AUTOMATION_FREE_TIER_NOTE,
  };
}
