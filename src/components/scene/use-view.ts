"use client";

import { useState } from "react";
import type { Capability } from "./use-device";

export type View = "3d" | "2d";

/** 3D or 2D: the visitor's own choice, else 3D on devices that can draw it well. Undefined on the server. */
export function useView(key: string, capability: Capability | undefined): [View | undefined, (next: View) => void] {
  const [choice, setChoice] = useState<View | null>(null);
  const view =
    capability === undefined
      ? undefined
      : capability === "none"
        ? "2d"
        : (choice ?? saved(key) ?? (capability === "weak" ? "2d" : "3d"));
  const choose = (next: View) => {
    setChoice(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      // The choice still applies to this visit.
    }
  };
  return [view, choose];
}

function saved(key: string): View | null {
  try {
    const value = localStorage.getItem(key);
    return value === "3d" || value === "2d" ? value : null;
  } catch {
    return null;
  }
}
