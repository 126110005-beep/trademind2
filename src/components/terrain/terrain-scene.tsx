"use client";

import type { CameraControlsImpl } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Vector3, type PerspectiveCamera } from "three";
import { formatDate, formatMonth, formatPercent } from "@/lib/format";
import type { SectorId } from "@/lib/market/types";
import type { TerrainFrame } from "@/lib/market/terrain";
import { cx } from "@/lib/cx";
import { fitView, FOV, type CameraPose, type Insets } from "../scene/camera";
import { CameraRig } from "../scene/camera-rig";
import { useScenePointer } from "../scene/use-scene-pointer";
import type { SceneProps } from "../scene/use-stage";
import { followWithCard, project, useSteadyFrame, type Size } from "../scene/use-steady-frame";
import { terrainOutline } from "./camera";
import { buildGuides } from "./guides";
import { crestOf, HEIGHT, layoutScene, pickRidge, timeToX, WIDTH, type SceneLayout } from "./layout";
import { RidgeField } from "./ridge-field";
import type { Spot } from "./types";

interface Props extends SceneProps<Spot> {
  frame: TerrainFrame;
  marker: RefObject<HTMLElement | null>;
  onSector: (sector: SectorId) => void;
  onSelect: (symbol: string) => void;
}

export default function TerrainScene(props: Props) {
  const { frame, colours, onReady } = props;
  const layout = useMemo(() => layoutScene(frame), [frame]);
  const [labels] = useState(() => new Map<string, HTMLElement>());
  const [dpr, setDpr] = useState(1.75);

  return (
    <>
      <Canvas
        // Inline, a vertical swipe still scrolls the page. Full window, every gesture is the scene's.
        // The camera controls set an inline style, hence the "!".
        className={props.expanded || props.panMode ? "[&_canvas]:touch-none!" : "[&_canvas]:touch-pan-y!"}
        frameloop="demand"
        dpr={[1, dpr]}
        camera={{ fov: FOV, near: 0.5, far: 200, position: [10, 10, 24] }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        onCreated={onReady}
        aria-hidden
      >
        <Stage {...props} layout={layout} labels={labels} colours={colours} onSlow={() => setDpr(1)} />
      </Canvas>
      <Labels {...props} layout={layout} labels={labels} />
    </>
  );
}

type StageProps = Props & { layout: SceneLayout; labels: Map<string, HTMLElement>; onSlow: () => void };

function Stage(props: StageProps) {
  const { layout, frame, colours, spot, selected, animate, insets, panMode, ref } = props;
  const controls = useRef<CameraControlsImpl>(null);
  const invalidate = useThree((state) => state.invalidate);
  const size = useThree((state) => state.size);

  const [field] = useState(() => new RidgeField());
  useEffect(() => () => field.dispose(), [field]);

  useEffect(() => {
    field.setColours(colours);
    invalidate();
  }, [field, colours, invalidate]);

  const animateRef = useRef(animate);
  useEffect(() => {
    animateRef.current = animate;
  }, [animate]);

  useEffect(() => {
    field.show(layout, animateRef.current);
    invalidate();
  }, [field, layout, invalidate]);

  const guides = useMemo(() => buildGuides(layout, timeTicks(layout.points), frame.ticks), [layout, frame.ticks]);
  useEffect(() => {
    guides.setColour(colours.grid);
    invalidate();
    return () => guides.dispose();
  }, [guides, colours.grid, invalidate]);

  const slot = spot ? (layout.ridges.find(({ row }) => row.stock.symbol === spot.symbol)?.slot ?? null) : null;
  useEffect(() => {
    field.focus(slot);
    invalidate();
  }, [field, slot, invalidate]);
  useEffect(() => invalidate(), [spot, invalidate]);

  // The resting view depends on what is shown and how much room there is.
  const home = useMemo(
    () => {
      // A tall frame suits a steeper view, which also leaves room for every label.
      const angle = size.width < 640 ? { azimuth: 0.36, elevation: 0.86 } : { azimuth: 0.44, elevation: 0.42 };
      return fitView(terrainOutline(layout, frame.ticks), { ...size, insets, angle });
    },
    [layout, frame.ticks, size, insets],
  );
  useEffect(() => {
    field.setHaze(home.distance * 0.85, home.distance * 1.6);
    invalidate();
  }, [field, home, invalidate]);

  // A chosen ridge is seen from the front and a little above, at its recent end.
  const close = useMemo((): CameraPose | null => {
    const ridge = selected ? layout.ridges.find(({ row }) => row.stock.symbol === selected) : undefined;
    if (!ridge) return null;
    const [x, y, z] = crestOf(layout, ridge, Math.round((layout.points - 1) * 0.72));
    const reach = home.distance * 0.42;
    // On small screens the card covers the lower part, so the ridge moves up.
    const drop = size.width < 768 ? reach * 0.17 : 0;
    return {
      position: new Vector3(x + reach * 0.34, y + reach * 0.42 - drop, z + reach * 0.86),
      target: new Vector3(x, y * 0.6 - drop, z),
    };
  }, [home, selected, layout, size.width]);

  return (
    <>
      <primitive object={field.mesh} />
      <primitive object={guides.group} />
      <CameraRig ref={ref} controls={controls} home={home} close={close} animate={animate} panMode={panMode} />
      <Pointer {...props} controls={controls} />
      <Ticker {...props} field={field} guides={guides} />
    </>
  );
}

/** Uses the drawn heights directly instead of three.js raycasting. */
function Pointer({ layout, controls, ...rest }: StageProps & { controls: RefObject<CameraControlsImpl | null> }) {
  const { expanded, onPoint, onPick, onClear, onPlainWheel } = rest;
  useScenePointer<Spot>(controls, {
    pick: (ray) => {
      const hit = pickRidge(layout, ray.origin, ray.direction);
      return hit && { symbol: hit.ridge.row.stock.symbol, index: hit.index };
    },
    expanded,
    onPoint,
    onPick,
    onClear,
    onPlainWheel,
  });
  return null;
}

/** Draws the scene and keeps the HTML labels attached to it. */
function Ticker({
  field,
  guides,
  layout,
  labels,
  spot,
  animate,
  insets,
  card,
  marker,
  onSlow,
}: StageProps & { field: RidgeField; guides: ReturnType<typeof buildGuides> }) {
  useSteadyFrame(({ camera, size, invalidate }, seconds) => {
    if (field.step(seconds, animate)) invalidate();
    guides.faceCamera(camera.position.z);
    placeLabels(camera as PerspectiveCamera, size, layout, labels, insets.heading);
    placeCard(camera as PerspectiveCamera, size, layout, spot, card.current, marker.current);
  }, onSlow);
  return null;
}

function placeLabels(
  camera: PerspectiveCamera,
  size: Size,
  layout: SceneLayout,
  labels: Map<string, HTMLElement>,
  heading: Insets["heading"],
) {
  const half = layout.depth / 2 + 0.25;
  const front = camera.position.z >= 0 ? half : -half;
  const latestIsRight = camera.position.z >= 0;
  const taken: { left: number; right: number; top: number; bottom: number }[] = [];

  for (const element of labels.values()) {
    const { axis, at } = element.dataset;
    const value = Number(at);
    const spot =
      axis === "time"
        ? project(camera, size, value, 0, front * 1.06)
        : axis === "height"
          ? project(camera, size, -WIDTH / 2 - 0.15, value, -front)
          : project(camera, size, WIDTH / 2 + 0.25, 0, value);
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const toRight = (axis === "depth") === latestIsRight;
    const left = axis === "time" ? spot.x - width / 2 : toRight ? spot.x : spot.x - width;
    const top = axis === "time" ? spot.y + 2 : spot.y - height / 2;
    // Only the text itself has to stay clear of other labels, not its padding.
    const box = { left, right: left + width, top: top + 5, bottom: top + height - 5 };
    const clear =
      spot.visible &&
      left > -4 &&
      box.right < size.width + 4 &&
      top > 0 &&
      box.bottom < size.height &&
      !(left < heading.right && top < heading.bottom) &&
      !taken.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
    if (clear) taken.push(box);
    element.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    element.style.visibility = clear ? "visible" : "hidden";
  }
}

function placeCard(
  camera: PerspectiveCamera,
  size: Size,
  layout: SceneLayout,
  spot: Spot | null,
  card: HTMLElement | null,
  marker: HTMLElement | null,
) {
  const ridge = spot && layout.ridges.find(({ row }) => row.stock.symbol === spot.symbol);
  if (!spot || !ridge) {
    if (marker) marker.style.visibility = "hidden";
    return;
  }
  const at = project(camera, size, ...crestOf(layout, ridge, Math.min(spot.index, layout.points - 1)));
  if (marker) {
    marker.style.visibility = at.visible ? "visible" : "hidden";
    marker.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`;
  }
  followWithCard(card, size, at);
}

/** Four or five evenly spaced positions, always including the first and last. */
function timeTicks(points: number): number[] {
  const count = Math.min(points, 5);
  return Array.from({ length: count }, (_, i) => Math.round((i * (points - 1)) / (count - 1)));
}

function Labels({
  frame,
  layout,
  labels,
  selected,
  onSector,
  onSelect,
}: Props & { layout: SceneLayout; labels: Map<string, HTMLElement> }) {
  const register = (id: string) => (element: HTMLElement | null) => {
    if (element) labels.set(id, element);
    return () => void labels.delete(id);
  };
  const base = "absolute top-0 left-0 invisible will-change-transform whitespace-nowrap text-xs";
  const single = layout.sectors.length === 1;
  const lastIndex = layout.points - 1;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="terrain-labels">
      {single
        ? layout.ridges.map(({ row, z }) => (
            <button
              key={row.stock.symbol}
              ref={register(row.stock.symbol)}
              data-axis="depth"
              data-at={z}
              type="button"
              tabIndex={-1}
              aria-hidden
              onClick={() => onSelect(row.stock.symbol)}
              className={cx(
                base,
                "pointer-events-auto rounded px-1.5 py-1 hover:text-accent",
                selected === row.stock.symbol ? "text-accent" : "text-ink",
              )}
            >
              <span className="ticker">{row.stock.symbol}</span>{" "}
              <Move value={row.changes[lastIndex]} />
            </button>
          ))
        : layout.sectors.map(({ id, name, change, z }) => (
            <button
              key={id}
              ref={register(id)}
              data-axis="depth"
              data-at={z}
              type="button"
              tabIndex={-1}
              aria-hidden
              onClick={() => onSector(id)}
              className={cx(base, "pointer-events-auto rounded px-1.5 py-1 text-ink hover:text-accent")}
            >
              <span className="font-medium">{name}</span> <Move value={change} />
            </button>
          ))}
      {timeTicks(layout.points).map((index) => (
        <span
          key={`t${index}`}
          ref={register(`t${index}`)}
          data-axis="time"
          data-at={timeToX(index, layout.points)}
          className={cx(base, "num text-ink-2")}
        >
          {frame.period === "1Y" ? formatMonth(frame.points[index].date) : formatDate(frame.points[index].date, false)}
        </span>
      ))}
      {frame.ticks
        .filter((tick) => layout.toY(tick) <= HEIGHT * 1.01)
        .map((tick) => (
          <span
            key={`h${tick}`}
            ref={register(`h${tick}`)}
            data-axis="height"
            data-at={layout.toY(tick)}
            className={cx(base, "num text-ink-2")}
          >
            {axisLabel(frame, tick)}
          </span>
        ))}
    </div>
  );
}

function Move({ value }: { value: number }) {
  return <span className={cx("num", value >= 0 ? "text-up" : "text-down")}>{formatPercent(value, 1)}</span>;
}

export function axisLabel(frame: TerrainFrame, tick: number): string {
  if (frame.metric === "change") return tick === 0 ? "0%" : formatPercent(tick, Number.isInteger(tick) ? 0 : 1);
  if (frame.metric === "volume") return `${tick}×`;
  return tick === 0 ? "₹0" : `₹${tick} lakh cr`;
}
