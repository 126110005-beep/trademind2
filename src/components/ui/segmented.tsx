import { useId } from "react";
import { cx } from "@/lib/cx";

interface Props<T extends string> {
  legend: string;
  options: readonly { id: T; label: string; name?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** Native radio buttons, so arrow keys and screen readers work without extra code. */
export function Segmented<T extends string>({ legend, options, value, onChange, className }: Props<T>) {
  const name = useId();
  return (
    <fieldset className={cx("flex min-w-0 rounded-control border border-line bg-surface p-[3px]", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.id}
          className="grid min-h-8 flex-1 place-items-center rounded-[5px] px-3 text-sm whitespace-nowrap text-ink-2 transition-colors select-none hover:text-ink has-checked:bg-accent has-checked:font-medium has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent max-md:min-h-9"
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option.id === value}
            onChange={() => onChange(option.id)}
            aria-label={option.name}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
