import "server-only";

import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import type {
  PaperLimitOrder,
  PaperOrder,
  PaperPortfolio,
  PaperSnapshot,
  PaperState,
} from "./types";

/** Reads only the signed-in visitor's rows; row level security is the second boundary. */
export async function getPaperState(): Promise<PaperState | null> {
  const viewer = await getViewer();
  if (!viewer) return null;
  const supabase = await createSupabase();
  const [portfolio, orders, limitOrders, snapshots] = await Promise.all([
    supabase.from("paper_portfolios").select("*").eq("user_id", viewer.id).maybeSingle(),
    supabase.from("paper_orders").select("*").eq("user_id", viewer.id).order("sequence"),
    supabase.from("paper_limit_orders").select("*").eq("user_id", viewer.id).order("created_at").order("id"),
    supabase.from("paper_portfolio_snapshots").select("*").eq("user_id", viewer.id).order("session"),
  ]);
  for (const result of [portfolio, orders, limitOrders, snapshots]) {
    if (result.error) throw new Error(`Paper portfolio did not load: ${result.error.message}`);
  }
  if (!portfolio.data) return null;

  const portfolioRow = portfolio.data;
  const numericPortfolio: PaperPortfolio = {
    ...portfolioRow,
    initial_cash: Number(portfolioRow.initial_cash),
    cash: Number(portfolioRow.cash),
    max_position_value: Number(portfolioRow.max_position_value),
    daily_loss_limit: Number(portfolioRow.daily_loss_limit),
    revision: Number(portfolioRow.revision),
  };
  const ledger: PaperOrder[] = (orders.data ?? []).map((row) => ({
    ...row,
    sequence: Number(row.sequence),
    quantity: Number(row.quantity),
    price: Number(row.price),
    fees: Number(row.fees),
    gross: Number(row.gross),
    side: row.side,
    order_type: row.order_type,
    limit_order_id: row.limit_order_id,
    request_id: row.request_id,
    requested_at: row.requested_at,
  }));
  const limits: PaperLimitOrder[] = (limitOrders.data ?? []).map((row) => ({
    ...row,
    quantity: Number(row.quantity),
    limit_price: Number(row.limit_price),
    side: row.side,
    status: row.status,
  }));
  const history: PaperSnapshot[] = (snapshots.data ?? []).map((row) => ({
    ...row,
    cash: Number(row.cash),
    invested: Number(row.invested),
    value: Number(row.value),
    realized: Number(row.realized),
    unrealized: Number(row.unrealized),
    daily_pnl: Number(row.daily_pnl),
  }));
  return { portfolio: numericPortfolio, orders: ledger, limitOrders: limits, snapshots: history };
}
