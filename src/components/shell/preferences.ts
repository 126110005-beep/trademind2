"use client";

import { useSyncExternalStore } from "react";
import { SIDEBAR_KEY, THEME_KEY } from "./preference-script";

export type Theme = "dark" | "light";

/** The attribute on <html> is the single source of truth; components just watch it. */
function useRootAttribute(name: "theme" | "sidebar"): string | undefined {
  return useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: [`data-${name}`] });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset[name],
    () => undefined,
  );
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice still holds for this visit.
  }
}

export const useTheme = (): Theme => (useRootAttribute("theme") === "light" ? "light" : "dark");

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  save(THEME_KEY, theme);
}

export const useSidebarCollapsed = () => useRootAttribute("sidebar") === "collapsed";

export function setSidebarCollapsed(collapsed: boolean) {
  document.documentElement.dataset.sidebar = collapsed ? "collapsed" : "expanded";
  save(SIDEBAR_KEY, collapsed ? "collapsed" : "expanded");
}
