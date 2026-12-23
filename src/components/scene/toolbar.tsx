"use client";

import { Hand, Maximize2, Minimize2, RotateCcw, RotateCw, Scan, ZoomIn, ZoomOut } from "lucide-react";
import type { RefObject } from "react";
import { cx } from "@/lib/cx";
import { IconButton } from "../ui/icon-button";
import type { SceneHandle } from "./camera-rig";

interface Props {
  scene: RefObject<SceneHandle | null>;
  panMode: boolean;
  onPanMode: (on: boolean) => void;
  expanded: boolean;
  onExpanded: (on: boolean) => void;
  onReset: () => void;
  className?: string;
}

/** Everything a drag, pinch or scroll can do, as buttons. */
export function SceneToolbar({ scene, panMode, onPanMode, expanded, onExpanded, onReset, className }: Props) {
  return (
    <div role="toolbar" aria-label="3D view" className={cx("flex items-center justify-between px-3", className)}>
      <IconButton label="Zoom in" onClick={() => scene.current?.zoom(1)}>
        <ZoomIn aria-hidden />
      </IconButton>
      <IconButton label="Zoom out" onClick={() => scene.current?.zoom(-1)}>
        <ZoomOut aria-hidden />
      </IconButton>
      <IconButton label="Turn left" onClick={() => scene.current?.rotate(-30)}>
        <RotateCcw aria-hidden />
      </IconButton>
      <IconButton label="Turn right" onClick={() => scene.current?.rotate(30)}>
        <RotateCw aria-hidden />
      </IconButton>
      <IconButton label="Drag to move" aria-pressed={panMode} onClick={() => onPanMode(!panMode)}>
        <Hand aria-hidden />
      </IconButton>
      <IconButton label="Reset view" onClick={onReset}>
        <Scan aria-hidden />
      </IconButton>
      <IconButton
        label={expanded ? "Exit full window" : "Fill the window"}
        aria-pressed={expanded}
        onClick={() => onExpanded(!expanded)}
      >
        {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
      </IconButton>
    </div>
  );
}
