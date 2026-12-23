import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";
import { formatCap, formatDate, formatPrice, formatTimestamp, formatVolume } from "@/lib/format";
import { cx } from "@/lib/cx";
import { stockPath } from "@/lib/market/universe";
import type { TerrainFrame, TerrainRow } from "@/lib/market/terrain";
import type { MarketDataset } from "@/lib/market/types";
import { Change } from "../ui/change";
import { StatusTag } from "../ui/data-stamp";
import { IconButton } from "../ui/icon-button";

interface Props {
  ref?: Ref<HTMLDivElement>;
  dataset: MarketDataset;
  frame: TerrainFrame;
  row: TerrainRow;
  index: number;
  /** Shows the link: used when the card stays put rather than following the pointer. */
  pinned: boolean;
  onClose: () => void;
  className?: string;
}

export function InfoCard({ ref, dataset, frame, row, index, pinned, onClose, className }: Props) {
  const { stock } = row;
  const point = frame.points[Math.min(index, frame.points.length - 1)];
  const at = Math.min(index, row.prices.length - 1);
  const isLatest = point.to === dataset.dates.length - 1;
  const sharesCr = dataset.stocks.find((series) => series.symbol === stock.symbol)?.sharesCr ?? null;
  const weekly = point.to > point.from;

  return (
    <div ref={ref} data-testid="info-card" className={cx("glass p-4 text-sm max-md:p-3 md:w-68", className)}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="ticker text-base leading-tight">{stock.symbol}</p>
          <p className="truncate text-ink-2">{stock.name}</p>
        </div>
        <StatusTag status={dataset.status} />
        {pinned && (
          <IconButton label="Close" onClick={onClose} className="-mt-2.5 -mr-2.5 md:hidden">
            <X aria-hidden />
          </IconButton>
        )}
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5 max-md:mt-1.5">
        <span className="num text-xl font-semibold">{formatPrice(row.prices[at])}</span>
        <Change value={row.changes[at]} className="font-medium" />
        <span className="text-ink-2 md:w-full">since {formatDate(frame.points[0].date)}</span>
      </p>
      <dl className="num mt-3 grid max-md:mt-2 max-md:pt-2 max-md:text-[0.8125rem] max-md:leading-snug grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-3 [&_dd]:text-right [&_dt]:text-ink-2">
        <dt>{weekly ? "Shares a day" : "Shares traded"}</dt>
        <dd>{formatVolume(row.volumes[at])}</dd>
        {sharesCr !== null && (
          <>
            <dt>Market cap (est.)</dt>
            <dd>{formatCap(sharesCr * row.prices[at])}</dd>
          </>
        )}
        <dt>{isLatest ? "Price at" : weekly ? "Week to" : "Close on"}</dt>
        <dd>{isLatest ? formatTimestamp(dataset.asOf) : formatDate(point.date)}</dd>
      </dl>
      {pinned && (
        <Link
          href={stockPath(stock.symbol)}
          className="mt-3 flex h-11 items-center max-md:mt-2.5 justify-center gap-2 rounded-control bg-accent font-medium text-accent-ink"
        >
          Open {stock.symbol} <ArrowRight aria-hidden className="size-4" />
        </Link>
      )}
    </div>
  );
}
