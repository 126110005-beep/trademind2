import type { NextRequest } from "next/server";
import type { DataStatus } from "@/lib/market/types";
import { runBacktest, type BacktestResult } from "@/lib/strategy/backtest";
import { getLongHistory } from "@/lib/strategy/history";
import { strategySchema } from "@/lib/strategy/schema";

export interface BacktestReply extends BacktestResult {
  status: DataStatus;
  asOf: string;
}

/** The largest valid strategy is well under half of this. */
const MOST_BYTES = 16_000;

/** Runs a strategy over past prices. Open to everyone: it reads nothing private and saves nothing. */
export async function POST(request: NextRequest) {
  const text = await request.text();
  let body: unknown;
  try {
    if (text.length > MOST_BYTES) throw new Error("too long");
    body = JSON.parse(text);
  } catch {
    return Response.json({ problem: "The strategy could not be read." }, { status: 400 });
  }
  const parsed = strategySchema.safeParse(body);
  if (!parsed.success) return Response.json({ problem: "The strategy is not complete." }, { status: 400 });

  const { status, asOf, ...history } = await getLongHistory();
  const reply: BacktestReply = { ...runBacktest(history, parsed.data), status, asOf };
  return Response.json(reply);
}
