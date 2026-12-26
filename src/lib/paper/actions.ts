"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireViewer } from "../account/viewer";
import { getMarketDataset } from "../market/service";
import type { MarketDataset } from "../market/types";
import { findStock } from "../market/universe";
import { createSupabase, createSupabaseService } from "../supabase/server";
import { paperBarAt, paperFees, validatePaperFill } from "./engine";
import { processDuePaperLimits, readPaperStateForUser, syncPaperHistory } from "./execution";
import type { OrderSide, PaperFillCandidate } from "./types";

export interface PaperActionResult {
  problem?: string;
  orderId?: string;
}

export interface PaperCheckResult {
  problem?: string;
  filled: number;
  rejected: number;
  advanced: number;
  checkedThrough: string | null;
}

const inputSchema = z.object({
  symbol: z.string(),
  side: z.enum(["buy", "sell"]),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
  orderType: z.enum(["market", "limit"]).optional(),
  limitPrice: z.coerce.number().positive().max(1_000_000).optional(),
  requestId: z.string().uuid().optional(),
});
const money = (value: number) => Math.round(value * 100) / 100;

type PaperOrderInput = z.infer<typeof inputSchema>;

/** Create a pending limit request. It is evaluated only on later delayed sessions. */
async function createLimitOrder(viewerId: string, input: PaperOrderInput, dataset: MarketDataset) {
  const session = dataset.dates.at(-1);
  if (!session || !dataset.stocks.some((stock) => stock.symbol === input.symbol)) {
    return { problem: "That stock has no closing price for the latest session." } satisfies PaperActionResult;
  }
  if (input.limitPrice === undefined || !Number.isFinite(input.limitPrice)) {
    return { problem: "Enter a valid limit price." } satisfies PaperActionResult;
  }

  // Older requests must be evaluated through this session before a new request is added.
  await processDuePaperLimits(viewerId, dataset, session);
  const supabase = await createSupabaseService();
  const requestId = input.requestId ?? crypto.randomUUID();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const state = await readPaperStateForUser(viewerId);
    if (!state) return { problem: "Your paper portfolio is not ready yet." } satisfies PaperActionResult;
    const { data, error } = await supabase.rpc("create_paper_limit_order", {
      p_user_id: viewerId,
      p_symbol: input.symbol,
      p_side: input.side,
      p_quantity: input.quantity,
      p_limit_price: input.limitPrice,
      p_created_session: session,
      p_expected_revision: state.portfolio.revision ?? 0,
      p_request_id: requestId,
    });
    if (error) return explain(error);
    const result = data as { status?: string; reason?: string; order?: { id?: string } } | null;
    if (result?.status === "stale") continue;
    if (result?.status === "rejected") return { problem: result.reason ?? "The limit order was not created." };
    if (!result?.order?.id) return { problem: "The limit order was not created. Try again." };
    refresh();
    return { orderId: result.order.id } satisfies PaperActionResult;
  }
  return { problem: "The paper portfolio kept changing. Try again." };
}

/** Record a market fill after flushing older due limits through the same session. */
async function placeMarketOrder(viewerId: string, input: PaperOrderInput, dataset: MarketDataset) {
  const session = dataset.dates.at(-1);
  const bar = session ? paperBarAt(dataset, input.symbol, session) : null;
  if (!session || !bar || bar.volume <= 0) {
    return { problem: "That stock has no closing price for the latest session." } satisfies PaperActionResult;
  }

  // This is what makes a daily check and a later catch-up check agree when a manual order arrives.
  await processDuePaperLimits(viewerId, dataset, session);
  const supabase = await createSupabaseService();
  const requestId = input.requestId ?? crypto.randomUUID();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const state = await readPaperStateForUser(viewerId);
    if (!state) return { problem: "Your paper portfolio is not ready yet." } satisfies PaperActionResult;
    const existing = state.orders.find((order) => order.request_id === requestId);
    if (existing) return { orderId: existing.id } satisfies PaperActionResult;
    const requestedAt = new Date().toISOString();
    const candidate: PaperFillCandidate = {
      id: requestId,
      sequence: 0,
      user_id: viewerId,
      symbol: input.symbol,
      side: input.side,
      quantity: input.quantity,
      price: bar.price,
      fees: paperFees(input.side, input.quantity, bar.price),
      gross: money(input.quantity * bar.price),
      session,
      created_at: requestedAt,
      request_id: requestId,
      requested_at: requestedAt,
      order_type: "market",
      limit_order_id: null,
    };
    const validation = validatePaperFill(state, candidate, dataset);
    if (validation.problem) return { problem: validation.problem } satisfies PaperActionResult;
    const { data, error } = await supabase.rpc("place_paper_order", {
      p_user_id: viewerId,
      p_symbol: input.symbol,
      p_side: input.side,
      p_quantity: input.quantity,
      p_price: bar.price,
      p_fees: candidate.fees,
      p_session: session,
      p_request_id: requestId,
      p_requested_at: requestedAt,
      p_expected_revision: state.portfolio.revision ?? 0,
      p_daily_pnl: validation.dailyPnl,
    });
    if (error?.hint === "paper_stale") continue;
    if (error) return explain(error);
    await syncPaperHistory(viewerId, dataset);
    refresh();
    return { orderId: data } satisfies PaperActionResult;
  }
  return { problem: "The paper portfolio kept changing. Try again." };
}

/** Place either a market fill or a pending limit request. No broker or real-money order is involved. */
export async function placePaperOrder(input: {
  symbol: string;
  side: OrderSide;
  quantity: number | string;
  orderType?: "market" | "limit";
  limitPrice?: number | string;
  requestId?: string;
}): Promise<PaperActionResult> {
  const viewer = await requireViewer("/paper");
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !findStock(parsed.data.symbol)) {
    return { problem: "Choose a tracked stock, a whole number of shares, and a valid order." };
  }
  const dataset = await getMarketDataset();
  return parsed.data.orderType === "limit"
    ? createLimitOrder(viewer.id, parsed.data, dataset)
    : placeMarketOrder(viewer.id, parsed.data, dataset);
}

/** On-demand catch-up: visit every remaining session in order and fill at the first eligible close. */
export async function checkPaperLimitOrders(): Promise<PaperCheckResult> {
  const viewer = await requireViewer("/paper");
  const dataset = await getMarketDataset();
  const result = await processDuePaperLimits(viewer.id, dataset);
  await syncPaperHistory(viewer.id, dataset);
  refresh();
  return result;
}

export async function cancelPaperLimitOrder(input: { limitOrderId: string; expectedRevision?: number }): Promise<PaperActionResult> {
  await requireViewer("/paper");
  const supabase = await createSupabase();
  const { error } = await supabase.rpc("cancel_paper_limit_order", {
    p_limit_order_id: input.limitOrderId,
    p_expected_revision: input.expectedRevision ?? null,
  });
  if (error) return explain(error);
  refresh();
  return {};
}

export async function updatePaperRiskSettings(input: {
  maxPositionValue: number | string;
  dailyLossLimit: number | string;
  expectedRevision?: number;
}): Promise<PaperActionResult> {
  await requireViewer("/paper");
  const maxPositionValue = Number(input.maxPositionValue);
  const dailyLossLimit = Number(input.dailyLossLimit);
  if (
    !Number.isFinite(maxPositionValue) ||
    !Number.isFinite(dailyLossLimit) ||
    maxPositionValue <= 0 ||
    dailyLossLimit <= 0 ||
    maxPositionValue > 1_000_000_000 ||
    dailyLossLimit > 1_000_000_000
  ) {
    return { problem: "Enter positive risk limits." };
  }
  const supabase = await createSupabase();
  const { error } = await supabase.rpc("update_paper_risk_settings", {
    p_max_position_value: maxPositionValue,
    p_daily_loss_limit: dailyLossLimit,
    p_expected_revision: input.expectedRevision ?? null,
  });
  if (error) return explain(error);
  refresh();
  return {};
}

export async function resetPaperPortfolio(): Promise<PaperActionResult> {
  await requireViewer("/paper");
  const supabase = await createSupabase();
  const { error } = await supabase.rpc("reset_paper_portfolio");
  if (error) return explain(error);
  refresh();
  return {};
}

function explain(error: { code: string; message: string; hint: string | null }): PaperActionResult {
  const safeProblems = new Set([
    "Not enough simulated cash for this buy.",
    "You do not hold that many simulated shares to sell.",
    "An account can have up to 5,000 simulated orders.",
    "An account can have up to 500 limit orders.",
    "Daily loss limit reached; new buys are blocked.",
    "Only a pending limit order can be cancelled.",
    "Enter positive risk limits.",
  ]);
  if (
    error.hint === "paper_cash" ||
    error.hint === "paper_holdings" ||
    error.hint === "paper_order_limit" ||
    error.hint === "paper_position_limit" ||
    error.hint === "paper_daily_loss" ||
    error.hint === "paper_limit_state" ||
    error.hint === "paper_risk" ||
    safeProblems.has(error.message) ||
    error.message.startsWith("Maximum position size exceeded for ")
  ) {
    return { problem: error.message };
  }
  if (error.hint === "paper_stale") return { problem: "The paper portfolio changed. Try again." };
  if (error.hint === "paper_order") return { problem: "Check the stock, side, quantity and limit price, then try again." };
  if (error.code === "42501" || error.code === "P0002") {
    return { problem: "Your paper portfolio is not available. Reload and try again." };
  }
  console.error(`[paper] ${error.code}: ${error.message}`);
  return { problem: "The simulated order was not placed. Try again in a minute." };
}
