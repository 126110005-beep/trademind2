import { BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments } from "three";
import { HEIGHT, timeToX, WIDTH, type SceneLayout } from "./layout";

export interface Guides {
  group: Group;
  /** Moves the height grid to whichever side is behind the ridges. */
  faceCamera(cameraZ: number): void;
  setColour(hex: string): void;
  dispose(): void;
}

/** Floor, time lines, sector edges and the height grid behind the ridges. */
export function buildGuides(layout: SceneLayout, timeTicks: number[], heightTicks: number[]): Guides {
  const half = layout.depth / 2 + 0.25;
  const left = -WIDTH / 2;
  const right = WIDTH / 2;

  const floor: number[] = [left, 0, -half, right, 0, -half, left, 0, half, right, 0, half];
  for (const index of timeTicks) {
    const x = timeToX(index, layout.points);
    floor.push(x, 0, -half, x, 0, half);
  }
  for (const sector of layout.sectors.slice(1)) floor.push(left, 0, sector.from - 0.17, right, 0, sector.from - 0.17);

  const wall: number[] = [];
  for (const tick of heightTicks) {
    const y = layout.toY(tick);
    if (y <= HEIGHT * 1.01) wall.push(left, y, 0, right, y, 0);
  }

  const material = new LineBasicMaterial({ transparent: true, opacity: 0.75, toneMapped: false });
  const lines = (points: number[]) =>
    new LineSegments(
      new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(points), 3)),
      material,
    );
  const floorLines = lines(floor);
  const wallLines = lines(wall);
  const group = new Group();
  group.add(floorLines, wallLines);

  return {
    group,
    faceCamera(cameraZ) {
      wallLines.position.z = cameraZ >= 0 ? -half : half;
    },
    setColour(hex) {
      material.color = new Color(hex);
    },
    dispose() {
      floorLines.geometry.dispose();
      wallLines.geometry.dispose();
      material.dispose();
    },
  };
}
