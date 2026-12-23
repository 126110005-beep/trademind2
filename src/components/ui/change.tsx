import { cx } from "@/lib/cx";
import { direction, formatPercent } from "@/lib/format";

/** A signed percentage. The sign carries the meaning, so colour is never the only cue. */
export function Change({ value, digits, className }: { value: number; digits?: number; className?: string }) {
  // Coloured as shown: a fall that rounds to 0.0% is not red.
  const way = direction(Number(value.toFixed(digits ?? 2)));
  return (
    <span className={cx("num", way === "up" && "text-up", way === "down" && "text-down", className)}>
      {formatPercent(value, digits)}
    </span>
  );
}
