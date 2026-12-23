import { Vector3 } from "three";
import { crestOf, HEIGHT, WIDTH, type SceneLayout } from "./layout";

/** Everything that has to stay in view: the floor, every crest and the labels of the height axis. */
export function terrainOutline(layout: SceneLayout, ticks: number[]): Vector3[] {
  const points: Vector3[] = [];
  for (const x of [-WIDTH / 2, WIDTH / 2])
    for (const z of [-layout.depth / 2, layout.depth / 2]) points.push(new Vector3(x, 0, z));
  const top = Math.max(...ticks.map(layout.toY).filter((y) => y <= HEIGHT * 1.01));
  points.push(new Vector3(-WIDTH / 2 - 0.9, top, -layout.depth / 2));
  for (const ridge of layout.ridges)
    for (let i = 0; i < layout.points; i += 1) points.push(new Vector3(...crestOf(layout, ridge, i)));
  return points;
}
