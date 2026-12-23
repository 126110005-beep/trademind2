"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { LIST_NAME_MAX } from "@/lib/account/rules";
import { stampOf, summarise, type DataStamp as Stamp, type StockSummary } from "@/lib/market/summary";
import { useMarketData } from "@/lib/market/use-market-data";
import { createList, deleteList, renameList } from "@/lib/watchlists/actions";
import type { Watchlist } from "@/lib/watchlists/data";
import { Notice } from "../account/form-parts";
import { NameForm } from "../account/name-form";
import { Button } from "../ui/button";
import { DataStamp } from "../ui/data-stamp";
import { Dialog } from "../ui/dialog";
import { IconButton } from "../ui/icon-button";
import { StockPicker } from "./stock-picker";
import { useListActions } from "./use-list-actions";
import { WatchlistTable } from "./watchlist-table";

type Open = "add" | "create" | "rename" | "delete" | null;

export function WatchlistBoard({ saved, initial, stamp }: { saved: Watchlist[]; initial: StockSummary[]; stamp: Stamp }) {
  const router = useRouter();
  const wanted = useSearchParams().get("list");
  const { dataset } = useMarketData();
  const stocks = useMemo(() => (dataset ? summarise(dataset) : initial), [dataset, initial]);
  const current = dataset ? stampOf(dataset) : stamp;
  const { lists, problem, clearProblem, pending, run, toggle } = useListActions(saved);
  const [open, setOpen] = useState<Open>(null);

  const list = lists.find(({ id }) => id === wanted) ?? lists.at(0);
  const close = () => {
    setOpen(null);
    clearProblem();
  };
  const show = (id: string) => router.replace(`/watchlists?list=${id}`, { scroll: false });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h1 className="text-3xl">Watchlists</h1>
        <DataStamp status={current.status} asOf={current.asOf} />
      </div>

      <div className="mt-6 flex items-center gap-2 border-b border-line pb-3">
        <nav aria-label="Your lists" className="no-scrollbar -m-1 flex min-w-0 gap-1 overflow-x-auto p-1">
          {lists.map(({ id, name, symbols }) => (
            <Link
              key={id}
              href={`/watchlists?list=${id}`}
              replace
              scroll={false}
              aria-current={id === list?.id ? "page" : undefined}
              className="flex h-10 shrink-0 items-center gap-2 rounded-control px-3 text-sm text-ink-2 transition-colors hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink"
            >
              {name} <span className="num text-ink-3">{symbols.length}</span>
            </Link>
          ))}
        </nav>
        <Button look="quiet" onClick={() => setOpen("create")} className="h-10 shrink-0 px-3 text-sm">
          <Plus aria-hidden /> New list
        </Button>
      </div>

      {problem && !open && (
        <div className="mt-5 max-w-xl">
          <Notice tone="problem">{problem}</Notice>
        </div>
      )}

      {list ? (
        <section aria-labelledby="list-name" className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 items-center gap-1">
              <h2 id="list-name" className="mr-1.5 min-w-0 text-xl break-words">
                {list.name}
              </h2>
              <IconButton label="Rename this list" onClick={() => setOpen("rename")}>
                <Pencil aria-hidden />
              </IconButton>
              <IconButton label="Delete this list" onClick={() => setOpen("delete")}>
                <Trash2 aria-hidden />
              </IconButton>
            </div>
            <Button onClick={() => setOpen("add")}>
              <Plus aria-hidden /> Add stocks
            </Button>
          </div>
          {list.symbols.length > 0 ? (
            <div className="mt-4">
              <WatchlistTable
                name={list.name}
                symbols={list.symbols}
                stocks={stocks}
                onRemove={(symbol) => toggle({ id: list.id, symbol, listed: false })}
              />
            </div>
          ) : (
            <p className="mt-6 max-w-md border-t border-line pt-6 text-ink-2">
              Nothing on this list yet. Add stocks here, or open a stock and choose Watch.
            </p>
          )}
        </section>
      ) : (
        <p className="mt-8 max-w-md text-ink-2">You have no lists. Make one to keep the stocks you follow together.</p>
      )}
      <p className="mt-6 text-sm text-ink-2">{current.sourceNote}</p>

      <Dialog open={open === "create"} onClose={close} title="New list">
        <NameForm
          label="List name"
          max={LIST_NAME_MAX}
          action="Create"
          pending={pending}
          problem={problem}
          onSubmit={(name) =>
            run(
              () => createList(name),
              ({ id }) => {
                setOpen(null);
                if (id) show(id);
              },
            )
          }
        />
      </Dialog>

      {list && (
        <>
          <Dialog open={open === "rename"} onClose={close} title="Rename this list">
            <NameForm
              label="List name"
              max={LIST_NAME_MAX}
              name={list.name}
              action="Save"
              pending={pending}
              problem={problem}
              onSubmit={(name) => run(() => renameList(list.id, name), () => setOpen(null))}
            />
          </Dialog>
          <Dialog open={open === "delete"} onClose={close} title={`Delete “${list.name}”?`}>
            <p className="text-ink-2">
              {list.symbols.length === 0
                ? "The list is empty."
                : `The list and its ${list.symbols.length === 1 ? "1 stock" : `${list.symbols.length} stocks`} are removed for good.`}
            </p>
            {problem && (
              <div className="mt-4">
                <Notice tone="problem">{problem}</Notice>
              </div>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                look="danger"
                aria-disabled={pending}
                onClick={() => !pending && run(() => deleteList(list.id), () => setOpen(null))}
              >
                Delete list
              </Button>
              <Button look="quiet" onClick={close}>
                Keep it
              </Button>
            </div>
          </Dialog>
          <Dialog open={open === "add"} onClose={close} title={`Add stocks to “${list.name}”`} className="max-w-xl">
            {problem && (
              <div className="mb-4">
                <Notice tone="problem">{problem}</Notice>
              </div>
            )}
            <StockPicker
              stocks={stocks}
              chosen={list.symbols}
              onToggle={(symbol, listed) => toggle({ id: list.id, symbol, listed })}
            />
          </Dialog>
        </>
      )}
    </>
  );
}
