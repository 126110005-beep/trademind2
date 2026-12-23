"use client";

import { Bookmark, BookmarkCheck, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LIST_NAME_MAX } from "@/lib/account/rules";
import { createList, setListed } from "@/lib/watchlists/actions";
import type { Watchlist } from "@/lib/watchlists/data";
import { Notice } from "../account/form-parts";
import { NameForm } from "../account/name-form";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { useListActions } from "./use-list-actions";

/** On a stock's page: tick the lists it belongs on. */
export function WatchButton({ symbol, saved }: { symbol: string; saved: Watchlist[] }) {
  const { lists, problem, clearProblem, pending, run, toggle } = useListActions(saved);
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const watched = lists.some((list) => list.symbols.includes(symbol));
  const Icon = watched ? BookmarkCheck : Bookmark;
  const close = () => {
    setOpen(false);
    setNaming(false);
    clearProblem();
  };

  return (
    <>
      <Button look="quiet" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Icon aria-hidden /> {watched ? "Watching" : "Watch"}
      </Button>
      <Dialog open={open} onClose={close} title={`Watch ${symbol}`}>
        {problem && !naming && (
          <div className="mb-3">
            <Notice tone="problem">{problem}</Notice>
          </div>
        )}
        <ul className="max-h-[40dvh] overflow-y-auto border-y border-line">
          {lists.map((list) => (
            <li key={list.id} className="border-b border-line last:border-0">
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-1">
                <input
                  type="checkbox"
                  checked={list.symbols.includes(symbol)}
                  onChange={(event) => toggle({ id: list.id, symbol, listed: event.target.checked })}
                  className="size-[18px] shrink-0 accent-(--accent)"
                />
                <span className="min-w-0 break-words">{list.name}</span>
                <span className="num ml-auto text-sm text-ink-3">{list.symbols.length}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-4">
          {naming ? (
            <NameForm
              label="List name"
              max={LIST_NAME_MAX}
              action="Create and add"
              pending={pending}
              problem={problem}
              onSubmit={(name) =>
                run(
                  async () => {
                    const created = await createList(name);
                    return created.id ? setListed(created.id, symbol, true) : created;
                  },
                  () => setNaming(false),
                )
              }
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button look="quiet" onClick={() => setNaming(true)}>
                <Plus aria-hidden /> New list
              </Button>
              <Link href="/watchlists" className="inline-flex h-11 items-center px-1 font-medium text-accent">
                Open watchlists
              </Link>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
