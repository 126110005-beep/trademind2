import type { ComponentProps } from "react";
import { cx } from "@/lib/cx";

const base =
  "inline-flex h-11 items-center justify-center gap-2 rounded-control px-5 font-medium whitespace-nowrap transition-[opacity,background-color,border-color] disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0";
const looks = {
  primary: "bg-accent text-accent-ink hover:opacity-90",
  quiet: "border border-line-strong text-ink hover:bg-surface-2",
  danger: "border border-danger text-danger hover:bg-surface-2",
};

export type ButtonLook = keyof typeof looks;

/** Class names on their own, so links can look like buttons. */
export const buttonClass = (look: ButtonLook = "primary", className?: string) => cx(base, looks[look], className);

export function Button({ look, className, type = "button", ...rest }: ComponentProps<"button"> & { look?: ButtonLook }) {
  return <button type={type} className={buttonClass(look, className)} {...rest} />;
}
