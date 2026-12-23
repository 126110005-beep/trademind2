import { PerspectiveCamera, Vector3 } from "three";
import { crestOf, HEIGHT, WIDTH, type SceneLayout } from "./layout";

/** Parts of the stage covered by headings and controls, in pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** The heading only covers a corner, so peaks may rise beside it. */
  heading: { right: number; bottom: number };
}

export interface CameraPose {
  position: Vector3;
  target: Vector3;
  distance: number;
}

interface View {
  width: number;
  height: number;
  fov: number;
  insets: Insets;
}

/** Finds the closest view that keeps the whole terrain clear of the headings and controls. */
export function frameTerrain(layout: SceneLayout, ticks: number[], view: View): CameraPose {
  const outline = terrainOutline(layout, ticks);
  const { insets } = view;
  // Start as large as possible and give way only as far as the heading needs.
  for (let top = insets.top; top < insets.heading.bottom; top += 12) {
    const attempt = fit(outline, view, top);
    if (!attempt.touchesHeading) return attempt.pose;
  }
  return fit(outline, view, Math.max(insets.top, insets.heading.bottom)).pose;
}

/** Everything that has to stay in view: the floor, every crest and the labels of the height axis. */
function terrainOutline(layout: SceneLayout, ticks: number[]): Vector3[] {
  const points: Vector3[] = [];
  for (const x of [-WIDTH / 2, WIDTH / 2])
    for (const z of [-layout.depth / 2, layout.depth / 2]) points.push(new Vector3(x, 0, z));
  const top = Math.max(...ticks.map(layout.toY).filter((y) => y <= HEIGHT * 1.01));
  points.push(new Vector3(-WIDTH / 2 - 0.9, top, -layout.depth / 2));
  for (const ridge of layout.ridges)
    for (let i = 0; i < layout.points; i += 1) points.push(new Vector3(...crestOf(layout, ridge, i)));
  return points;
}

function fit(outline: Vector3[], { width, height, fov, insets }: View, topInset: number) {
  const narrow = width < 640;
  // A tall frame suits a steeper view, which also leaves room for every label.
  const azimuth = narrow ? 0.36 : 0.44;
  const elevation = narrow ? 0.86 : 0.42;
  const direction = new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  );
  const camera = new PerspectiveCamera(fov, width / height, 0.1, 400);
  const target = new Vector3(0, 0, 0);

  // The clear area in normalised device coordinates.
  const minX = -1 + (2 * insets.left) / width;
  const maxX = 1 - (2 * insets.right) / width;
  const minY = -1 + (2 * insets.bottom) / height;
  const maxY = 1 - (2 * topInset) / height;
  const headingX = -1 + (2 * insets.heading.right) / width;
  const headingY = 1 - (2 * insets.heading.bottom) / height;

  const point = new Vector3();
  let distance = 30;
  let touchesHeading = false;
  for (let pass = 0; pass < 14; pass += 1) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    touchesHeading = false;
    for (const corner of outline) {
      point.copy(corner).project(camera);
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      bottom = Math.min(bottom, point.y);
      top = Math.max(top, point.y);
      touchesHeading ||= point.x < headingX && point.y > headingY;
    }
    const zoom = Math.max((right - left) / (maxX - minX), (top - bottom) / (maxY - minY));
    distance *= 1 + (zoom - 1) * 0.8;
    // Slide the view so the terrain sits in the middle of the clear area.
    const reach = distance * Math.tan(((fov / 2) * Math.PI) / 180);
    const shiftX = ((left + right) / 2 - (minX + maxX) / 2) * reach * camera.aspect * 0.85;
    const shiftY = ((bottom + top) / 2 - (minY + maxY) / 2) * reach * 0.85;
    target.addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), shiftX);
    target.addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 1), shiftY);
  }
  return { pose: { position: target.clone().addScaledVector(direction, distance), target, distance }, touchesHeading };
}
