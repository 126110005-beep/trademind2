"use client";

import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from "react";
import type { CameraPose, HomePose } from "./camera";
import { steadyDelta } from "./use-steady-frame";

export const TILT_SPEED = 0.6;
export const { ACTION } = CameraControlsImpl;

class SteadyControls extends CameraControlsImpl {
  private moving = false;
  update(seconds: number) {
    this.moving = super.update(steadyDelta(seconds, this.moving));
    return this.moving;
  }
}

/** What buttons and keys outside the canvas can do to the view. */
export interface SceneHandle {
  rotate(degrees: number): void;
  zoom(direction: 1 | -1): void;
  reset(): void;
}

interface Props {
  ref: Ref<SceneHandle>;
  controls: RefObject<CameraControlsImpl | null>;
  /** The resting view. */
  home: HomePose;
  /** Where to glide to when something is chosen. Keep the same object until that changes. */
  close: CameraPose | null;
  animate: boolean;
  /** Dragging moves the view instead of turning it. */
  panMode: boolean;
}

function limitZoom(rig: CameraControlsImpl, distance: number) {
  rig.minDistance = distance * 0.18;
  rig.maxDistance = distance * 1.7;
}

function assignGestures(rig: CameraControlsImpl, panMode: boolean) {
  rig.mouseButtons.left = panMode ? ACTION.TRUCK : ACTION.ROTATE;
  rig.mouseButtons.right = panMode ? ACTION.ROTATE : ACTION.TRUCK;
  rig.touches.one = panMode ? ACTION.TOUCH_TRUCK : ACTION.TOUCH_ROTATE;
  rig.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
  rig.touches.three = ACTION.TOUCH_TRUCK;
}

/** Turning, zooming and moving with mouse, touch and buttons, plus glides between views. */
export function CameraRig({ ref, controls, home, close, animate, panMode }: Props) {
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const animateRef = useRef(animate);
  useEffect(() => {
    animateRef.current = animate;
  }, [animate]);

  const goTo = ({ position: p, target: t }: CameraPose, smooth: boolean) => {
    void controls.current?.setLookAt(p.x, p.y, p.z, t.x, t.y, t.z, smooth);
    invalidate();
  };
  const placed = useRef(false);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    limitZoom(rig, home.distance);
    goTo(close ?? home, placed.current && animateRef.current);
    placed.current = true;
    // goTo only reads values that never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home, close]);

  useEffect(() => {
    if (controls.current) assignGestures(controls.current, panMode);
  }, [controls, panMode]);

  useImperativeHandle(
    ref,
    () => ({
      rotate: (degrees) => {
        void controls.current?.rotate((degrees * Math.PI) / 180, 0, animateRef.current);
        invalidate();
      },
      zoom: (direction) => {
        const rig = controls.current;
        if (!rig) return;
        void rig.dollyTo(rig.distance * (direction > 0 ? 0.76 : 1.32), animateRef.current);
        invalidate();
      },
      reset: () => goTo(home, animateRef.current),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [home],
  );

  return (
    <CameraControls
      ref={controls}
      impl={SteadyControls}
      domElement={canvas}
      makeDefault
      smoothTime={0.28}
      draggingSmoothTime={0.07}
      minPolarAngle={0.12}
      maxPolarAngle={1.5}
      azimuthRotateSpeed={0.7}
      polarRotateSpeed={TILT_SPEED}
      dollySpeed={0.6}
    />
  );
}
