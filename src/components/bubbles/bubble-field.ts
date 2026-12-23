import {
  BufferAttribute,
  CircleGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import type { SceneColours } from "../scene/colours";
import { toRgb } from "../scene/to-rgb";
import { steadyDelta } from "../scene/use-steady-frame";
import { SLOT_COUNT, type BubbleLayout } from "./layout";

/** Reads one bubble's place, shared by the bubble, its stem and its shadow. */
const place = /* glsl */ `
  attribute vec4 fromPlace; // centre and radius
  attribute vec4 toPlace;
  attribute vec2 tones;     // from, to
  attribute float slot;
  uniform float progress;
  varying float vTone;
  varying float vDepth;
  flat varying float vSlot;

  vec4 bubble() {
    vSlot = slot;
    vTone = mix(tones.x, tones.y, progress);
    return mix(fromPlace, toPlace, progress);
  }
  void project(vec3 world) {
    vec4 view = viewMatrix * vec4(world, 1.0);
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const paint = /* glsl */ `
  uniform vec3 up;
  uniform vec3 down;
  uniform vec3 low;
  uniform vec3 background;
  uniform vec2 haze;
  uniform float focusSlot;
  uniform float focusAmount;
  varying float vTone;
  varying float vDepth;
  flat varying float vSlot;

  // Small moves stay close to neutral, so crossing zero is a gentle change of colour.
  vec3 body() {
    return mix(low, vTone >= 0.0 ? up : down, 0.2 + 0.8 * pow(abs(vTone), 0.7));
  }
  float faded() {
    float other = focusSlot < 0.0 || abs(vSlot - focusSlot) < 0.5 ? 0.0 : focusAmount;
    return 1.0 - (1.0 - 0.35 * smoothstep(haze.x, haze.y, vDepth)) * (1.0 - 0.62 * other);
  }
`;

const ball = {
  vertexShader: /* glsl */ `
    ${place}
    varying vec3 vNormal;
    varying vec3 vWorld;
    void main() {
      vec4 at = bubble();
      vNormal = position;
      vWorld = at.xyz + position * at.w;
      project(vWorld);
    }
  `,
  fragmentShader: /* glsl */ `
    ${paint}
    uniform vec3 crest;
    varying vec3 vNormal;
    varying vec3 vWorld;
    void main() {
      vec3 normal = normalize(vNormal);
      vec3 eye = normalize(cameraPosition - vWorld);
      vec3 colour = body();
      // Soft light from above left, and a thin bright edge that separates overlapping bubbles.
      float light = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.45, 0.8, 0.45)));
      colour *= 0.6 + 0.5 * light;
      float edge = pow(1.0 - max(dot(normal, eye), 0.0), 3.0);
      colour = mix(colour, mix(body(), crest, 0.45), 0.55 * edge);
      gl_FragColor = vec4(mix(colour, background, faded()), 1.0);
    }
  `,
};

const stem = {
  vertexShader: /* glsl */ `
    ${place}
    void main() {
      vec4 at = bubble();
      project(vec3(at.x, at.y * position.y, at.z));
      // A bubble that is not shown has no stem either.
      if (at.w < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    ${paint}
    void main() {
      gl_FragColor = vec4(mix(body(), background, faded()), 0.8);
    }
  `,
};

const shadow = {
  vertexShader: /* glsl */ `
    ${place}
    varying vec2 vSpot;
    void main() {
      vec4 at = bubble();
      vSpot = position.xy;
      project(vec3(at.x + position.x * at.w, 0.0, at.z + position.y * at.w));
    }
  `,
  fragmentShader: /* glsl */ `
    ${paint}
    varying vec2 vSpot;
    void main() {
      float across = length(vSpot);
      float line = smoothstep(0.9, 0.95, across);
      gl_FragColor = vec4(body(), mix(0.13, 0.5, line) * (1.0 - faded()));
    }
  `,
};

/** All bubbles in three instanced draw calls, moving between layouts on the GPU. */
export class BubbleField {
  readonly group = new Group();
  private readonly from = new Float32Array(SLOT_COUNT * 4);
  private readonly to = new Float32Array(SLOT_COUNT * 4);
  private readonly tones = new Float32Array(SLOT_COUNT * 2);
  private readonly attributes: Record<"fromPlace" | "toPlace" | "tones" | "slot", InstancedBufferAttribute>;
  private readonly uniforms = {
    progress: { value: 1 },
    up: { value: new Vector3() },
    down: { value: new Vector3() },
    low: { value: new Vector3() },
    crest: { value: new Vector3() },
    background: { value: new Vector3() },
    haze: { value: [10, 60] },
    focusSlot: { value: -1 },
    focusAmount: { value: 0 },
  };
  private readonly parts: (Mesh | LineSegments)[];
  private time = 1;
  private placed = false;
  private moving = false;
  private focusTarget = 0;

  constructor() {
    this.attributes = {
      fromPlace: new InstancedBufferAttribute(this.from, 4),
      toPlace: new InstancedBufferAttribute(this.to, 4),
      tones: new InstancedBufferAttribute(this.tones, 2),
      slot: new InstancedBufferAttribute(Float32Array.from({ length: SLOT_COUNT }, (_, i) => i), 1),
    };
    const flat = { transparent: true, depthWrite: false };
    const line = new InstancedBufferGeometry();
    line.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 0]), 3));
    this.parts = [
      new Mesh(this.repeat(new SphereGeometry(1, 48, 32)), new ShaderMaterial({ ...ball, uniforms: this.uniforms })),
      new LineSegments(this.repeat(line), new ShaderMaterial({ ...stem, ...flat, uniforms: this.uniforms })),
      new Mesh(
        this.repeat(new CircleGeometry(1, 48)),
        new ShaderMaterial({ ...shadow, ...flat, side: 2, uniforms: this.uniforms }),
      ),
    ];
    for (const part of this.parts) {
      // Places live in the shader, so three.js cannot know the real bounds.
      part.frustumCulled = false;
      this.group.add(part);
    }
  }

  setColours(colours: SceneColours) {
    for (const name of ["up", "down", "low", "crest", "background"] as const) {
      this.uniforms[name].value.copy(toRgb(colours[name]));
    }
  }

  /** Moves every bubble to a new layout. Bubbles that left the view shrink away where they are. */
  show(layout: BubbleLayout, animate: boolean) {
    // Continue from what is on screen now, also when an animation is interrupted.
    const t = ease(this.time);
    for (let i = 0; i < this.from.length; i += 1) this.from[i] += (this.to[i] - this.from[i]) * t;
    for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
      this.tones[slot * 2] += (this.tones[slot * 2 + 1] - this.tones[slot * 2]) * t;
      this.to[slot * 4 + 3] = 0;
    }
    for (const { slot, x, y, z, r, tone } of layout.bubbles) {
      this.to.set([x, y, z, r], slot * 4);
      this.tones[slot * 2 + 1] = tone;
      // A bubble that was not visible grows in its new place, on the 0% level.
      if (this.from[slot * 4 + 3] < 0.01) this.from.set([x, this.placed ? y : 0, z, 0], slot * 4);
    }
    this.placed = true;
    for (const attribute of Object.values(this.attributes)) attribute.needsUpdate = true;
    this.time = animate ? 0 : 1;
    this.uniforms.progress.value = this.time;
  }

  focus(slot: number | null) {
    if (slot !== null) this.uniforms.focusSlot.value = slot;
    this.focusTarget = slot === null ? 0 : 1;
  }

  setHaze(near: number, far: number) {
    this.uniforms.haze.value = [near, far];
  }

  /** Advances animations. Returns true while another frame is needed. */
  step(elapsed: number, animate: boolean): boolean {
    const seconds = steadyDelta(elapsed, this.moving);
    const { progress, focusAmount } = this.uniforms;
    if (this.time < 1) {
      this.time = animate ? Math.min(1, this.time + seconds / 0.9) : 1;
      progress.value = ease(this.time);
    }
    const gap = this.focusTarget - focusAmount.value;
    if (gap !== 0) focusAmount.value += animate ? Math.sign(gap) * Math.min(Math.abs(gap), seconds / 0.16) : gap;
    this.moving = this.time < 1 || focusAmount.value !== this.focusTarget;
    return this.moving;
  }

  dispose() {
    for (const { geometry, material } of this.parts) {
      geometry.dispose();
      (material as ShaderMaterial).dispose();
    }
  }

  private repeat(shape: BufferGeometry): InstancedBufferGeometry {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", shape.getAttribute("position"));
    geometry.setIndex(shape.getIndex());
    for (const [name, attribute] of Object.entries(this.attributes)) geometry.setAttribute(name, attribute);
    geometry.instanceCount = SLOT_COUNT;
    return geometry;
  }
}

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
