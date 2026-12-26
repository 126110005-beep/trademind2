"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireViewer } from "../account/viewer";
import { getMarketDataset } from "../market/service";
import { findStock } from "../market/universe";
import { createSupabase, createSupabaseService } from "../supabase/server";
import { chargesFor, totalCosts } from "../strategy/costs";
import type { OrderSide } from "./types";

export interface PaperActionResult {
  problem?: string;
  orderId?: string;
}

const inputSchema = z.object({
  symbol: z.string(),
  side: z.enum(["buy", "sell"]),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
});
const money = (value: number) => Math.round(value * 100) / 100;

/**
 * Creates a simulated fill at the latest delayed close. The browser supplies only a stock, side and
 * quantity: price, charges and session are calculated here, and the database checks the ledger again.
 */
export async function placePaperOrder(input: { symbol: string; side: OrderSide; quantity: number | string }): Promise<PaperActionResult> {
  const viewer = await requireViewer("/paper");
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !findStock(parsed.data.symbol)) return { problem: "Choose a tracked stock and a whole number of shares." };
  const { symbol, side, quantity } = parsed.data;

  const dataset = await getMarketDataset();
  const series = dataset.stocks.find((stock) => stock.symbol === symbol);
  const session = dataset.dates.at(-1);
  const quoted = series?.close.at(-1);
  const volume = series?.volume.at(-1);
  if (!series || !session || quoted === undefined || quoted <= 0 || volume === undefined || volume <= 0) {
    return { problem: "That stock has no closing price for the latest session." };
  }
  const price = money(quoted);
  const gross = money(price * quantity);
  const fees = money(totalCosts(chargesFor(side, gross, { percent: 0, most: null })));
  const supabase = await createSupabaseService();
  const { data, error } = await supabase.rpc("place_paper_order", {
    p_user_id: viewer.id,
    p_symbol: symbol,
    p_side: side,
    p_quantity: quantity,
    p_price: price,
    p_fees: fees,
    p_session: session,
  });
  if (error) return explain(error);
  refresh();
  return { orderId: data };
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
  ]);
  if (error.hint === "paper_cash" || error.hint === "paper_holdings" || error.hint === "paper_order_limit" || safeProblems.has(error.message)) {
    return { problem: error.message };
  }
  if (error.hint === "paper_order") return { problem: "Check the stock, side and number of shares, then try again." };
  if (error.code === "42501" || error.code === "P0002") return { problem: "Your paper portfolio is not available. Reload and try again." };
  console.error(`[paper] ${error.code}: ${error.message}`);
  return { problem: "The simulated order was not placed. Try again in a minute." };
}
