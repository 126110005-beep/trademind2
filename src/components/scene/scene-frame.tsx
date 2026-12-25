"use client";

import { AnimatePresence, domAnimation, LazyMotion, m, MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import type { DataStamp as Stamp } from "@/lib/market/summary";
import { DataStamp } from "../ui/data-stamp";
import { Segmented } from "../ui/segmented";
import { LoadFailed, SceneLoading } from "./states";
import { SceneToolbar } from "./toolbar";
import type { Stage } from "./use-stage";

interface Props<Spot extends { symbol: string }> {
  stage: Stage<Spot>;
  /** Names the section, and heads it in full window mode. */
  name: string;
  heading: ReactNode;
  /** Something about the prices, under their time. Only the 3D view shows it in place. */
  glance?: ReactNode;
  about: Record<"3d" | "2d", string>;
  stamp: Pick<Stamp, "status" | "asOf">;
  /** What the 3D stage is and which keys work on it, for screen readers. */
  instructions: string;
  /** Handles the arrow keys. */
  onArrow: (key: string) => boolean;
  failed: boolean;
  retry: () => void;
  loaded: boolean;
  scene: ReactNode;
  flat: ReactNode;
  flatName: string;
  /** Details of the stock under the pointer. */
  card: ReactNode;
  legend: ReactNode;
  controls: ReactNode;
  notes?: ReactNode;
}

/** Heading, 3D or 2D view, details card, toolbar and filters, on every screen size. */
export function SceneFrame<Spot extends { symbol: string }>({ stage, ...props }: Props<Spot>) {
  const { name, heading, about, stamp, instructions, onArrow, failed, retry, loaded } = props;
  const { scene, flat, flatName, card, legend, controls, notes, glance } = props;
  const { top, bottom, scene: handle } = stage.refs;
  const { topStyle } = stage;
  const { view, capability, wide, pinned, ready, zoomHint } = stage;
  const { expanded, panMode } = stage.sceneProps;
  // Until the device is known the page has the shape of the 3D view, so most screens never jump.
  const is3d = view !== "2d";

  const stageArea = (
    <div
      key="stage"
      role={is3d ? "application" : undefined}
      tabIndex={is3d ? 0 : undefined}
      aria-label={is3d ? instructions : undefined}
      onKeyDown={is3d ? (event) => stage.onKeyDown(event, onArrow) : undefined}
      onPointerDown={stage.onTouched}
      style={is3d && !expanded ? topStyle : undefined}
      data-ready={is3d && ready ? "true" : undefined}
      className={cx(
        is3d
          ? "relative min-h-0 max-md:h-[48svh] max-md:min-h-84 max-md:[&_canvas]:mask-t-from-92% md:absolute md:inset-x-0 md:bottom-0 [&_canvas]:cursor-grab focus-visible:-outline-offset-2"
          : "relative w-full max-w-[90rem] px-4 pt-3 pb-10 md:px-8",
        is3d && "md:top-(--scene-top,0px)",
        expanded && (is3d ? "max-md:h-auto max-md:flex-1" : "flex-1 overflow-y-auto"),
      )}
    >
      {failed ? (
        <LoadFailed retry={retry} />
      ) : !loaded || view === undefined ? (
        <SceneLoading label={`Loading: ${name}`} />
      ) : is3d ? (
        scene
      ) : (
        flat
      )}

      <LazyMotion features={domAnimation}>
        <MotionConfig reducedMotion="user">
          <AnimatePresence>
            {card && (is3d || wide) && (
              <m.div
                key="card"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                className={cx(
                  "z-20",
                  is3d ? "absolute max-md:inset-x-3 max-md:bottom-0 md:top-0 md:left-0" : "fixed right-6 bottom-6",
                  !pinned && "pointer-events-none",
                )}
              >
                {card}
              </m.div>
            )}
            {zoomHint && (
              <m.p
                key="hint"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="glass pointer-events-none absolute bottom-40 left-1/2 z-20 -translate-x-1/2 px-4 py-2 text-sm"
              >
                Hold Ctrl or ⌘ while scrolling to zoom
              </m.p>
            )}
          </AnimatePresence>
        </MotionConfig>
      </LazyMotion>
      <p aria-live="polite" className="sr-only">
        {stage.announcement}
      </p>
    </div>
  );

  const toolbar = is3d && loaded && (
    <SceneToolbar
      key="toolbar"
      scene={handle}
      panMode={panMode}
      onPanMode={stage.setPanMode}
      expanded={expanded}
      onExpanded={stage.setExpanded}
      onReset={stage.reset}
      className="z-10 md:absolute md:top-1/2 md:right-4 md:-translate-y-1/2 md:flex-col md:rounded-control md:border md:border-line md:bg-surface md:p-1"
    />
  );

  const filters = (
    <div
      key="filters"
      ref={bottom}
      className={cx(
        "relative z-10 px-4 md:px-8",
        is3d ? "pt-3 pb-5 md:pointer-events-none md:mt-auto" : "w-full pt-6 pb-3",
      )}
    >
      <p className="mb-3 min-h-5 text-sm text-ink-2" data-testid="legend">
        {legend}
      </p>
      <div className="flex flex-wrap items-center gap-2 *:pointer-events-auto max-md:gap-2.5">
        {controls}
        {capability !== "none" && (
          <Segmented
            legend="View"
            options={[
              { id: "3d", label: "3D", name: `3D ${name.toLowerCase()}` },
              { id: "2d", label: "2D", name: flatName },
            ]}
            value={view ?? "3d"}
            onChange={stage.setView}
            className={cx(is3d && "md:ml-auto")}
          />
        )}
      </div>
      {capability === "none" && (
        <p className="mt-3 text-sm text-ink-2">This browser has no WebGL 2, so you see the 2D view.</p>
      )}
      {notes}
    </div>
  );

  return (
    <section
      aria-label={name}
      className={cx(
        "bg-linear-to-b from-bg to-bg-deep",
        // The picture is as tall as the screen allows, save in full window mode, where it is the whole
        // screen. The home page has a line about the market under its heading, so its picture has that much less.
        !expanded &&
          (glance ? "md:h-[clamp(43rem,calc(100dvh-3.5rem),66rem)]" : is3d && "md:h-[clamp(38rem,calc(100dvh-3.5rem),62rem)]"),
        expanded ? "fixed inset-0 z-50 flex flex-col" : "relative flex flex-col",
      )}
    >
      <div ref={top} className={cx("pointer-events-none relative z-10 px-4 pt-6 md:px-8 md:pt-8", !glance && "w-fit")}>
        {expanded ? (
          <h2 className="text-xl">{name}</h2>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div>
                {heading}
                <p className="mt-2.5 max-w-xl text-ink-2">{about[view ?? "3d"]}</p>
              </div>
              {/* Beside the heading on wide screens, under the time of the prices on small ones. */}
              {glance && <div className="pointer-events-auto max-md:hidden md:pt-2">{glance}</div>}
            </div>
          </>
        )}
        <DataStamp {...stamp} className="pointer-events-auto mt-3" />
        {glance && <div className="pointer-events-auto md:hidden">{glance}</div>}
      </div>

      {/* The flat view is longer than the screen, so its filters come first. Keys keep the focus in place. */}
      {is3d ? [stageArea, toolbar, filters] : [filters, stageArea]}
    </section>
  );
}
