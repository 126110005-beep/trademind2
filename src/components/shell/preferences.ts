import { useSyncExternalStore } from "react";
import { THEME_KEY } from "./preference-script";

export type Theme = "dark" | "light";

/** The theme attribute on <html> is the single source of truth; components just watch it. */
export const useTheme = (): Theme =>
  useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    () => (document.documentElement.dataset.theme === "light" ? "light" : "dark"),
    () => "dark",
  );

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private browsing: the choice still holds for this visit.
  }
}
