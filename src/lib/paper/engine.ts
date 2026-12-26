import type { PaperOrder, PaperPosition, PaperState } from "./types";

const money = (value: number) => Math.round(value * 100) / 100;

/** Cash changes are kept here as well as in the database so the ledger can be checked independently. */
export function cashEffect(order: Pick<PaperOrder, "side" | "gross" | "fees">): number {
  return order.side === "buy" ? -(order.gross + order.fees) : order.gross - order.fees;
}

export function cashFromOrders(state: Pick<PaperState, "portfolio" | "orders">): number {
  return money(state.portfolio.initial_cash + state.orders.reduce((sum, order) => sum + cashEffect(order), 0));
}

/**
 * Rebuilds long-only positions from the ledger. Buys add to weighted average cost; sells realise
 * the difference between net proceeds and the cost of the shares sold. No short positions exist.
 */
export function buildPositions(orders: PaperOrder[], prices: Record<string, number>): PaperPosition[] {
  const positions = new Map<
    string,
    { symbol: string; quantity: number; costBasis: number; realized: number; lastPrice: number }
  >();
  const chronological = [...orders].sort((a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id));

  for (const order of chronological) {
    const current = positions.get(order.symbol) ?? {
      symbol: order.symbol,
      quantity: 0,
      costBasis: 0,
      realized: 0,
      lastPrice: order.price,
    };
    current.lastPrice = order.price;
    if (order.side === "buy") {
      current.quantity += order.quantity;
      current.costBasis += order.gross + order.fees;
    } else {
      // The database prevents overselling. Keeping this guard makes the pure calculation safe for
      // imported or older ledgers too, rather than creating a negative position.
      const sold = Math.min(order.quantity, current.quantity);
      const average = current.quantity > 0 ? current.costBasis / current.quantity : 0;
      const proceeds = order.quantity > 0 ? ((order.gross - order.fees) * sold) / order.quantity : 0;
      current.realized += proceeds - average * sold;
      current.costBasis = Math.max(0, current.costBasis - average * sold);
      current.quantity -= sold;
    }
    positions.set(order.symbol, current);
  }

  return [...positions.values()]
    .filter(({ quantity }) => quantity > 0)
    .map((position) => {
      const averageCost = position.costBasis / position.quantity;
      const price = prices[position.symbol] ?? position.lastPrice ?? averageCost;
      const marketValue = money(position.quantity * price);
      return {
        symbol: position.symbol,
        quantity: position.quantity,
        averageCost: money(averageCost),
        costBasis: money(position.costBasis),
        price,
        marketValue,
        unrealized: money(marketValue - position.costBasis),
        realized: money(position.realized),
      };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function paperTotals(state: PaperState, positions: PaperPosition[]): {
  cash: number;
  invested: number;
  value: number;
  pnl: number;
  pnlPercent: number;
} {
  const invested = money(positions.reduce((sum, position) => sum + (position.marketValue ?? position.costBasis), 0));
  const value = money(state.portfolio.cash + invested);
  const pnl = money(value - state.portfolio.initial_cash);
  return {
    cash: state.portfolio.cash,
    invested,
    value,
    pnl,
    pnlPercent: state.portfolio.initial_cash > 0 ? (pnl / state.portfolio.initial_cash) * 100 : 0,
  };
}
