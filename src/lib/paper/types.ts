export const PAPER_STARTING_CASH = 100_000;
export const PAPER_ORDER_LIMIT = 5_000;

export type OrderSide = "buy" | "sell";

/** A row from the simulated order ledger. Numeric values are numbers at the application boundary. */
export interface PaperOrder {
  id: string;
  /** Monotonic fill order, assigned by the database. */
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
}

export interface PaperPortfolio {
  user_id: string;
  initial_cash: number;
  cash: number;
  created_at: string;
  updated_at: string;
}

export interface PaperState {
  portfolio: PaperPortfolio;
  orders: PaperOrder[];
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
