import "server-only";
import { unstable_rethrow } from "next/navigation";
import { getViewer } from "../account/viewer";
import { createSupabase } from "../supabase/server";
import { strategySchema, type Strategy } from "./schema";

export type AutomationStatus = "enabled" | "paused" | "stopped";

export interface AutomationEventView {
  id: number;
  kind: string;
  status: string;
  session: string | null;
  signalSession: string | null;
  reason: string | null;
  createdAt: string;
}

export interface SavedAutomation {
  status: AutomationStatus;
  startsAt: string;
  cursorSession: string | null;
  updatedAt: string;
  lastRun: { status: string; occurrence: string; finishedAt: string | null } | null;
  events: AutomationEventView[];
}

export interface SavedStrategy {
  id: string;
  name: string;
  strategy: Strategy;
  automation?: SavedAutomation | null;
  automationError?: boolean;
}

/** The visitor's own strategies, oldest first. Null when signed out, "failed" when the database does not answer. */
export async function getSavedStrategies(withAutomation = false): Promise<SavedStrategy[] | null | "failed"> {
  try {
    if (!(await getViewer())) return null;
    const supabase = await createSupabase();
    // Row level security limits this to the visitor's own rows.
    const { data, error } = await supabase.from("strategies").select("id, name, rules").order("created_at");
    if (error) throw new Error(`Strategies did not load: ${error.message}`);
    const saved: SavedStrategy[] = data.flatMap(({ id, name, rules }) => {
      const { data: strategy, error: mistake } = strategySchema.safeParse(rules);
      if (strategy) return [{ id, name, strategy }];
      console.error(`[strategies] ${id} no longer matches the schema: ${mistake.message}`);
      return [];
    });
    if (!withAutomation || !saved.length) return saved;

    try {
      const ids = saved.map(({ id }) => id);
      const [stateResult, runResult, eventResult] = await Promise.all([
        supabase.from("strategy_automation_state").select("strategy_id,status,starts_at,cursor_session,updated_at").in("strategy_id", ids),
        supabase.from("strategy_automation_runs").select("strategy_id,status,occurrence,finished_at,created_at").in("strategy_id", ids).order("created_at", { ascending: false }).limit(100),
        supabase.from("strategy_automation_events").select("id,strategy_id,kind,status,session,signal_session,reason,created_at").in("strategy_id", ids).order("id", { ascending: false }).limit(100),
      ]);
      if (stateResult.error || runResult.error || eventResult.error) throw new Error("Automation activity did not load.");
      return saved.map((item) => {
        const state = stateResult.data.find((row) => row.strategy_id === item.id);
        const runs = runResult.data.filter((row) => row.strategy_id === item.id);
        const events = eventResult.data.filter((row) => row.strategy_id === item.id).slice(0, 8);
        if (!state && !runs.length && !events.length) return item;
        return {
          ...item,
          automation: {
            status: state?.status ?? "stopped",
            startsAt: state?.starts_at ?? runs[0]?.created_at ?? "",
            cursorSession: state?.cursor_session ?? null,
            updatedAt: state?.updated_at ?? runs[0]?.created_at ?? "",
            lastRun: runs[0] ? { status: runs[0].status, occurrence: runs[0].occurrence, finishedAt: runs[0].finished_at } : null,
            events: events.map((event) => ({
              id: Number(event.id),
              kind: event.kind,
              status: event.status,
              session: event.session,
              signalSession: event.signal_session,
              reason: event.reason,
              createdAt: event.created_at,
            })),
          },
        };
      });
    } catch (error) {
      // Automation is an optional enhancement; a missing table must not make saved strategies unreadable.
      console.error("[strategies] automation activity unavailable:", error);
      return saved.map((item) => ({ ...item, automationError: true }));
    }
  } catch (error) {
    // While a page is prerendered, Next.js stops at the first cookie by throwing.
    unstable_rethrow(error);
    console.error("[strategies]", error);
    return "failed";
  }
}
