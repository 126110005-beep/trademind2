import "server-only";

import type { MarketDataset } from "../market/types";
import { createSupabaseService } from "../supabase/server";
import type { Json } from "../supabase/database";
import { buildPortfolioHistory, nextPaperLimitAction, validatePaperFill } from "./engine";
import type { PaperLimitOrder, PaperOrder, PaperPortfolio, PaperSnapshot, PaperState } from "./types";

interface RpcResult {
  status?: string;
  reason?: string | null;
  order_id?: string | null;
}

function numberValue(value: unknown): number {
  return Number(value);
}

function mapOrder(row: Record<string, unknown>): PaperOrder {
  return {
    ...(row as unknown as PaperOrder),
    sequence: numberValue(row.sequence),
    quantity: numberValue(row.quantity),
    price: numberValue(row.price),
    fees: numberValue(row.fees),
    gross: numberValue(row.gross),
    request_id: (row.request_id as string | null) ?? (row.id as string),
    requested_at: (row.requested_at as string | null) ?? (row.created_at as string),
    order_type: (row.order_type as PaperOrder["order_type"]) ?? "market",
    limit_order_id: (row.limit_order_id as string | null) ?? null,
  };
}

function mapLimit(row: Record<string, unknown>): PaperLimitOrder {
  return {
    ...(row as unknown as PaperLimitOrder),
    quantity: numberValue(row.quantity),
    limit_price: numberValue(row.limit_price),
    fill_order_id: (row.fill_order_id as string | null) ?? null,
    fill_session: (row.fill_session as string | null) ?? null,
    rejected_session: (row.rejected_session as string | null) ?? null,
    rejection_reason: (row.rejection_reason as string | null) ?? null,
    cancelled_at: (row.cancelled_at as string | null) ?? null,
  };
}

function mapSnapshot(row: Record<string, unknown>): PaperSnapshot {
  return {
    ...(row as unknown as PaperSnapshot),
    cash: numberValue(row.cash),
    invested: numberValue(row.invested),
    value: numberValue(row.value),
    realized: numberValue(row.realized),
    unrealized: numberValue(row.unrealized),
    daily_pnl: numberValue(row.daily_pnl),
  };
}

/** Read a complete paper state through the trusted server role, always scoped to one verified user. */
export async function readPaperStateForUser(userId: string): Promise<PaperState | null> {
  const supabase = await createSupabaseService();
  const [portfolio, orders, limitOrders, snapshots] = await Promise.all([
    supabase.from("paper_portfolios").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("paper_orders").select("*").eq("user_id", userId).order("sequence"),
    supabase.from("paper_limit_orders").select("*").eq("user_id", userId).order("created_at").order("id"),
    supabase.from("paper_portfolio_snapshots").select("*").eq("user_id", userId).order("session"),
  ]);
  for (const result of [portfolio, orders, limitOrders, snapshots]) {
    if (result.error) throw new Error(`Paper state did not load: ${result.error.message}`);
  }
  if (!portfolio.data) return null;
  const row = portfolio.data as unknown as Record<string, unknown>;
  const numericPortfolio: PaperPortfolio = {
    ...(row as unknown as PaperPortfolio),
    initial_cash: numberValue(row.initial_cash),
    cash: numberValue(row.cash),
    max_position_value: numberValue(row.max_position_value),
    daily_loss_limit: numberValue(row.daily_loss_limit),
    revision: numberValue(row.revision),
  };
  return {
    portfolio: numericPortfolio,
    orders: (orders.data ?? []).map((item) => mapOrder(item as unknown as Record<string, unknown>)),
    limitOrders: (limitOrders.data ?? []).map((item) => mapLimit(item as unknown as Record<string, unknown>)),
    snapshots: (snapshots.data ?? []).map((item) => mapSnapshot(item as unknown as Record<string, unknown>)),
  };
}

export interface PaperProcessSummary {
  filled: number;
  rejected: number;
  advanced: number;
  checkedThrough: string | null;
}

/**
 * Process the next action from fresh state after every write. Besides making retries safe, this is
 * important when a backdated fill changes the validity of a newer manual order.
 */
export async function processDuePaperLimits(
  userId: string,
  dataset: MarketDataset,
  through = dataset.dates.at(-1),
): Promise<PaperProcessSummary> {
  const summary: PaperProcessSummary = { filled: 0, rejected: 0, advanced: 0, checkedThrough: through ?? null };
  if (!through) return summary;
  const supabase = await createSupabaseService();
  let stale = 0;

  for (let actions = 0; actions < 10_000; actions += 1) {
    const state = await readPaperStateForUser(userId);
    if (!state) throw new Error("Your paper portfolio is not ready yet.");
    const action = nextPaperLimitAction(state, dataset, through);
    if (!action) return summary;
    const revision = state.portfolio.revision ?? 0;
    let result: RpcResult;

    if (action.type === "advance") {
      const { data, error } = await supabase.rpc("advance_paper_limit_order", {
        p_user_id: userId,
        p_limit_order_id: action.order.id,
        p_session: action.session,
        p_expected_revision: revision,
      });
      if (error) throw new Error(`Could not advance limit order: ${error.message}`);
      result = (data ?? {}) as RpcResult;
    } else {
      const validation = validatePaperFill(state, action.candidate, dataset);
      const { data, error } = await supabase.rpc("process_paper_limit_order", {
        p_user_id: userId,
        p_limit_order_id: action.order.id,
        p_session: action.session,
        p_price: action.price,
        p_fees: action.fees,
        p_expected_revision: revision,
        p_daily_pnl: validation.dailyPnl,
        p_validation_problem: validation.problem,
      });
      if (error) throw new Error(`Could not process limit order: ${error.message}`);
      result = (data ?? {}) as RpcResult;
    }

    if (result.status === "stale") {
      stale += 1;
      if (stale > 20) throw new Error("The paper portfolio kept changing; retry the limit check.");
      continue;
    }
    stale = 0;
    if (result.status === "error") throw new Error(result.reason ?? "The limit order could not be processed.");
    if (result.status === "filled") summary.filled += 1;
    else if (result.status === "rejected") summary.rejected += 1;
    else if (result.status === "pending") summary.advanced += 1;
  }
  throw new Error("The limit-order check did not finish; retry it.");
}

/** Materialize the derived history cache. Risk validation never depends on this cache. */
export async function syncPaperHistory(userId: string, dataset: MarketDataset): Promise<void> {
  const supabase = await createSupabaseService();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const state = await readPaperStateForUser(userId);
    if (!state) return;
    const snapshots = buildPortfolioHistory(state.orders, state.portfolio, dataset);
    const { error } = await supabase.rpc("record_paper_snapshots", {
      p_user_id: userId,
      p_expected_revision: state.portfolio.revision ?? 0,
      p_snapshots: snapshots as unknown as Json,
    });
    if (!error) return;
    if (error.hint !== "paper_stale") throw new Error(`Could not save portfolio history: ${error.message}`);
  }
  throw new Error("The portfolio history kept changing; reload and try again.");
}
