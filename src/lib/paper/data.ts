import "server-only";

import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import type { PaperOrder, PaperPortfolio, PaperState } from "./types";

/** Reads only the signed-in visitor's rows; row level security is the second boundary. */
export async function getPaperState(): Promise<PaperState | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const supabase = await createSupabase();
  const [portfolio, orders] = await Promise.all([
    supabase
      .from("paper_portfolios")
      .select("user_id, initial_cash, cash, created_at, updated_at")
      .eq("user_id", viewer.id)
      .maybeSingle(),
    supabase
      .from("paper_orders")
      .select("id, sequence, user_id, symbol, side, quantity, price, fees, gross, session, created_at")
      .eq("user_id", viewer.id)
      .order("sequence"),
  ]);
  if (portfolio.error) throw new Error(`Paper portfolio did not load: ${portfolio.error.message}`);
  if (orders.error) throw new Error(`Paper orders did not load: ${orders.error.message}`);
  if (!portfolio.data) return null;

  const numericPortfolio: PaperPortfolio = {
    ...portfolio.data,
    initial_cash: Number(portfolio.data.initial_cash),
    cash: Number(portfolio.data.cash),
  };
  const ledger: PaperOrder[] = orders.data.map((order) => ({
    ...order,
    sequence: Number(order.sequence),
    side: order.side as PaperOrder["side"],
    quantity: Number(order.quantity),
    price: Number(order.price),
    fees: Number(order.fees),
    gross: Number(order.gross),
  }));
  return { portfolio: numericPortfolio, orders: ledger };
}
