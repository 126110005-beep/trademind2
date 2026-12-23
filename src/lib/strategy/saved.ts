import "server-only";
import { unstable_rethrow } from "next/navigation";
import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import { strategySchema, type Strategy } from "./schema";

export interface SavedStrategy {
  id: string;
  name: string;
  strategy: Strategy;
}

/** The visitor's own strategies, oldest first. Null when signed out, "failed" when the database does not answer. */
export async function getSavedStrategies(): Promise<SavedStrategy[] | null | "failed"> {
  try {
    if (!(await getViewer())) return null;
    const supabase = await createSupabase();
    // Row level security limits this to the visitor's own rows.
    const { data, error } = await supabase.from("strategies").select("id, name, rules").order("created_at");
    if (error) throw new Error(`Strategies did not load: ${error.message}`);
    return data.flatMap(({ id, name, rules }) => {
      const { data: strategy, error: mistake } = strategySchema.safeParse(rules);
      if (strategy) return [{ id, name, strategy }];
      console.error(`[strategies] ${id} no longer matches the schema: ${mistake.message}`);
      return [];
    });
  } catch (error) {
    // While a page is prerendered, Next.js stops at the first cookie by throwing.
    unstable_rethrow(error);
    console.error("[strategies]", error);
    return "failed";
  }
}
