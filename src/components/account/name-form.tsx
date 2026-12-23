"use client";

import { useState } from "react";
import { Field } from "./form-parts";
import { Button } from "../ui/button";

/** Asks for the name of something that is saved, when it is made and when it is renamed. */
export function NameForm({
  label,
  max,
  name = "",
  action,
  pending,
  problem,
  onSubmit,
}: {
  label: string;
  max: number;
  name?: string;
  action: string;
  pending: boolean;
  problem?: string;
  onSubmit: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) onSubmit(value);
      }}
      noValidate
      className="flex flex-wrap items-start gap-3"
    >
      <Field
        label={label}
        name="name"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={max}
        autoComplete="off"
        error={problem}
        className="min-w-48 flex-1"
      />
      <Button type="submit" aria-disabled={pending} className="mt-[1.8rem] aria-disabled:opacity-60">
        {action}
      </Button>
    </form>
  );
}
