import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

type Props = ComponentProps<"button"> & { label: string };

/** Square button whose name is read aloud and shown on hover. */
export function IconButton({ label, className, children, ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "grid size-10 shrink-0 place-items-center rounded-control text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink aria-pressed:bg-accent aria-pressed:text-accent-ink [&_svg]:size-[18px]",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
