"use client";

import { useFrame, type RootState } from "@react-three/fiber";
import { useRef } from "react";
import { Vector3, type PerspectiveCamera } from "three";

/**
 * Frames are only drawn when something changes, so the first one after a pause reports the whole
 * pause as elapsed time. Later frames use the real time, so slow devices finish on schedule too.
 */
export const steadyDelta = (seconds: number, moving: boolean) => Math.min(seconds, moving ? 0.25 : 1 / 60);

/**
 * Draws the scene and whatever HTML follows it. A frame is only sent once the GPU has finished the
 * last one. Otherwise a slow GPU builds up a queue, which shows as input lag and as a freeze when the
 * page is left.
 */
export function useSteadyFrame(prepare: (state: RootState, seconds: number) => void, onSlow: () => void) {
  const slowFrames = useRef(0);
  const inFlight = useRef<{ fence: WebGLSync; since: number } | null>(null);
  const waited = useRef(0);

  useFrame((state, delta) => {
    const { gl, scene, camera, invalidate } = state;
    const context = gl.getContext() as WebGL2RenderingContext;
    const seconds = waited.current + delta;
    if (inFlight.current) {
      const { fence, since } = inFlight.current;
      const done = context.getSyncParameter(fence, context.SYNC_STATUS) === context.SIGNALED;
      if (!done && performance.now() - since < 2000) {
        waited.current = seconds;
        invalidate();
        return;
      }
      context.deleteSync(fence);
      inFlight.current = null;
    }
    waited.current = 0;
    // The controls just moved the camera. Without this the labels would trail it by a frame.
    camera.updateMatrixWorld();

    prepare(state, seconds);

    // Consecutive slow frames mean the device is struggling, so draw fewer pixels.
    if (seconds > 0.034 && seconds < 0.6) slowFrames.current += 1;
    else slowFrames.current = Math.max(0, slowFrames.current - 1);
    if (slowFrames.current === 25) onSlow();

    gl.render(scene, camera);
    const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (fence) inFlight.current = { fence, since: performance.now() };
    context.flush();
    // A priority above zero hands drawing over from React Three Fiber to this function.
  }, 1);
}

export type Size = { width: number; height: number };
const point = new Vector3();

/** Where a place in the scene is on the stage, in pixels. */
export function project(camera: PerspectiveCamera, size: Size, x: number, y: number, z: number) {
  point.set(x, y, z).project(camera);
  return { x: ((point.x + 1) / 2) * size.width, y: ((1 - point.y) / 2) * size.height, visible: point.z < 1 };
}

/** Keeps the details card beside a place in the scene. Below 768px it is docked with CSS instead. */
export function followWithCard(card: HTMLElement | null, size: Size, at: { x: number; y: number }, gap = 24) {
  if (!card || size.width < 768) return;
  const { offsetWidth: width, offsetHeight: height } = card;
  const left = at.x + gap + width < size.width - 72 ? at.x + gap : at.x - gap - width;
  const top = Math.min(Math.max(at.y - height - 16, 12), size.height - height - 12);
  card.style.transform = `translate3d(${Math.round(Math.max(left, 12))}px, ${Math.round(top)}px, 0)`;
}
