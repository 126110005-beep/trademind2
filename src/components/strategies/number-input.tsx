import { useId, useState } from "react";
import { cx } from "@/lib/cx";

const shown = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 });
const write = (value: number) => (Number.isNaN(value) ? "" : shown.format(value));
const read = (text: string) => {
  const plain = text.replace(/[,\s₹%]/g, "");
  return plain === "" ? NaN : Number(plain);
};

interface Props {
  /** Read aloud, and shown when `visible`. */
  label: string;
  visible?: boolean;
  /** NaN while the field is empty or holds something else than a number. */
  value: number;
  onChange: (value: number) => void;
  limits: { min: number; max: number };
  whole?: boolean;
  before?: string;
  after?: string;
  /** Width of the box. */
  className?: string;
}

/** A number typed as text, so commas, half-finished numbers and Indian grouping all work. */
export function NumberInput({ label, visible, value, onChange, limits, whole, before, after, className }: Props) {
  const id = useId();
  const [text, setText] = useState(() => write(value));
  // Changed from outside, by opening another strategy.
  if (!Object.is(read(text), value)) setText(write(value));

  const outside = !(value >= limits.min && value <= limits.max);
  const wrong = outside || (whole && !Number.isInteger(value));
  return (
    <span className="inline-block align-top">
      <label htmlFor={id} className={visible ? "mb-1.5 block text-sm font-medium" : "sr-only"}>
        {label}
      </label>
      <span
        className={cx(
          "flex h-10 items-center rounded-control border bg-surface px-2.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          wrong ? "border-danger" : "border-line-strong",
          className,
        )}
      >
        {before && (
          <span aria-hidden className="mr-1 text-ink-2">
            {before}
          </span>
        )}
        <input
          id={id}
          inputMode={whole ? "numeric" : limits.min < 0 ? "text" : "decimal"}
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            onChange(read(event.target.value));
          }}
          onBlur={() => !Number.isNaN(value) && setText(write(value))}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? `${id}-note` : undefined}
          className="num h-full w-full min-w-0 bg-transparent text-base outline-none"
        />
        {after && (
          <span aria-hidden className="ml-1 text-sm text-ink-2">
            {after}
          </span>
        )}
      </span>
      {wrong && (
        <span id={`${id}-note`} className="mt-1 block text-sm text-danger">
          {outside ? `${before ?? ""}${shown.format(limits.min)} to ${shown.format(limits.max)}` : "Whole number"}
        </span>
      )}
    </span>
  );
}
