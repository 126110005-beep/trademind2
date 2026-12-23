"use client";

import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import { formatDate, formatMonth, formatPercent } from "@/lib/format";
import type { SectorId } from "@/lib/market/types";
import type { TerrainFrame } from "@/lib/market/terrain";
import { cx } from "@/lib/cx";
import { frameTerrain, type Insets } from "./camera";
import { buildGuides } from "./guides";
import { crestOf, HEIGHT, layoutScene, pickRidge, timeToX, WIDTH, type SceneLayout } from "./layout";
import { RidgeField, steadyDelta, type SceneColours } from "./ridge-field";
import type { Spot } from "./types";

const FOV = 30;
const TILT_SPEED = 0.6;
const { ACTION } = CameraControlsImpl;

class SteadyControls extends CameraControlsImpl {
  private moving = false;
  update(seconds: number) {
    this.moving = super.update(steadyDelta(seconds, this.moving));
    return this.moving;
  }
}

export interface TerrainHandle {
  rotate(degrees: number): void;
  zoom(direction: 1 | -1): void;
  reset(): void;
}

interface Props {
  ref: Ref<TerrainHandle>;
  frame: TerrainFrame;
  colours: SceneColours;
  insets: Insets;
  /** The stock under the pointer or keyboard cursor. */
  spot: Spot | null;
  /** The stock the camera should move to, if any. */
  selected: string | null;
  animate: boolean;
  /** Dragging moves the view instead of turning it. */
  panMode: boolean;
  /** Fills the window, so scrolling and vertical swipes can belong to the scene. */
  expanded: boolean;
  card: RefObject<HTMLElement | null>;
  marker: RefObject<HTMLElement | null>;
  onPoint: (spot: Spot | null) => void;
  onPick: (spot: Spot, pointer: string) => void;
  /** Clicked beside the ridges. */
  onClear: () => void;
  onSector: (sector: SectorId) => void;
  onSelect: (symbol: string) => void;
  onReady: () => void;
  /** Plain scrolling over the terrain scrolls the page; this lets the parent explain how to zoom. */
  onPlainWheel: () => void;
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
  const canvas = useThree((state) => state.gl.domElement);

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
    () =>
      frameTerrain(layout, frame.ticks, {
        ...size,
        fov: FOV,
        insets,
      }),
    [layout, frame.ticks, size, insets],
  );

  const goHome = (smooth: boolean) => {
    const { position: p, target: t } = home;
    void controls.current?.setLookAt(p.x, p.y, p.z, t.x, t.y, t.z, smooth);
    field.setHaze(home.distance * 0.85, home.distance * 1.6);
    invalidate();
  };
  const placed = useRef(false);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    rig.minDistance = home.distance * 0.18;
    rig.maxDistance = home.distance * 1.7;
    const ridge = selected ? layout.ridges.find(({ row }) => row.stock.symbol === selected) : undefined;
    if (!ridge) {
      goHome(placed.current && animateRef.current);
      placed.current = true;
      return;
    }
    // Glide to the ridge's recent end, seen from the front and a little above.
    const [x, y, z] = crestOf(layout, ridge, Math.round((layout.points - 1) * 0.72));
    const reach = home.distance * 0.42;
    // On small screens the card covers the lower part, so the ridge moves up.
    const drop = size.width < 768 ? reach * 0.17 : 0;
    const aim = y * 0.6 - drop;
    void rig.setLookAt(x + reach * 0.34, y + reach * 0.42 - drop, z + reach * 0.86, x, aim, z, animateRef.current);
    invalidate();
    // goHome only reads values that are already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home, selected, layout, size.width, invalidate]);

  useEffect(() => {
    const rig = controls.current;
    if (!rig) return;
    rig.mouseButtons.left = panMode ? ACTION.TRUCK : ACTION.ROTATE;
    rig.mouseButtons.right = panMode ? ACTION.ROTATE : ACTION.TRUCK;
    rig.touches.one = panMode ? ACTION.TOUCH_TRUCK : ACTION.TOUCH_ROTATE;
    rig.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
    rig.touches.three = ACTION.TOUCH_TRUCK;
  }, [panMode]);

  useImperativeHandle(
    ref,
    () => ({
      rotate: (degrees) => {
        void controls.current?.rotate((degrees * Math.PI) / 180, 0, animateRef.current);
        invalidate();
      },
      zoom: (direction) => {
        const rig = controls.current;
        if (!rig) return;
        void rig.dollyTo(rig.distance * (direction > 0 ? 0.76 : 1.32), animateRef.current);
        invalidate();
      },
      reset: () => goHome(animateRef.current),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [home, invalidate],
  );

  return (
    <>
      <primitive object={field.mesh} />
      <primitive object={guides.group} />
      <CameraControls
        ref={controls}
        impl={SteadyControls}
        domElement={canvas}
        makeDefault
        smoothTime={0.28}
        draggingSmoothTime={0.07}
        minPolarAngle={0.12}
        maxPolarAngle={1.5}
        azimuthRotateSpeed={0.7}
        polarRotateSpeed={TILT_SPEED}
        dollySpeed={0.6}
      />
      <Pointer {...props} controls={controls} />
      <Ticker {...props} field={field} guides={guides} />
    </>
  );
}

/** Hover, click and tap. Uses the drawn heights directly instead of three.js raycasting. */
function Pointer({
  layout,
  expanded,
  controls,
  onPoint,
  onPick,
  onClear,
  onPlainWheel,
}: StageProps & { controls: RefObject<CameraControlsImpl | null> }) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const latest = useRef({ layout, expanded, onPoint, onPick, onClear, onPlainWheel });
  useEffect(() => {
    latest.current = { layout, expanded, onPoint, onPick, onClear, onPlainWheel };
  });

  useEffect(() => {
    const raycaster = new Raycaster();
    let pressed: { x: number; y: number; type: string } | null = null;
    let queued = 0;

    const pick = (event: MouseEvent): Spot | null => {
      const box = canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = 1 - ((event.clientY - box.top) / box.height) * 2;
      raycaster.setFromCamera(new Vector2(x, y), camera);
      const hit = pickRidge(latest.current.layout, raycaster.ray.origin, raycaster.ray.direction);
      return hit && { symbol: hit.ridge.row.stock.symbol, index: hit.index };
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons !== 0) return;
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(() => {
        const spot = pick(event);
        canvas.style.cursor = spot ? "pointer" : "grab";
        latest.current.onPoint(spot);
      });
    };
    const onLeave = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      cancelAnimationFrame(queued);
      latest.current.onPoint(null);
    };
    const onDown = (event: PointerEvent) => {
      // A vertical swipe inside the page is for scrolling, so it must not tilt the terrain as well.
      const swipe = event.pointerType === "touch" && !latest.current.expanded;
      if (controls.current) controls.current.polarRotateSpeed = swipe ? 0 : TILT_SPEED;
      pressed = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, type: event.pointerType } : null;
    };
    // Not "pointerup": the card can appear under the finger, and the click that follows would open its link.
    const onClick = (event: MouseEvent) => {
      const start = pressed;
      pressed = null;
      if (!start) return;
      // More than a few pixels is a drag, not a click.
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
      const spot = pick(event);
      if (spot) latest.current.onPick(spot, start.type);
      else latest.current.onClear();
    };
    const onWheel = (event: WheelEvent) => {
      const rig = controls.current;
      if (!rig) return;
      const zooms = latest.current.expanded || event.ctrlKey || event.metaKey;
      rig.mouseButtons.wheel = zooms ? ACTION.DOLLY : ACTION.NONE;
      if (!zooms) latest.current.onPlainWheel();
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown, { capture: true });
    canvas.addEventListener("click", onClick);
    // Runs before the camera controls see the event.
    canvas.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(queued);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown, { capture: true });
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [camera, canvas, controls]);

  return null;
}

/**
 * Draws the scene and keeps the HTML labels attached to it. A frame is only sent once the GPU has
 * finished the last one. Otherwise a slow GPU builds up a queue, which shows as input lag and as a
 * freeze when the page is left.
 */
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
  const slowFrames = useRef(0);
  const inFlight = useRef<{ fence: WebGLSync; since: number } | null>(null);
  const waited = useRef(0);

  useFrame(({ gl, scene, camera, size, invalidate }, delta) => {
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

    if (field.step(seconds, animate)) invalidate();
    guides.faceCamera(camera.position.z);

    // Consecutive slow frames mean the device is struggling, so draw fewer pixels.
    if (seconds > 0.034 && seconds < 0.6) slowFrames.current += 1;
    else slowFrames.current = Math.max(0, slowFrames.current - 1);
    if (slowFrames.current === 25) onSlow();

    placeLabels(camera as PerspectiveCamera, size, layout, labels, insets.heading);
    placeCard(camera as PerspectiveCamera, size, layout, spot, card.current, marker.current);

    gl.render(scene, camera);
    const fence = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (fence) inFlight.current = { fence, since: performance.now() };
    context.flush();
    // A priority above zero hands drawing over from React Three Fiber to this function.
  }, 1);
  return null;
}

type Size = { width: number; height: number };
const point = new Vector3();

function project(camera: PerspectiveCamera, size: Size, x: number, y: number, z: number) {
  point.set(x, y, z).project(camera);
  return { x: ((point.x + 1) / 2) * size.width, y: ((1 - point.y) / 2) * size.height, visible: point.z < 1 };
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
  // Below 768px the card is docked with CSS instead.
  if (!card || size.width < 768) return;
  const { offsetWidth: width, offsetHeight: height } = card;
  const left = at.x + 24 + width < size.width - 72 ? at.x + 24 : at.x - 24 - width;
  const top = Math.min(Math.max(at.y - height - 16, 12), size.height - height - 12);
  card.style.transform = `translate3d(${Math.round(Math.max(left, 12))}px, ${Math.round(top)}px, 0)`;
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
