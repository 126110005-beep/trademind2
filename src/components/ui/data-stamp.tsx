import { cx } from "@/lib/cx";
import { formatTimestamp } from "@/lib/format";
import type { DataStatus } from "@/lib/market/types";

const LABELS: Record<DataStatus, string> = {
  LIVE: "LIVE",
  DELAYED: "DELAYED",
  SAMPLE: "SAMPLE DATA",
};

export function StatusTag({ status }: { status: DataStatus }) {
  return (
    <span
      data-testid="data-status"
      className={cx(
        "ticker inline-flex h-6 items-center rounded-[5px] border px-2 text-xs whitespace-nowrap",
        status === "SAMPLE" ? "border-sample text-sample" : "border-line-strong text-ink-2",
      )}
    >
      {LABELS[status]}
    </span>
  );
}

/** Status and time always travel together, so a price is never shown without its age. */
export function DataStamp({ status, asOf, className }: { status: DataStatus; asOf: string; className?: string }) {
  return (
    <span className={cx("inline-flex flex-wrap items-center gap-x-2.5 gap-y-1", className)}>
      <StatusTag status={status} />
      <time dateTime={asOf} className="num text-sm text-ink-2">
        {status === "SAMPLE" ? "Prices from" : "Prices at"} {formatTimestamp(asOf)}
      </time>
    </span>
  );
}
