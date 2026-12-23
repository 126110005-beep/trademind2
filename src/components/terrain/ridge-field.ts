import {
  BufferAttribute,
  DataTexture,
  DoubleSide,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  RGFormat,
  ShaderMaterial,
  Vector3,
} from "three";
import { SLOT_COUNT, timeToX, type SceneLayout } from "./layout";

/** Enough for six months of daily closes, the longest daily view. */
const COLUMNS = 136;
/** One texture row per stock, plus a final row that holds each column's x position. */
const X_ROW = SLOT_COUNT;
const CELLS = COLUMNS * (SLOT_COUNT + 1);

const vertexShader = /* glsl */ `
  attribute vec3 corner;   // column, side (-1 back, 1 front), top (0 or 1)
  attribute float slot;
  attribute vec2 fromPlace; // z, half thickness
  attribute vec2 toPlace;
  uniform sampler2D fromData;
  uniform sampler2D toData;
  uniform float progress;
  varying vec3 vWorld;
  varying float vTop;
  varying float vTone;
  varying float vDepth;
  flat varying float vSlot;

  vec2 cell(int column, int row) {
    return mix(texelFetch(fromData, ivec2(column, row), 0).rg, texelFetch(toData, ivec2(column, row), 0).rg, progress);
  }

  void main() {
    int column = int(corner.x);
    vec2 value = cell(column, int(slot));
    vec2 place = mix(fromPlace, toPlace, progress);
    vWorld = vec3(cell(column, ${X_ROW}).r, corner.z * value.r, place.x + corner.y * place.y);
    vTop = value.r;
    vTone = value.g;
    vSlot = slot;
    vec4 view = viewMatrix * vec4(vWorld, 1.0);
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 up;
  uniform vec3 down;
  uniform vec3 low;
  uniform vec3 crest;
  uniform vec3 background;
  uniform vec2 haze;
  uniform float focusSlot;
  uniform float focusAmount;
  varying vec3 vWorld;
  varying float vTop;
  varying float vTone;
  varying float vDepth;
  flat varying float vSlot;

  void main() {
    vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (dot(normal, cameraPosition - vWorld) < 0.0) normal = -normal;

    // Small moves stay close to neutral, so crossing zero is a gentle change of colour.
    float strength = 0.16 + 0.84 * pow(abs(vTone), 0.6);
    vec3 body = mix(low, vTone >= 0.0 ? up : down, strength);

    // Walls fade towards the floor, which keeps overlapping ridges apart.
    float rise = clamp(vWorld.y / (abs(vTop) < 1e-4 ? 1e-4 : vTop), 0.0, 1.0);
    float wall = 1.0 - abs(normal.y);
    vec3 colour = mix(body, mix(low, body, 0.25 + 0.75 * rise), wall);

    float light = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.35, 0.85, 0.4)));
    colour *= 0.62 + 0.5 * light;

    // A thin line along the crest makes the price path readable from any distance.
    float line = abs(vTop - vWorld.y) / max(fwidth(vWorld.y), 1e-5);
    colour = mix(colour, mix(body, crest, 0.55), (1.0 - smoothstep(0.7, 1.7, line)) * smoothstep(0.55, 0.9, wall));

    colour = mix(colour, background, 0.5 * smoothstep(haze.x, haze.y, vDepth));
    float dimmed = focusSlot < 0.0 || abs(vSlot - focusSlot) < 0.5 ? 0.0 : focusAmount;
    colour = mix(colour, background, 0.6 * dimmed);
    gl_FragColor = vec4(colour, 1.0);
  }
`;

export interface SceneColours {
  up: string;
  down: string;
  low: string;
  crest: string;
  grid: string;
  background: string;
}

interface Pose {
  data: Float32Array;
  place: Float32Array;
}

const emptyPose = (): Pose => ({ data: new Float32Array(CELLS * 2), place: new Float32Array(SLOT_COUNT * 2) });

function dataTexture(array: Float32Array): DataTexture {
  const texture = new DataTexture(array, COLUMNS, SLOT_COUNT + 1, RGFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  return texture;
}

/** Colours are blended in display space, so hex values go to the shader unconverted. */
export function toRgb(hex: string): Vector3 {
  const value = parseInt(hex.trim().slice(1), 16);
  return new Vector3((value >> 16) & 255, (value >> 8) & 255, value & 255).divideScalar(255);
}

/**
 * Frames are only drawn when something changes, so the first one after a pause reports the whole
 * pause as elapsed time. Later frames use the real time, so slow devices finish on schedule too.
 */
export const steadyDelta = (seconds: number, moving: boolean) => Math.min(seconds, moving ? 0.25 : 1 / 60);

/** All ridges in one instanced draw call, morphing between poses on the GPU. */
export class RidgeField {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from = emptyPose();
  private readonly to = emptyPose();
  private readonly fromTexture = dataTexture(this.from.data);
  private readonly toTexture = dataTexture(this.to.data);
  private readonly fromPlace: InstancedBufferAttribute;
  private readonly toPlace: InstancedBufferAttribute;
  private time = 1;
  private placed = false;
  private moving = false;
  private focusTarget = 0;

  constructor() {
    const geometry = buildRidge();
    geometry.instanceCount = SLOT_COUNT;
    geometry.setAttribute(
      "slot",
      new InstancedBufferAttribute(Float32Array.from({ length: SLOT_COUNT }, (_, i) => i), 1),
    );
    this.fromPlace = new InstancedBufferAttribute(this.from.place, 2);
    this.toPlace = new InstancedBufferAttribute(this.to.place, 2);
    geometry.setAttribute("fromPlace", this.fromPlace);
    geometry.setAttribute("toPlace", this.toPlace);

    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      side: DoubleSide,
      uniforms: {
        fromData: { value: this.fromTexture },
        toData: { value: this.toTexture },
        progress: { value: 1 },
        up: { value: new Vector3() },
        down: { value: new Vector3() },
        low: { value: new Vector3() },
        crest: { value: new Vector3() },
        background: { value: new Vector3() },
        haze: { value: [10, 60] },
        focusSlot: { value: -1 },
        focusAmount: { value: 0 },
      },
    });
    this.mesh = new Mesh(geometry, material);
    // Heights live in the shader, so three.js cannot know the real bounds.
    this.mesh.frustumCulled = false;
  }

  setColours(colours: SceneColours) {
    const { uniforms } = this.mesh.material;
    for (const name of ["up", "down", "low", "crest", "background"] as const) {
      uniforms[name].value.copy(toRgb(colours[name]));
    }
  }

  /** Moves every ridge to a new layout. Ridges that left the view sink and thin out. */
  show(layout: SceneLayout, animate: boolean) {
    this.freeze();
    const { data, place } = this.to;
    for (let column = 0; column < COLUMNS; column += 1) {
      // Spare columns sit on the last point, where they are invisible.
      const index = Math.min(column, layout.points - 1);
      data[(X_ROW * COLUMNS + column) * 2] = timeToX(index, layout.points);
    }
    const visible = new Set<number>();
    for (const { slot, z, half, row } of layout.ridges) {
      visible.add(slot);
      place[slot * 2] = z;
      place[slot * 2 + 1] = half;
      for (let column = 0; column < COLUMNS; column += 1) {
        const index = Math.min(column, layout.points - 1);
        const cell = (slot * COLUMNS + column) * 2;
        data[cell] = layout.toY(row.heights[index]);
        data[cell + 1] = row.tones[index];
      }
    }
    for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
      if (visible.has(slot)) continue;
      place[slot * 2 + 1] = 0;
      for (let column = 0; column < COLUMNS; column += 1) data[(slot * COLUMNS + column) * 2] = 0;
    }
    if (!this.placed) {
      // First appearance: ridges rise from the floor in their final places.
      this.from.data.set(data);
      this.from.place.set(place);
      for (let i = 0; i < X_ROW * COLUMNS; i += 1) this.from.data[i * 2] = 0;
      this.placed = true;
    }
    this.toTexture.needsUpdate = true;
    this.fromTexture.needsUpdate = true;
    this.toPlace.needsUpdate = true;
    this.fromPlace.needsUpdate = true;
    this.time = animate ? 0 : 1;
    this.mesh.material.uniforms.progress.value = this.time;
  }

  focus(slot: number | null) {
    if (slot !== null) this.mesh.material.uniforms.focusSlot.value = slot;
    this.focusTarget = slot === null ? 0 : 1;
  }

  setHaze(near: number, far: number) {
    this.mesh.material.uniforms.haze.value = [near, far];
  }

  /** Advances animations. Returns true while another frame is needed. */
  step(elapsed: number, animate: boolean): boolean {
    const seconds = steadyDelta(elapsed, this.moving);
    const { uniforms } = this.mesh.material;
    if (this.time < 1) {
      this.time = animate ? Math.min(1, this.time + seconds / 0.9) : 1;
      uniforms.progress.value = ease(this.time);
    }
    const gap = this.focusTarget - uniforms.focusAmount.value;
    if (gap !== 0) {
      const move = animate ? Math.sign(gap) * Math.min(Math.abs(gap), seconds / 0.16) : gap;
      uniforms.focusAmount.value += move;
    }
    this.moving = this.time < 1 || uniforms.focusAmount.value !== this.focusTarget;
    return this.moving;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.fromTexture.dispose();
    this.toTexture.dispose();
  }

  /** Captures the pose on screen now, so an interrupted animation continues from where it is. */
  private freeze() {
    const t = ease(this.time);
    for (const key of ["data", "place"] as const) {
      const from = this.from[key];
      const to = this.to[key];
      for (let i = 0; i < from.length; i += 1) from[i] += (to[i] - from[i]) * t;
    }
  }
}

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** A long box, open at nothing: front, back, top and base strips plus two end caps. */
function buildRidge(): InstancedBufferGeometry {
  const corners: number[] = [];
  const indices: number[] = [];
  const strip = (a: [number, number], b: [number, number]) => {
    const start = corners.length / 3;
    for (let column = 0; column < COLUMNS; column += 1) corners.push(column, ...a, column, ...b);
    for (let column = 0; column < COLUMNS - 1; column += 1) {
      const i = start + column * 2;
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
  };
  strip([1, 0], [1, 1]);
  strip([-1, 0], [-1, 1]);
  strip([1, 1], [-1, 1]);
  strip([1, 0], [-1, 0]);
  for (const column of [0, COLUMNS - 1]) {
    const i = corners.length / 3;
    corners.push(column, 1, 0, column, 1, 1, column, -1, 0, column, -1, 1);
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("corner", new BufferAttribute(new Float32Array(corners), 3));
  geometry.setIndex(indices);
  return geometry;
}
