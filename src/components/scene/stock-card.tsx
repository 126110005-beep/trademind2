import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { Fragment, type Ref } from "react";
import { formatDate, formatPrice } from "@/lib/format";
import type { DataStatus, StockMeta } from "@/lib/market/types";
import { stockPath } from "@/lib/market/universe";
import { Change } from "../ui/change";
import { StatusTag } from "../ui/data-stamp";
import { IconButton } from "../ui/icon-button";

interface Props {
  ref: Ref<HTMLDivElement>;
  stock: StockMeta;
  status: DataStatus;
  price: number;
  change: number;
  /** Date the change is measured from. */
  since: string;
  facts: [label: string, value: string][];
  /** Shows the link: used when the card stays put rather than following the pointer. */
  pinned: boolean;
  onClose: () => void;
}

/** Details of one stock, floating next to it in a 3D scene. */
export function StockCard({ ref, stock, status, price, change, since, facts, pinned, onClose }: Props) {
  return (
    <div ref={ref} data-testid="info-card" className="glass p-4 text-sm max-md:p-3 md:w-68">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="ticker text-base leading-tight">{stock.symbol}</p>
          <p className="truncate text-ink-2">{stock.name}</p>
        </div>
        <StatusTag status={status} />
        {pinned && (
          <IconButton label="Close" onClick={onClose} className="-mt-2.5 -mr-2.5 md:hidden">
            <X aria-hidden />
          </IconButton>
        )}
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5 max-md:mt-1.5">
        <span className="num text-xl font-semibold">{formatPrice(price)}</span>
        <Change value={change} className="font-medium" />
        <span className="text-ink-2 md:w-full">since {formatDate(since)}</span>
      </p>
      <dl className="num mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-3 max-md:mt-2 max-md:pt-2 max-md:text-[0.8125rem] max-md:leading-snug [&_dd]:text-right [&_dt]:text-ink-2">
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      {pinned && (
        <Link
          href={stockPath(stock.symbol)}
          className="mt-3 flex h-11 items-center justify-center gap-2 rounded-control bg-accent font-medium text-accent-ink max-md:mt-2.5"
        >
          Open {stock.symbol} <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
    </div>
  );
}
