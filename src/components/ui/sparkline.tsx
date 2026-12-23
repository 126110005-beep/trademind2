/** Decorative: the same numbers are always in the row next to it. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const path = values
    .map((value, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(30 - ((value - low) / span) * 28).toFixed(1)}`)
    .join(" ");
  const rising = values[values.length - 1] >= values[0];
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden className={className}>
      <polyline
        points={path}
        fill="none"
        stroke={rising ? "var(--up)" : "var(--down)"}
        strokeWidth="1.5"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
