"use client";

import type { CameraControlsImpl } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import { Raycaster, Vector2, type Ray } from "three";
import { ACTION, TILT_SPEED } from "./camera-rig";

export interface ScenePointer<Spot> {
  /** What lies under a ray, if anything. */
  pick: (ray: Ray) => Spot | null;
  /** Fills the window, so scrolling and vertical swipes can belong to the scene. */
  expanded: boolean;
  onPoint: (spot: Spot | null) => void;
  /** `pointer` is "mouse", "touch" or "pen". */
  onPick: (spot: Spot, pointer: string) => void;
  /** Clicked beside everything. */
  onClear: () => void;
  /** Plain scrolling over the scene scrolls the page; this lets the parent explain how to zoom. */
  onPlainWheel: () => void;
}

/** Hover, click and tap on a scene, kept apart from dragging, swiping and scrolling. */
export function useScenePointer<Spot>(controls: RefObject<CameraControlsImpl | null>, options: ScenePointer<Spot>) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const raycaster = new Raycaster();
    let pressed: { x: number; y: number; type: string } | null = null;
    let queued = 0;

    const find = (event: MouseEvent): Spot | null => {
      const box = canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((event.clientY - box.top) / box.height) * 2;
      raycaster.setFromCamera(new Vector2(x, y), camera);
      return latest.current.pick(raycaster.ray);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons !== 0) return;
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        const spot = find(event);
        canvas.style.cursor = spot ? "pointer" : "grab";
        latest.current.onPoint(spot);
      });
    };
    const onLeave = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      cancelAnimationFrame(queued);
      latest.current.onPoint(null);
    };
    const onDown = (event: PointerEvent) => {
      // A vertical swipe inside the page is for scrolling, so it must not tilt the scene as well.
      const swipe = event.pointerType === "touch" && !latest.current.expanded;
      if (controls.current) controls.current.polarRotateSpeed = swipe ? 0 : TILT_SPEED;
      pressed = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, type: event.pointerType } : null;
    };
    // Not "pointerup": the card can appear under the finger, and the click that follows would open its link.
    const onClick = (event: MouseEvent) => {
      const start = pressed;
      pressed = null;
      if (!start) return;
      // More than a few pixels is a drag, not a click.
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const spot = find(event);
      if (spot) latest.current.onPick(spot, start.type);
      else latest.current.onClear();
    };
    const onWheel = (event: WheelEvent) => {
      const rig = controls.current;
      if (!rig) return;
      const zooms = latest.current.expanded || event.ctrlKey || event.metaKey;
      rig.mouseButtons.wheel = zooms ? ACTION.DOLLY : ACTION.NONE;
      if (!zooms) latest.current.onPlainWheel();
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown, { capture: true });
    canvas.addEventListener("click", onClick);
    // Runs before the camera controls see the event.
    canvas.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(queued);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown, { capture: true });
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [camera, canvas, controls]);
}
