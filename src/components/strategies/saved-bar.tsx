"use client";

import Link from "next/link";
import { use, useState } from "react";
import { signInPath } from "@/lib/account/paths";
import { STRATEGY_NAME_MAX } from "@/lib/account/rules";
import { createStrategy, deleteStrategy, renameStrategy, replaceRules } from "@/lib/strategy/actions";
import type { getSavedStrategies, SavedStrategy } from "@/lib/strategy/saved";
import { sameStrategy, strategySchema, type Strategy } from "@/lib/strategy/schema";
import { Notice } from "../account/form-parts";
import { NameForm } from "../account/name-form";
import { AutomationControls } from "./automation-controls";
import { Button, buttonClass } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useSaving } from "../use-saving";

export type SavedPromise = ReturnType<typeof getSavedStrategies>;

export const pill =
  "h-9 max-w-64 truncate rounded-control border border-line px-3 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-ink aria-pressed:border-line-strong aria-pressed:bg-surface-2 aria-pressed:text-ink";

/** The visitor's own strategies, as buttons that open them. Nothing at all when there are none. */
export function SavedRow({ saved, openId, onOpen }: { saved: SavedPromise; openId?: string; onOpen: (saved: SavedStrategy) => void }) {
  const list = use(saved);
  if (list === "failed") return <p className="mt-3 text-sm text-ink-2">Your saved strategies did not load. Reload the page to try again.</p>;
  if (!list?.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Your strategies">
      <span className="mr-1 w-20 text-sm text-ink-2">Yours</span>
      {list.map((one) => (
        <button key={one.id} type="button" aria-pressed={one.id === openId} onClick={() => onOpen(one)} className={pill}>
          {one.name}
        </button>
      ))}
    </div>
  );
}

interface Props {
  saved: SavedPromise;
  /** The saved strategy that is open, if it is one. */
  openId?: string;
  strategy: Strategy;
  /** What a new one is called unless the visitor types something else. */
  suggestion: string;
  /** After saving, renaming or deleting. Null means that nothing saved is open any more. */
  onKept: (kept: { id: string; name: string } | null) => void;
}

type Open = "save" | "rename" | "delete" | null;

export function SaveButtons({ saved, openId, strategy, suggestion, onKept }: Props) {
  const list = use(saved);
  const { problem, clearProblem, pending, run } = useSaving();
  const [open, setOpen] = useState<Open>(null);
  const close = () => {
    setOpen(null);
    clearProblem();
  };

  if (list === "failed") return null;
  if (list === null) {
    return (
      <Link href={signInPath("/strategies")} className={buttonClass("quiet", "text-sm")}>
        Sign in to save
      </Link>
    );
  }

  const current = list.find(({ id }) => id === openId);
  const complete = strategySchema.safeParse(strategy).success;
  const changed = current && !sameStrategy(current.strategy, strategy);
  const kept = ({ id, name }: { id?: string; name?: string }) => {
    setOpen(null);
    if (id && name) onKept({ id, name });
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {current && changed && (
          <Button
            aria-disabled={pending || !complete}
            onClick={() => complete && !pending && run(() => replaceRules(current.id, strategy), kept)}
            className="text-sm aria-disabled:opacity-60"
          >
            Save changes
          </Button>
        )}
        {(!current || changed) && (
          <Button
            look="quiet"
            aria-disabled={!complete}
            onClick={() => complete && setOpen("save")}
            className="text-sm aria-disabled:opacity-60"
          >
            {current ? "Save as new" : "Save"}
          </Button>
        )}
        {current && (
          <>
            <Button look="quiet" onClick={() => setOpen("rename")} className="text-sm">
              Rename
            </Button>
            <Button look="quiet" onClick={() => setOpen("delete")} className="text-sm">
              Delete
            </Button>
          </>
        )}
      </div>
      {current && <AutomationControls strategy={current} disabled={Boolean(changed)} />}
      {problem && !open && (
        <div className="mt-3">
          <Notice tone="problem">{problem}</Notice>
        </div>
      )}

      <Dialog open={open === "save"} onClose={close} title="Save this strategy">
        <NameForm
          label="Name"
          max={STRATEGY_NAME_MAX}
          name={suggestion}
          action="Save"
          pending={pending}
          problem={problem}
          onSubmit={(name) => run(() => createStrategy(name, strategy), kept)}
        />
      </Dialog>
      {current && (
        <>
          <Dialog open={open === "rename"} onClose={close} title="Rename this strategy">
            <NameForm
              label="Name"
              max={STRATEGY_NAME_MAX}
              name={current.name}
              action="Save"
              pending={pending}
              problem={problem}
              onSubmit={(name) => run(() => renameStrategy(current.id, name), kept)}
            />
          </Dialog>
          <Dialog open={open === "delete"} onClose={close} title={`Delete “${current.name}”?`}>
            <p className="text-ink-2">The saved strategy is removed for good. Its rules stay in the form until you open another one.</p>
            {problem && (
              <div className="mt-4">
                <Notice tone="problem">{problem}</Notice>
              </div>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                look="danger"
                aria-disabled={pending}
                onClick={() =>
                  !pending &&
                  run(
                    () => deleteStrategy(current.id),
                    () => {
                      setOpen(null);
                      onKept(null);
                    },
                  )
                }
              >
                Delete strategy
              </Button>
              <Button look="quiet" onClick={close}>
                Keep it
              </Button>
            </div>
          </Dialog>
        </>
      )}
    </>
  );
}
