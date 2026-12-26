"use client";

import { useRouter } from "next/navigation";
import { Notice } from "@/components/account/form-parts";
import { Button } from "@/components/ui/button";
import { formatDate, formatTimestamp } from "@/lib/format";
import { setStrategyAutomation } from "@/lib/strategy/automation-actions";
import { AUTOMATION_FILL_NOTE, AUTOMATION_FREE_TIER_NOTE } from "@/lib/strategy/automation-shared";
import type { SavedStrategy } from "@/lib/strategy/saved";
import { useSaving } from "../use-saving";

const statusLabel = {
  enabled: "Enabled",
  paused: "Paused",
  stopped: "Off",
} as const;

/** Owner-only controls for the optional daily paper portfolio automation. */
export function AutomationControls({ strategy, disabled = false }: { strategy: SavedStrategy; disabled?: boolean }) {
  const router = useRouter();
  const saving = useSaving();
  const automation = strategy.automation;
  const status = automation?.status ?? "stopped";
  const change = (next: "enabled" | "paused" | "stopped") =>
    saving.run(() => setStrategyAutomation(strategy.id, next), () => router.refresh());

  return (
    <section aria-label={`Daily automation for ${strategy.name}`} className="mt-4 w-full max-w-2xl rounded-panel border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-medium">Daily paper automation</h3>
        <span className="text-sm text-ink-2" aria-live="polite">{statusLabel[status]}</span>
      </div>
      <p className="mt-1 text-sm text-ink-2">
        Off by default. {AUTOMATION_FILL_NOTE}
      </p>
      {strategy.automationError && <p className="mt-2 text-sm text-ink-2">Automation activity is temporarily unavailable; your saved strategy is still here.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {status !== "enabled" && (
          <Button
            look="quiet"
            className="h-9 px-3 text-sm"
            disabled={disabled || saving.pending}
            onClick={() => change("enabled")}
          >
            {status === "paused" ? "Resume" : "Enable daily automation"}
          </Button>
        )}
        {status === "enabled" && (
          <Button look="quiet" className="h-9 px-3 text-sm" disabled={saving.pending} onClick={() => change("paused")}>
            Pause
          </Button>
        )}
        {status !== "stopped" && (
          <Button look="danger" className="h-9 px-3 text-sm" disabled={saving.pending} onClick={() => change("stopped")}>
            Stop
          </Button>
        )}
      </div>
      {disabled && <p className="mt-2 text-sm text-ink-2">Save the changed rules before enabling or resuming automation.</p>}
      {saving.problem && <div className="mt-3"><Notice tone="problem">{saving.problem}</Notice></div>}
      {automation && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-ink-2">Automation activity</summary>
          <div className="mt-2 text-ink-2">
            {automation.lastRun && <p>Last run: {formatDate(automation.lastRun.occurrence)} · {automation.lastRun.status}</p>}
            {automation.cursorSession && <p>Handled through: {formatDate(automation.cursorSession)}</p>}
            {automation.events.length > 0 && (
              <ul className="mt-2 grid gap-1">
                {automation.events.map((event) => (
                  <li key={event.id}>
                    {event.session ? formatDate(event.session) : formatTimestamp(event.createdAt)} · {event.status}
                    {event.reason ? ` — ${event.reason}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}
      <p className="mt-3 text-xs leading-5 text-ink-2">{AUTOMATION_FREE_TIER_NOTE}</p>
    </section>
  );
}
