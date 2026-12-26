import type { NextRequest } from "next/server";
import type { DataStatus } from "@/lib/market/types";
import { scan, type ScanMatch } from "@/lib/strategy/backtest";
import { getLongHistory } from "@/lib/strategy/history";
import { strategySchema } from "@/lib/strategy/schema";

export interface ScanReply {
  matches: ScanMatch[];
  status: DataStatus;
  asOf: string;
}

/** Public, read-only scanning. It saves nothing and never creates an order. */
export async function POST(request: NextRequest) {
  const text = await request.text();
  let body: unknown;
  try {
    if (text.length > 16_000) throw new Error("too long");
    body = JSON.parse(text);
  } catch {
    return Response.json({ problem: "The strategy could not be read." }, { status: 400 });
  }
  const parsed = strategySchema.safeParse(body);
  if (!parsed.success) return Response.json({ problem: "The strategy is not complete." }, { status: 400 });
  const { status, asOf, ...history } = await getLongHistory();
  return Response.json({ matches: scan(history, parsed.data), status, asOf } satisfies ScanReply);
}
