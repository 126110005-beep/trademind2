"use client";

import { useState } from "react";
import { LIST_NAME_MAX } from "@/lib/account/rules";
import { Field } from "../account/form-parts";
import { Button } from "../ui/button";

/** Asks for a list's name, for new lists and for renaming. */
export function ListNameForm({
  name = "",
  action,
  pending,
  problem,
  onSubmit,
}: {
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
        label="List name"
        name="name"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={LIST_NAME_MAX}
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
