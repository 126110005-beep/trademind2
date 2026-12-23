import { z } from "zod";
import { strategySchema } from "@/lib/strategy/schema";

const KEY = "trademind-strategy";

const draftSchema = z.object({
  strategy: strategySchema,
  /** Example or saved strategy it started from. */
  source: z.object({ kind: z.enum(["example", "saved"]), id: z.string(), name: z.string() }).nullable(),
});
export type Draft = z.infer<typeof draftSchema>;

/** The strategy this browser worked on last, so that signing in or leaving the page loses nothing. */
export function readDraft(): Draft | null {
  try {
    return draftSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? ""));
  } catch {
    return null;
  }
}

/** Unfinished numbers are not kept: the last complete version is. */
export function writeDraft(draft: Draft) {
  if (!draftSchema.safeParse(draft).success) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Private windows and full storage: the page works without it.
  }
}
