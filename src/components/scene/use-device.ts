"use client";

import { useSyncExternalStore } from "react";

export type Capability = "strong" | "weak" | "none";

let cached: Capability | undefined;

/** Decides once whether 3D is a good default. People can still switch it on for weak devices. */
function detect(): Capability {
  if (cached) return cached;
  const context = document.createElement("canvas").getContext("webgl2");
  if (!context) return (cached = "none");
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER));
  context.getExtension("WEBGL_lose_context")?.loseContext();
  const { hardwareConcurrency = 4, deviceMemory = 4 } = navigator as Navigator & { deviceMemory?: number };
  const software = /swiftshader|llvmpipe|software|basic render/i.test(renderer);
  return (cached = software || hardwareConcurrency <= 2 || deviceMemory <= 2 ? "weak" : "strong");
}

const never = () => () => {};

/** Undefined while rendering on the server. */
export const useCapability = (): Capability | undefined => useSyncExternalStore(never, detect, () => undefined);

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
