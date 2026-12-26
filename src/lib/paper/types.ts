export const PAPER_STARTING_CASH = 100_000;
export const PAPER_ORDER_LIMIT = 5_000;
export const PAPER_LIMIT_ORDER_LIMIT = 500;
export const PAPER_MAX_POSITION_VALUE = 25_000;
export const PAPER_DAILY_LOSS_LIMIT = 5_000;

export type OrderSide = "buy" | "sell";
export type PaperOrderType = "market" | "limit";
export type PaperLimitStatus = "pending" | "filled" | "rejected" | "cancelled";

/** A row from the simulated fill ledger. Numeric values are numbers at the application boundary. */
export interface PaperOrder {
  id: string;
  /** Monotonic insertion order, assigned by the database. */
  sequence: number;
  user_id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  fees: number;
  gross: number;
  session: string;
  created_at: string;
  /** Stable request identity used for idempotency and chronological ordering. */
  request_id?: string;
  /** When the request was made, rather than when a backdated fill was inserted. */
  requested_at?: string;
  order_type?: PaperOrderType;
  limit_order_id?: string | null;
  /** Present only for fills made by saved-strategy automation. */
  automation_strategy_id?: string | null;
  automation_run_id?: string | null;
  automation_signal_session?: string | null;
}

export interface PaperPortfolio {
  user_id: string;
  initial_cash: number;
  cash: number;
  created_at: string;
  updated_at: string;
  max_position_value?: number;
  daily_loss_limit?: number;
  revision?: number;
}

export interface PaperLimitOrder {
  id: string;
  user_id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  limit_price: number;
  created_at: string;
  created_session: string;
  /** Last delayed session evaluated for this request. */
  processed_through: string;
  status: PaperLimitStatus;
  fill_order_id: string | null;
  fill_session: string | null;
  rejected_session: string | null;
  rejection_reason: string | null;
  cancelled_at: string | null;
}

export interface PaperSnapshot {
  user_id: string;
  session: string;
  cash: number;
  invested: number;
  value: number;
  realized: number;
  unrealized: number;
  daily_pnl: number;
}

export interface PaperState {
  portfolio: PaperPortfolio;
  orders: PaperOrder[];
  limitOrders?: PaperLimitOrder[];
  snapshots?: PaperSnapshot[];
}

export interface PaperPosition {
  symbol: string;
  quantity: number;
  /** Buying price including its share of buying charges. */
  averageCost: number;
  costBasis: number;
  price: number | null;
  marketValue: number | null;
  unrealized: number | null;
  realized: number;
}

export interface ClosedPaperPosition {
  symbol: string;
  /** Shares bought during this position episode. */
  quantity: number;
  averageCost: number;
  totalCost: number;
  proceeds: number;
  realized: number;
  openedSession: string;
  closedSession: string;
  orderIds: string[];
}

export interface PaperValuation {
  session: string;
  cash: number;
  invested: number;
  value: number;
  realized: number;
  unrealized: number;
  dailyPnl: number | null;
}

export interface PaperFillCandidate extends PaperOrder {
  request_id: string;
  requested_at: string;
  order_type: PaperOrderType;
}

export interface PaperFillValidation {
  problem: string | null;
  /** Daily P&L at the candidate event, reconstructed without using a snapshot. */
  dailyPnl: number | null;
  /** Previous-session portfolio value used for that calculation. */
  dailyBaseline: number | null;
}
