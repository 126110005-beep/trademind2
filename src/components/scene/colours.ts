import type { Theme } from "../shell/preferences";

export interface SceneColours {
  up: string;
  down: string;
  low: string;
  crest: string;
  grid: string;
  background: string;
}

/** The theme is only a cue to read again: the CSS variables hold the actual values. */
export function readColours(theme: Theme): SceneColours {
  if (typeof document === "undefined" || document.documentElement.dataset.theme !== theme) {
    return { up: "#22b583", down: "#e4545f", low: "#22324a", crest: "#f0f6ff", grid: "#33486a", background: "#0b1422" };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    up: read("--scene-up"),
    down: read("--scene-down"),
    low: read("--scene-low"),
    crest: read("--scene-crest"),
    grid: read("--scene-grid"),
    background: read("--bg-deep"),
  };
}
