import { getQuotes } from "@/lib/market/service";
import type { IndexQuote } from "@/lib/market/types";

/** The newest NIFTY 50 value alone, for the line under the heading of the home page. */
export async function GET() {
  const board = await getQuotes();
  const quote: IndexQuote | null = board?.indices.find(({ id }) => id === "NIFTY 50") ?? null;
  return Response.json(quote);
}
