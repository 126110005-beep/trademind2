import { Vector3 } from "three";
import type { BubbleLayout } from "./layout";

/** Seen a little from the right. A tall frame suits a steeper view, which keeps the rows apart. */
export const viewAngle = (narrow: boolean) =>
  narrow ? { azimuth: 0.2, elevation: 0.92 } : { azimuth: 0.3, elevation: 0.5 };

/** Where the height scale stands: beside everything, on the left as seen from this direction. */
export function scaleSpot(layout: BubbleLayout, azimuth: number) {
  const x = -Math.cos(azimuth);
  const z = Math.sin(azimuth);
  const reach = Math.max(...layout.sectors.map((sector) => sector.x * x + sector.z * z + sector.r)) + 0.3;
  return { x: x * reach, z: z * reach };
}

/** Everything that has to stay in view: bubbles, sector rings and the height scale. */
export function bubbleOutline(layout: BubbleLayout, ticks: number[], azimuth: number): Vector3[] {
  const scale = scaleSpot(layout, azimuth);
  return [
    ...layout.bubbles.flatMap(({ x, y, z, r }) => [
      new Vector3(x - r, y, z),
      new Vector3(x + r, y, z),
      new Vector3(x, y - r, z),
      new Vector3(x, y + r, z),
    ]),
    ...layout.sectors.flatMap(({ x, z, r }) => [
      new Vector3(x - r, 0, z),
      new Vector3(x + r, 0, z),
      new Vector3(x, 0, z - r),
      new Vector3(x, 0, z + r),
    ]),
    ...ticks.map((tick) => new Vector3(scale.x, layout.toY(tick), scale.z)),
  ];
}
