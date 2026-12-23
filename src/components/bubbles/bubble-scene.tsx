"use client";

import type { CameraControlsImpl } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { cx } from "@/lib/cx";
import { formatPercent } from "@/lib/format";
import type { BubbleFrame } from "@/lib/market/bubbles";
import type { SectorId } from "@/lib/market/types";
import { fitView, FOV, type CameraPose, type Insets } from "../scene/camera";
import { CameraRig } from "../scene/camera-rig";
import type { SceneColours } from "../scene/colours";
import { toRgb } from "../scene/to-rgb";
import { useScenePointer } from "../scene/use-scene-pointer";
import type { SceneProps } from "../scene/use-stage";
import { followWithCard, project, useSteadyFrame, type Size } from "../scene/use-steady-frame";
import { Change } from "../ui/change";
import { BubbleField } from "./bubble-field";
import { bubbleOutline, scaleSpot, viewAngle } from "./camera";
import { buildGuides, type Guides } from "./guides";
import { layoutBubbles, pickBubble, type BubbleLayout } from "./layout";
import type { Spot } from "./types";

interface Props extends SceneProps<Spot> {
  frame: BubbleFrame;
  wide: boolean;
  onSector: (sector: SectorId) => void;
}

/** How far beside a small bubble a click still counts, in pixels. */
const REACH = 14;
const PER_PIXEL = 2 * Math.tan(MathUtils.degToRad(FOV / 2));

export default function BubbleScene(props: Props) {
  const { frame, wide, onReady } = props;
  const layout = useMemo(() => layoutBubbles(frame, wide ? 4 : 3), [frame, wide]);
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
        camera={{ fov: FOV, near: 0.5, far: 200, position: [8, 14, 26] }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        onCreated={onReady}
        aria-hidden
      >
        <Stage {...props} layout={layout} labels={labels} onSlow={() => setDpr(1)} />
      </Canvas>
      <Labels {...props} layout={layout} labels={labels} />
    </>
  );
}

type StageProps = Props & { layout: BubbleLayout; labels: Map<string, HTMLElement>; onSlow: () => void };

function Stage(props: StageProps) {
  const { layout, frame, colours, spot, selected, animate, insets, panMode, ref } = props;
  const controls = useRef<CameraControlsImpl>(null);
  const invalidate = useThree((state) => state.invalidate);
  const size = useThree((state) => state.size);

  const [field] = useState(() => new BubbleField());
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

  const guides = useMemo(() => buildGuides(layout, frame.ticks), [layout, frame.ticks]);
  useEffect(() => {
    guides.setColour(colours.grid);
    invalidate();
    return () => guides.dispose();
  }, [guides, colours.grid, invalidate]);

  const slot = find(layout, spot?.symbol)?.slot ?? null;
  useEffect(() => {
    field.focus(slot);
    invalidate();
  }, [field, slot, invalidate]);

  // The resting view depends on what is shown and how much room there is.
  const home = useMemo(() => {
    const angle = viewAngle(size.width < 640);
    return fitView(bubbleOutline(layout, frame.ticks, angle.azimuth), { ...size, insets, angle });
  }, [layout, frame.ticks, size, insets]);
  useEffect(() => {
    field.setHaze(home.distance * 0.9, home.distance * 1.5);
    invalidate();
  }, [field, home, invalidate]);

  // A chosen bubble is seen from the front, close enough to fill a good part of the view.
  const close = useMemo((): CameraPose | null => {
    const chosen = find(layout, selected);
    if (!chosen) return null;
    const { x, y, z, r } = chosen;
    const reach = Math.max(home.distance * 0.3, r * 7);
    // On small screens the card covers the lower part, so the bubble moves up.
    const drop = size.width < 768 ? reach * 0.13 : 0;
    return {
      position: new Vector3(x + reach * 0.26, y + reach * 0.36 - drop, z + reach * 0.9),
      target: new Vector3(x, y - drop, z),
    };
  }, [home, selected, layout, size.width]);

  return (
    <>
      <primitive object={field.group} />
      <primitive object={guides.group} />
      <CameraRig ref={ref} controls={controls} home={home} close={close} animate={animate} panMode={panMode} />
      <Pointer {...props} controls={controls} />
      <Ticker {...props} field={field} guides={guides} />
    </>
  );
}

const find = (layout: BubbleLayout, symbol: string | null | undefined) =>
  symbol ? layout.bubbles.find(({ bubble }) => bubble.stock.symbol === symbol) : undefined;

/** Works from the same numbers that are drawn instead of three.js raycasting. */
function Pointer({ layout, controls, ...rest }: StageProps & { controls: RefObject<CameraControlsImpl | null> }) {
  const { expanded, onPoint, onPick, onClear, onPlainWheel } = rest;
  const height = useThree((state) => state.size.height);
  useScenePointer<Spot>(controls, {
    pick: ({ origin, direction }) => {
      const placed = pickBubble(layout, origin, direction, (REACH * PER_PIXEL) / height);
      return placed && { symbol: placed.bubble.stock.symbol };
    },
    expanded,
    onPoint,
    onPick,
    onClear,
    onPlainWheel,
  });
  return null;
}

/** Draws the scene and keeps the HTML labels and the card attached to it. */
function Ticker({
  field,
  guides,
  layout,
  labels,
  spot,
  animate,
  insets,
  card,
  onSlow,
}: StageProps & { field: BubbleField; guides: Guides }) {
  useSteadyFrame(({ camera, size, invalidate }, seconds) => {
    if (field.step(seconds, animate)) invalidate();
    const view = camera as PerspectiveCamera;
    const { x, z } = scaleSpot(layout, azimuthOf(view));
    guides.standAt(x, z);
    const bubbles = projectBubbles(view, size, layout);
    placeLabels(view, size, layout, labels, bubbles, insets.heading);
    const shown = spot && bubbles.get(spot.symbol);
    if (shown) followWithCard(card.current, size, shown, shown.r + 16);
  }, onSlow);
  return null;
}

/** The camera's direction around the scene, whatever point it looks at. */
const forward = new Vector3();
function azimuthOf(camera: PerspectiveCamera): number {
  camera.getWorldDirection(forward);
  return Math.atan2(-forward.x, -forward.z);
}

type Seen = { x: number; y: number; r: number; depth: number; visible: boolean };

function projectBubbles(camera: PerspectiveCamera, size: Size, layout: BubbleLayout): Map<string, Seen> {
  camera.getWorldDirection(forward);
  const seen = new Map<string, Seen>();
  for (const { x, y, z, r, bubble } of layout.bubbles) {
    const { x: eyeX, y: eyeY, z: eyeZ } = camera.position;
    const depth = (x - eyeX) * forward.x + (y - eyeY) * forward.y + (z - eyeZ) * forward.z;
    seen.set(bubble.stock.symbol, {
      ...project(camera, size, x, y, z),
      r: (r * size.height) / (PER_PIXEL * Math.max(depth, 0.1)),
      depth,
    });
  }
  return seen;
}

type Box = { left: number; right: number; top: number; bottom: number };
const overlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function placeLabels(
  camera: PerspectiveCamera,
  size: Size,
  layout: BubbleLayout,
  labels: Map<string, HTMLElement>,
  bubbles: Map<string, Seen>,
  heading: Insets["heading"],
) {
  const azimuth = azimuthOf(camera);
  const scale = scaleSpot(layout, azimuth);
  const taken: Box[] = [];

  // In the order they were added: sectors first, then the scale, then the names on the bubbles.
  for (const element of labels.values()) {
    const { kind, at } = element.dataset;
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    let left = 0;
    let top = 0;
    let room = true;
    if (kind === "sector") {
      // Just below the ring, on the side nearest the camera.
      const sector = layout.sectors.find(({ id }) => id === at)!;
      const front = project(
        camera,
        size,
        sector.x + Math.sin(azimuth) * sector.r,
        0,
        sector.z + Math.cos(azimuth) * sector.r,
      );
      left = front.x - width / 2;
      top = front.y - 3;
      room = front.visible;
    } else if (kind === "height") {
      const mark = project(camera, size, scale.x, layout.toY(Number(at)), scale.z);
      left = mark.x - width - 14;
      top = mark.y - height / 2;
      room = mark.visible;
    } else {
      const bubble = bubbles.get(at!)!;
      left = bubble.x - width / 2;
      top = bubble.y - height / 2;
      room = bubble.visible && width < bubble.r * 1.8 && !isCovered(bubble, bubbles, width / 2);
    }
    // Only the text itself has to stay clear of other labels, not its padding.
    const box = { left, right: left + width, top: top + 4, bottom: top + height - 4 };
    if (kind === "sector") {
      // Every sector needs its name, so on a small screen it moves down past one that is in the way.
      for (const other of taken) {
        if (!overlap(box, other)) continue;
        const shift = other.bottom - box.top + 1;
        if (shift > height) continue;
        top += shift;
        box.top += shift;
        box.bottom += shift;
      }
    }
    const clear =
      room &&
      left > -4 &&
      box.right < size.width + 4 &&
      top > 0 &&
      box.bottom < size.height &&
      !(left < heading.right && top < heading.bottom) &&
      !taken.some((other) => overlap(box, other));
    if (clear) taken.push(box);
    element.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    element.style.visibility = clear ? "visible" : "hidden";
  }
}

/** Whether a nearer bubble hides the middle of this one, where its name would go. */
function isCovered(bubble: Seen, all: Map<string, Seen>, half: number): boolean {
  for (const other of all.values()) {
    if (other.depth < bubble.depth && Math.hypot(other.x - bubble.x, other.y - bubble.y) < other.r + half) return true;
  }
  return false;
}

function Labels({
  frame,
  layout,
  labels,
  colours,
  spot,
  onSector,
}: Props & { layout: BubbleLayout; labels: Map<string, HTMLElement> }) {
  const register = (id: string) => (element: HTMLElement | null) => {
    if (element) labels.set(id, element);
    return () => void labels.delete(id);
  };
  const base = "absolute top-0 left-0 invisible will-change-transform whitespace-nowrap";
  // With one sector on show there is room for the numbers too.
  const single = layout.sectors.length === 1;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="bubble-labels">
      {!single &&
        layout.sectors.map(({ id, name, change }) => (
          <button
            key={id}
            ref={register(id)}
            data-kind="sector"
            data-at={id}
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => onSector(id)}
            className={cx(
              base,
              "pointer-events-auto rounded-control bg-bg/80 px-1 py-1 text-xs font-medium text-ink hover:text-accent md:px-2",
            )}
          >
            {name} <Change value={change} digits={1} className="font-normal" />
          </button>
        ))}
      {frame.ticks.map((tick) => (
        <span key={tick} ref={register(`height ${tick}`)} data-kind="height" data-at={tick} className={cx(base, "num text-xs text-ink-2")}>
          {tick === 0 ? "0%" : formatPercent(tick, Number.isInteger(tick) ? 0 : 1)}
        </span>
      ))}
      {layout.bubbles.map(({ bubble, tone }) => (
        <span
          key={bubble.stock.symbol}
          ref={register(`stock ${bubble.stock.symbol}`)}
          data-kind="stock"
          data-at={bubble.stock.symbol}
          className={cx(
            base,
            "text-center leading-tight transition-opacity duration-150",
            single ? "text-sm" : "text-xs",
            // The other bubbles fade towards the background, where these names could not be read.
            spot && spot.symbol !== bubble.stock.symbol && "opacity-0",
          )}
          style={{ color: inkOn(colours, tone) }}
        >
          <span className="ticker">{bubble.stock.symbol}</span>
          {single && <span className="num block">{formatPercent(bubble.change, 1)}</span>}
        </span>
      ))}
    </div>
  );
}

const DARK = "#0b1422";
const LIGHT = "#f4f8ff";

/** Dark or light text, whichever reads better on a bubble of this tone. */
function inkOn(colours: SceneColours, tone: number): string {
  const body = toRgb(colours.low).lerp(toRgb(tone >= 0 ? colours.up : colours.down), 0.2 + 0.8 * Math.abs(tone) ** 0.7);
  const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear(body.x) + 0.7152 * linear(body.y) + 0.0722 * linear(body.z);
  // Shading makes most of a bubble darker than its own colour, so light text gets the benefit of the doubt.
  return luminance > 0.23 ? DARK : LIGHT;
}
