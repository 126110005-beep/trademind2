import { PerspectiveCamera, Vector3 } from "three";

export const FOV = 30;

/** Parts of the stage covered by headings and controls, in pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** The heading only covers a corner, so the scene may rise beside it. */
  heading: { right: number; bottom: number };
}

export interface CameraPose {
  position: Vector3;
  target: Vector3;
}

export interface HomePose extends CameraPose {
  distance: number;
}

export interface Frame {
  width: number;
  height: number;
  insets: Insets;
  /** Where the scene is seen from, in radians: to the right of the front, and above the floor. */
  angle: { azimuth: number; elevation: number };
}

/** Finds the closest view that keeps every point of the outline clear of the headings and controls. */
export function fitView(outline: Vector3[], frame: Frame): HomePose {
  const { insets } = frame;
  // Start as large as possible and give way only as far as the heading needs.
  for (let top = insets.top; top < insets.heading.bottom; top += 12) {
    const attempt = fit(outline, frame, top);
    if (!attempt.touchesHeading) return attempt.pose;
  }
  return fit(outline, frame, Math.max(insets.top, insets.heading.bottom)).pose;
}

function fit(outline: Vector3[], { width, height, insets, angle: { azimuth, elevation } }: Frame, topInset: number) {
  const direction = new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  );
  const camera = new PerspectiveCamera(FOV, width / height, 0.1, 400);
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
    // Slide the view so the scene sits in the middle of the clear area.
    const reach = distance * Math.tan(((FOV / 2) * Math.PI) / 180);
    const shiftX = ((left + right) / 2 - (minX + maxX) / 2) * reach * camera.aspect * 0.85;
    const shiftY = ((bottom + top) / 2 - (minY + maxY) / 2) * reach * 0.85;
    target.addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), shiftX);
    target.addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 1), shiftY);
  }
  return { pose: { position: target.clone().addScaledVector(direction, distance), target, distance }, touchesHeading };
}
