"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

/** Runs server actions that save something. `problem` is ready to show, and stays until the next attempt. */
export function useSaving() {
  const [problem, setProblem] = useState<string>();
  const [pending, start] = useTransition();

  const run = <T extends { problem?: string }>(action: () => Promise<T>, onSaved?: (result: T) => void) =>
    start(async () => {
      setProblem(undefined);
      try {
        const result = await action();
        if (result.problem) setProblem(result.problem);
        else onSaved?.(result);
      } catch (error) {
        // Being sent to the sign-in page also arrives here as an error.
        unstable_rethrow(error);
        setProblem("That was not saved. Check your connection, then try again.");
      }
    });

  return { problem, clearProblem: () => setProblem(undefined), pending, run };
}
