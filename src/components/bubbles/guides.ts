import { BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments } from "three";
import type { BubbleLayout } from "./layout";

/** Rings around the sectors on the 0% level, and an upright scale for the heights. */
export function buildGuides(layout: BubbleLayout, ticks: number[]) {
  const rings: number[] = [];
  for (const { x, z, r } of layout.sectors) {
    const steps = 96;
    for (let i = 0; i < steps; i += 1) {
      for (const at of [i, i + 1]) {
        const angle = (at / steps) * Math.PI * 2;
        rings.push(x + Math.cos(angle) * r, 0, z + Math.sin(angle) * r);
      }
    }
  }
  const levels = ticks.map(layout.toY);
  // The marks point along +x, which is turned away from the bubbles.
  const scale = [0, Math.min(...levels), 0, 0, Math.max(...levels), 0];
  for (const y of levels) scale.push(0, y, 0, 0.22, y, 0);

  const material = new LineBasicMaterial({ transparent: true, opacity: 0.9, toneMapped: false });
  const lines = (points: number[]) =>
    new LineSegments(
      new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(points), 3)),
      material,
    );
  const parts = [lines(rings), lines(scale)];
  const group = new Group();
  group.add(...parts);

  return {
    group,
    /** Keeps the scale beside the bubbles, on the left as seen from the camera. */
    standAt(x: number, z: number) {
      parts[1].position.set(x, 0, z);
      parts[1].rotation.y = -Math.atan2(z, x);
    },
    setColour(hex: string) {
      material.color = new Color(hex);
    },
    dispose() {
      for (const { geometry } of parts) geometry.dispose();
      material.dispose();
    },
  };
}
export type Guides = ReturnType<typeof buildGuides>;
