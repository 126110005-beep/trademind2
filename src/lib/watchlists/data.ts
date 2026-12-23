import "server-only";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";

export interface Watchlist {
  id: string;
  name: string;
  /** In the order they were added. */
  symbols: string[];
}

/** The visitor's own lists, oldest first. Null when signed out. */
export const getWatchlists = cache(async (): Promise<Watchlist[] | null> => {
  if (!(await getViewer())) return null;
  const supabase = await createSupabase();
  // Row level security limits both tables to the visitor's own rows.
  const { data, error } = await supabase
    .from("watchlists")
    .select("id, name, watchlist_stocks(symbol, added_at)")
    .order("created_at")
    .order("added_at", { referencedTable: "watchlist_stocks" });
  if (error) throw new Error(`Watchlists did not load: ${error.message}`);
  return data.map(({ id, name, watchlist_stocks }) => ({ id, name, symbols: watchlist_stocks.map(({ symbol }) => symbol) }));
});

/** For pages that are still useful without the lists: "failed" when the database does not answer. */
export async function tryWatchlists(): Promise<Watchlist[] | null | "failed"> {
  try {
    return await getWatchlists();
  } catch (error) {
    // While a page is prerendered, Next.js stops at the first cookie by throwing.
    unstable_rethrow(error);
    console.error("[watchlists]", error);
    return "failed";
  }
}
