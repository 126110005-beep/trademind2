import { Vector3 } from "three";

/** Colours are blended in display space, so hex values go to the shader unconverted. */
export function toRgb(hex: string): Vector3 {
  const value = parseInt(hex.trim().slice(1), 16);
  return new Vector3((value >> 16) & 255, (value >> 8) & 255, value & 255).divideScalar(255);
}
