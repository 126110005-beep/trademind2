"use client";

import { CircleAlert, CircleCheck, Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cx } from "@/lib/cx";
import type { FormState } from "@/lib/account/form";
import { Button, type ButtonLook } from "../ui/button";

const input =
  "h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-base placeholder:text-ink-3 aria-invalid:border-danger";

type FieldProps = Omit<ComponentProps<"input">, "id"> & { label: string; name: string; hint?: string; error?: string };

export function Field({ label, hint, error, className, children, ...rest }: FieldProps & { children?: ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          className={cx(input, Boolean(children) && "pr-12")}
          {...rest}
        />
        {children}
      </div>
      {note && (
        <p id={`${id}-note`} className={cx("mt-1.5 text-sm", error ? "text-danger" : "text-ink-2")}>
          {note}
        </p>
      )}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <Field {...props} type={shown ? "text" : "password"} spellCheck={false} autoCapitalize="none">
      <button
        type="button"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown((on) => !on)}
        className="absolute top-0.5 right-0.5 grid size-10 place-items-center rounded-control text-ink-3 hover:text-ink"
      >
        {shown ? <EyeOff aria-hidden className="size-[18px]" /> : <Eye aria-hidden className="size-[18px]" />}
      </button>
    </Field>
  );
}

export function SubmitButton({ children, busy, look, className }: { children: string; busy: string; look?: ButtonLook; className?: string }) {
  const { pending } = useFormStatus();
  return (
    // Stays focusable while it works, so keyboard and screen reader users keep their place.
    <Button
      type="submit"
      look={look}
      className={cx(pending && "opacity-60", className)}
      aria-disabled={pending}
      onClick={(event) => pending && event.preventDefault()}
    >
      {pending ? busy : children}
    </Button>
  );
}

/** A problem or a success, read out when it appears. */
export function Notice({ tone, children }: { tone: "problem" | "good"; children: ReactNode }) {
  const Icon = tone === "problem" ? CircleAlert : CircleCheck;
  return (
    <div
      role={tone === "problem" ? "alert" : "status"}
      className="flex gap-3 rounded-control border border-line-strong bg-surface p-3.5 text-sm"
    >
      <Icon aria-hidden className={cx("mt-0.5 size-[18px] shrink-0", tone === "problem" ? "text-danger" : "text-accent")} />
      <div>{children}</div>
    </div>
  );
}

/** After a failed attempt, puts the cursor in the first field that needs attention. */
export function useFirstProblem(state: FormState) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.errors) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);
  return form;
}
