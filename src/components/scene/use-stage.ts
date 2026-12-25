"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { stockPath } from "@/lib/market/universe";
import { useTheme } from "../shell/preferences";
import type { Insets } from "./camera";
import type { SceneHandle } from "./camera-rig";
import { readColours } from "./colours";
import { useCapability, useMediaQuery } from "./use-device";
import { useView } from "./use-view";

/** Long enough to see where the camera is going, short enough not to feel like waiting. */
const GLIDE_MS = 650;

/** Free space the scene needs around it, in pixels, on top of the heading and controls. */
export type Room = Record<"wide" | "narrow", Omit<Insets, "heading">>;

/**
 * What every 3D scene of stocks shares: pointing, choosing, opening a stock, full window, keyboard,
 * and the choice between 3D and 2D. `room` has to be a constant.
 */
export function useStage<Spot extends { symbol: string }>({ viewKey, room }: { viewKey: string; room: Room }) {
  const router = useRouter();
  const theme = useTheme();
  const capability = useCapability();
  const animate = !useMediaQuery("(prefers-reduced-motion: reduce)");
  const wide = useMediaQuery("(min-width: 768px)");
  const [view, chooseView] = useView(viewKey, capability);
  const colours = useMemo(() => readColours(theme), [theme]);

  /** Under the pointer or the keyboard cursor. */
  const [spot, setSpot] = useState<Spot | null>(null);
  /** The stock the camera went to, if any. */
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const [ready, setReady] = useState(false);
  const [announcement, announce] = useState("");
  const [zoomHint, setZoomHint] = useState(false);
  const [visit, setVisit] = useState(0);

  const scene = useRef<SceneHandle>(null);
  const card = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);

  // Next.js keeps a page alive in the background after navigation, but its WebGL context is gone.
  // Leaving clears the selection and gives the scene a fresh canvas for the way back.
  useEffect(
    () => () => {
      clearTimeout(opening.current);
      clearTimeout(hintTimer.current);
      setSelected(null);
      setSpot(null);
      setExpanded(false);
      setReady(false);
      setVisit((count) => count + 1);
    },
    [],
  );

  useEffect(() => {
    if (!expanded) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => void (document.body.style.overflow = overflow);
  }, [expanded]);

  // The heading and controls float over the scene on wide screens.
  const [covered, setCovered] = useState({ top: 0, right: 0, bottom: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const next = {
        top: top.current?.offsetHeight ?? 0,
        right: top.current?.offsetWidth ?? 0,
        bottom: bottom.current?.offsetHeight ?? 0,
      };
      setCovered((now) =>
        now.top === next.top && now.right === next.right && now.bottom === next.bottom ? now : next,
      );
    });
    for (const element of [top.current, bottom.current]) if (element) observer.observe(element);
    return () => observer.disconnect();
  }, [expanded]);
  const insets = useMemo(
    (): Insets =>
      wide
        ? {
            ...room.wide,
            bottom: covered.bottom + room.wide.bottom,
            heading: { right: covered.right + 24, bottom: covered.top + 20 },
          }
        : { ...room.narrow, heading: { right: 0, bottom: 0 } },
    [wide, covered, room],
  );
  /** The scene on wide screens is given the height below the heading, and whatever it needs on the sides. */
  const topStyle = wide
    ? ({ "--scene-top": `${covered.top + 4}px`, left: room.wide.left, right: room.wide.right, top: covered.top + 4 } as CSSProperties)
    : undefined;

  const choose = (next: Spot) => {
    setSelected(next.symbol);
    setSpot(next);
  };

  const clear = () => {
    setSelected(null);
    setSpot(null);
  };

  const reset = () => {
    clear();
    scene.current?.reset();
  };

  const open = (symbol: string) => {
    clearTimeout(opening.current);
    router.prefetch(stockPath(symbol));
    opening.current = setTimeout(() => router.push(stockPath(symbol)), animate ? GLIDE_MS : 0);
  };

  const pick = (next: Spot, pointer: string) => {
    // Hovering already showed the details, so a click means "take me there".
    // On touch the first tap shows them and the second one opens the stock.
    if (pointer !== "mouse" && selected === next.symbol) return router.push(stockPath(next.symbol));
    choose(next);
    if (pointer === "mouse") open(next.symbol);
  };

  const point = (next: Spot | null) => {
    if (selected && next?.symbol !== selected) return;
    setSpot(next);
  };

  /** Moves the keyboard cursor. The camera follows once a stock was chosen. */
  const moveTo = (next: Spot, description: string) => {
    setSpot(next);
    if (selected) setSelected(next.symbol);
    announce(description);
  };

  const sharedKey = (key: string): boolean => {
    switch (key) {
      case "Enter":
        if (!spot) return false;
        setSelected(spot.symbol);
        open(spot.symbol);
        return true;
      case "+":
      case "=":
        scene.current?.zoom(1);
        return true;
      case "-":
        scene.current?.zoom(-1);
        return true;
      case "[":
        scene.current?.rotate(-20);
        return true;
      case "]":
        scene.current?.rotate(20);
        return true;
      case "0":
        reset();
        return true;
      case "Escape":
        if (spot || selected) {
          clear();
          return true;
        }
        if (expanded) setExpanded(false);
        return expanded;
      default:
        return false;
    }
  };

  /** `own` handles the arrow keys and says whether it did. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, own: (key: string) => boolean) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    if (own(event.key) || sharedKey(event.key)) event.preventDefault();
  };

  const onPlainWheel = () => {
    // Someone who has used the scene and then scrolls over it probably wants to zoom.
    if (!touched.current) return;
    setZoomHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setZoomHint(false), 1600);
  };

  return {
    // For the frame around the scene.
    refs: { scene, top, bottom },
    topStyle,
    capability,
    wide,
    view,
    setView: (next: "3d" | "2d") => {
      chooseView(next);
      clear();
      setReady(false);
    },
    ready,
    announcement,
    zoomHint,
    setExpanded,
    setPanMode,
    reset,
    onKeyDown,
    onTouched: () => void (touched.current = true),
    pinned: selected !== null && spot?.symbol === selected,
    choose,
    clear,
    moveTo,
    point,
    card,
    /** Changes on every return to the page: use it as the scene's key. */
    visit,
    /** Goes to the 3D scene as it is. */
    sceneProps: {
      ref: scene,
      card,
      colours,
      insets,
      spot,
      selected,
      animate,
      panMode,
      expanded,
      onPoint: point,
      onPick: pick,
      onClear: clear,
      onReady: () => setReady(true),
      onPlainWheel,
    },
  };
}

export type Stage<Spot extends { symbol: string }> = ReturnType<typeof useStage<Spot>>;
export type SceneProps<Spot extends { symbol: string }> = Stage<Spot>["sceneProps"];
