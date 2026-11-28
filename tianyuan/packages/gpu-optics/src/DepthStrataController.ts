/**
 * Round 11 — five-strata optical depth controller.
 *
 * Owns the *single* source of truth for layer depths, parallax coefficients,
 * focus/aperture, wind conversion and MMIO decoding. Every shader reads the same
 * `DepthStrataParams`; no shader may carry its own copy of a depth constant.
 *
 * The pure functions below are validated by `tests/unit/round11.test.ts`. GPU
 * resources (noise atlas, paper bake, uniform buffer) are created lazily by
 * `attachGpu` and released by `dispose` against the shared VRAM ledger.
 */

import { MMIO, q8_8ToFloat } from "@tianyuan/shared-abi";
import { bakeNoiseAtlas, type NoiseAtlas } from "./TileableNoise.ts";
import { bakeXuanPaper, type XuanPaper } from "./XuanPaperGenerator.ts";

export type StrataLayerId = "S0" | "S1" | "S2" | "S3" | "S4";

export interface DepthStrataLayer {
  readonly id: StrataLayerId;
  /** Optical scene units (NOT metric SI); larger = farther. */
  readonly depth: number;
  /** Per-layer parallax coefficient; strictly increasing from S0 to S4. */
  readonly parallax: number;
  readonly label: string;
}

/**
 * Canonical layer table (plan §2.2). S0..S4 parallax ratio is exactly 400.
 * S3 spans 20..420; 210 is its representative depth for CoC/debug.
 */
export const STRATA_LAYERS: readonly DepthStrataLayer[] = Object.freeze([
  { id: "S0", depth: 12000, parallax: 0.0003, label: "远景穹顶" },
  { id: "S1", depth: 2600, parallax: 0.003, label: "宣纸/石纸" },
  { id: "S2", depth: 420, parallax: 0.028, label: "水墨建筑" },
  { id: "S3", depth: 210, parallax: 0.055, label: "体积光" },
  { id: "S4", depth: 8, parallax: 0.12, label: "近景浮尘" },
] as const);

export const STRATA_PARALLAX_RATIO = 400;
export const STRATA_DEFAULT_WIND_MM = 0.1;
export const STRATA_DEFAULT_FOCUS_DEPTH = 420;
export const STRATA_DEFAULT_APERTURE = 0.6;
export const STRATA_DEFAULT_MAX_COC = 18;
/** The one and only millimetre -> optical scene-unit conversion. */
export const SCENE_UNITS_PER_MM = 0.5;

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface ScrollNormalized {
  readonly x: number;
  readonly y: number;
}

export interface LayerProjection {
  readonly id: StrataLayerId;
  readonly depth: number;
  readonly parallax: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly coc: number;
}

export interface DepthStrataDebugInfo {
  readonly layers: readonly LayerProjection[];
  readonly focusDepth: number;
  readonly aperture: number;
  readonly maxCoc: number;
  readonly windScene: number;
  readonly preset: number;
}

export interface DepthStrataParams {
  readonly layers: readonly DepthStrataLayer[];
  readonly focusDepth: number;
  readonly aperture: number;
  readonly maxCoc: number;
  readonly windMm: number;
  readonly preset: number;
}

export interface DepthStrataFrameInput {
  readonly viewport: Viewport;
  readonly scroll: ScrollNormalized;
  readonly focusDepth: number;
  readonly aperture: number;
  readonly maxCoc: number;
  readonly windMm: number;
  readonly preset: number;
}

/** Look up a canonical layer's parallax. Throws for non-canonical depths. */
export function parallaxForDepth(depth: number): number {
  const layer = STRATA_LAYERS.find((l) => l.depth === depth);
  if (layer === undefined) {
    throw new RangeError(`No canonical strata layer at depth ${depth}`);
  }
  return layer.parallax;
}

/**
 * Screen-space parallax offset in pixels.
 * `scroll` is normalised to [-0.5, 0.5] around the viewport centre; `parallax`
 * defaults to the canonical layer coefficient for `layerDepth`.
 */
export function parallaxOffset(
  layerDepth: number,
  scroll: ScrollNormalized,
  viewport: Viewport,
  parallax: number = parallaxForDepth(layerDepth),
): { readonly x: number; readonly y: number } {
  const gain = Math.min(viewport.width, viewport.height) * 0.08;
  return {
    x: scroll.x * parallax * gain,
    y: scroll.y * parallax * gain,
  };
}

/**
 * Signed circle of confusion in pixels. Zero exactly at focus, negative in the
 * near field, positive in the far field, saturating at `maxCoc`.
 */
export function circleOfConfusion(
  pixelDepth: number,
  focusDepth: number,
  aperture: number,
  maxCoc: number,
): number {
  if (!Number.isFinite(pixelDepth) || !Number.isFinite(focusDepth) || pixelDepth <= 0) return 0;
  const denom = Math.max(pixelDepth, focusDepth);
  if (denom <= 0) return 0;
  const relative = Math.abs(pixelDepth - focusDepth) / denom;
  const magnitude = Math.min(maxCoc, Math.max(0, aperture) * relative * maxCoc);
  return pixelDepth >= focusDepth ? magnitude : -magnitude;
}

export type Rgba = readonly [number, number, number, number];

/** Premultiplied "over": `out = front + back * (1 - front.a)`. */
export function premultipliedOver(front: Rgba, back: Rgba): Rgba {
  const inv = 1 - clamp01(front[3]);
  return [
    front[0] + back[0] * inv,
    front[1] + back[1] * inv,
    front[2] + back[2] * inv,
    front[3] + back[3] * inv,
  ];
}

export function premultiply(straight: Rgba): Rgba {
  const a = clamp01(straight[3]);
  return [straight[0] * a, straight[1] * a, straight[2] * a, a];
}

export function windMillimetersToSceneUnits(mm: number): number {
  return Number.isFinite(mm) ? Math.max(0, mm) * SCENE_UNITS_PER_MM : 0;
}

export interface StrataMmio {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly windMm: number;
  readonly preset: number;
}

/** Decode the four Round 11 registers from RAM (signed Q8.8, unsigned Q8.8, u16). */
export function decodeStrataMmio(ram: Uint16Array): StrataMmio {
  return {
    scrollX: q8_8ToFloat(ram[MMIO.STRATA_SCROLL_X] ?? 0),
    scrollY: q8_8ToFloat(ram[MMIO.STRATA_SCROLL_Y] ?? 0),
    windMm: (ram[MMIO.STRATA_WIND_MM] ?? 0) / 256,
    preset: (ram[MMIO.STRATA_PRESET] ?? 0) & 3,
  };
}

/** Return human-readable problems; an empty array means the params are valid. */
export function validateDepthStrataParams(params: DepthStrataParams): string[] {
  const problems: string[] = [];
  const layers = params.layers;
  if (layers.length !== STRATA_LAYERS.length) {
    problems.push(`expected ${STRATA_LAYERS.length} layers, got ${layers.length}`);
  }
  for (const canonical of STRATA_LAYERS) {
    const found = layers.find((l) => l.id === canonical.id);
    if (found === undefined) problems.push(`missing layer ${canonical.id}`);
  }
  for (let i = 1; i < layers.length; i++) {
    const prev = layers[i - 1]!;
    const cur = layers[i]!;
    if (!(prev.depth > cur.depth)) problems.push(`depth must strictly decrease at ${cur.id}`);
    if (!(prev.parallax < cur.parallax)) problems.push(`parallax must strictly increase at ${cur.id}`);
  }
  const first = layers[0];
  const last = layers[layers.length - 1];
  if (first !== undefined && last !== undefined && last.parallax > 0) {
    const ratio = first.parallax / last.parallax;
    if (Math.abs(ratio - 1 / STRATA_PARALLAX_RATIO) > 1e-6) {
      problems.push(`S0/S4 parallax ratio must be 1/${STRATA_PARALLAX_RATIO}, got ${ratio}`);
    }
  }
  if (!(params.focusDepth >= STRATA_LAYERS[STRATA_LAYERS.length - 1]!.depth)) {
    problems.push("focusDepth is nearer than the closest layer");
  }
  if (!(params.focusDepth <= STRATA_LAYERS[0]!.depth)) {
    problems.push("focusDepth is farther than the deepest layer");
  }
  if (!(params.aperture > 0)) problems.push("aperture must be positive");
  if (!(params.maxCoc > 0)) problems.push("maxCoc must be positive");
  if (!(params.windMm >= 0)) problems.push("windMm must be non-negative");
  if (!Number.isInteger(params.preset) || params.preset < 0 || params.preset > 3) {
    problems.push("preset must be an integer in 0..3");
  }
  return problems;
}

/** Project every layer to screen offsets + CoC for a given frame input. */
export function computeStrataProjection(input: DepthStrataFrameInput): DepthStrataDebugInfo {
  const layers = STRATA_LAYERS.map((layer) => {
    const offset = parallaxOffset(layer.depth, input.scroll, input.viewport, layer.parallax);
    const coc = circleOfConfusion(layer.depth, input.focusDepth, input.aperture, input.maxCoc);
    return {
      id: layer.id,
      depth: layer.depth,
      parallax: layer.parallax,
      offsetX: offset.x,
      offsetY: offset.y,
      coc,
    };
  });
  return {
    layers,
    focusDepth: input.focusDepth,
    aperture: input.aperture,
    maxCoc: input.maxCoc,
    windScene: windMillimetersToSceneUnits(input.windMm),
    preset: input.preset,
  };
}

// ---------------------------------------------------------------------------
// Uniform packing (16-byte aligned; mirrors depth_strata.wgsl exactly)
// ---------------------------------------------------------------------------

export const DEPTH_STRATA_LAYER_COUNT = STRATA_LAYERS.length;
export const DEPTH_STRATA_UNIFORM_BYTES = 16 + 16 + DEPTH_STRATA_LAYER_COUNT * 16 + 32;
export const DEPTH_STRATA_LAYER_VEC4_OFFSET = 32;

/**
 * Pack the frame input into the 16-byte-aligned uniform consumed by the shaders.
 * Pass `target` to reuse a preallocated buffer (the hot path does this, so the
 * render loop never allocates); the per-layer maths is inlined to stay
 * allocation-free.
 */
export function encodeDepthStrataUniform(
  input: DepthStrataFrameInput,
  target: ArrayBuffer = new ArrayBuffer(DEPTH_STRATA_UNIFORM_BYTES),
): ArrayBuffer {
  const view = new DataView(target);
  const gain = Math.min(input.viewport.width, input.viewport.height) * 0.08;
  view.setFloat32(0, input.viewport.width, true);
  view.setFloat32(4, input.viewport.height, true);
  view.setFloat32(8, input.focusDepth, true);
  view.setFloat32(12, input.aperture, true);
  view.setFloat32(16, input.maxCoc, true);
  view.setFloat32(20, windMillimetersToSceneUnits(input.windMm), true);
  view.setUint32(24, input.preset >>> 0, true);
  view.setUint32(28, DEPTH_STRATA_LAYER_COUNT, true);
  const cocBase = DEPTH_STRATA_LAYER_VEC4_OFFSET + DEPTH_STRATA_LAYER_COUNT * 16;
  for (let i = 0; i < STRATA_LAYERS.length; i++) {
    const layer = STRATA_LAYERS[i]!;
    const base = DEPTH_STRATA_LAYER_VEC4_OFFSET + i * 16;
    view.setFloat32(base + 0, layer.depth, true);
    view.setFloat32(base + 4, layer.parallax, true);
    view.setFloat32(base + 8, input.scroll.x * layer.parallax * gain, true);
    view.setFloat32(base + 12, input.scroll.y * layer.parallax * gain, true);
    view.setFloat32(
      cocBase + i * 4,
      circleOfConfusion(layer.depth, input.focusDepth, input.aperture, input.maxCoc),
      true,
    );
  }
  return target;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic CPU reference used by tests and the init gate. */
export interface StrataBakes {
  readonly noise: NoiseAtlas;
  readonly paper: XuanPaper;
}

export function bakeStrataTextures(seed = 0x51a7_3e9d): StrataBakes {
  return { noise: bakeNoiseAtlas({ seed }), paper: bakeXuanPaper(seed) };
}

// ---------------------------------------------------------------------------
// Optional GPU resource owner
// ---------------------------------------------------------------------------

export interface DepthStrataGpuOptions {
  readonly width: number;
  readonly height: number;
}

/**
 * GPU resources handed to `OpticsPipeline` for the five-strata passes. Created
 * only when the host enables `depthStrata` and the WebGPU device is complete.
 */
export interface DepthStrataGpuResources {
  readonly noiseAtlas: GPUTexture;
  readonly noiseAtlasView: GPUTextureView;
  readonly paper: GPUTexture;
  readonly paperView: GPUTextureView;
  readonly uniform: GPUBuffer;
  readonly halfVolume: GPUTexture;
  readonly halfVolumeView: GPUTextureView;
}

export class DepthStrataController {
  public readonly params: DepthStrataParams;
  private readonly bakes: StrataBakes;
  private readonly uniforms: ArrayBuffer;
  private gpu: DepthStrataGpuResources | null = null;
  private device: GPUDevice | null = null;
  private disposed = false;

  public constructor(params?: Partial<DepthStrataParams>, seed = 0x51a7_3e9d) {
    const merged: DepthStrataParams = {
      layers: params?.layers ?? STRATA_LAYERS,
      focusDepth: params?.focusDepth ?? STRATA_DEFAULT_FOCUS_DEPTH,
      aperture: params?.aperture ?? STRATA_DEFAULT_APERTURE,
      maxCoc: params?.maxCoc ?? STRATA_DEFAULT_MAX_COC,
      windMm: params?.windMm ?? STRATA_DEFAULT_WIND_MM,
      preset: params?.preset ?? 0,
    };
    const problems = validateDepthStrataParams(merged);
    if (problems.length > 0) {
      throw new Error(`Invalid depth-strata params: ${problems.join("; ")}`);
    }
    this.params = merged;
    this.bakes = bakeStrataTextures(seed);
    this.uniforms = new ArrayBuffer(DEPTH_STRATA_UNIFORM_BYTES);
  }

  public get noiseAtlas(): NoiseAtlas {
    return this.bakes.noise;
  }

  public get xuanPaper(): XuanPaper {
    return this.bakes.paper;
  }

  /** Cold-path uniform encode into the preallocated staging buffer (no allocation). */
  public writeUniform(input: DepthStrataFrameInput): ArrayBuffer {
    return encodeDepthStrataUniform(input, this.uniforms);
  }

  public debug(input: DepthStrataFrameInput): DepthStrataDebugInfo {
    return computeStrataProjection(input);
  }

  /**
   * Upload the baked atlas/paper and allocate the half-resolution volumetric
   * target. Returns null when the device cannot support the required formats.
   */
  public attachGpu(device: GPUDevice, options: DepthStrataGpuOptions): DepthStrataGpuResources | null {
    if (this.disposed) throw new Error("DepthStrataController has been disposed");
    if (this.gpu !== null) return this.gpu;
    const { noise, paper } = this.bakes;

    const noiseAtlas = device.createTexture({
      size: [noise.width, noise.height],
      format: "rg16float",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    // Pack F32 -> f16 half floats for rg16float.
    const half = new Uint16Array(noise.width * noise.height * 2);
    for (let i = 0; i < noise.width * noise.height; i++) {
      half[i * 2] = floatToHalf(noise.fbm[i] ?? 0);
      half[i * 2 + 1] = floatToHalf(noise.worley[i] ?? 0);
    }
    device.queue.writeTexture(
      { texture: noiseAtlas },
      half,
      { bytesPerRow: noise.width * 4 },
      [noise.width, noise.height],
    );

    const paperTex = device.createTexture({
      size: [paper.size, paper.size],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: paperTex },
      xuanPaperRgba(paper),
      { bytesPerRow: paper.size * 4 },
      [paper.size, paper.size],
    );

    const uniform = device.createBuffer({
      size: DEPTH_STRATA_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const halfWidth = Math.max(64, Math.ceil(options.width / 2));
    const halfHeight = Math.max(64, Math.ceil(options.height / 2));
    const halfVolume = device.createTexture({
      size: [halfWidth, halfHeight],
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });

    this.device = device;
    this.gpu = {
      noiseAtlas,
      noiseAtlasView: noiseAtlas.createView(),
      paper: paperTex,
      paperView: paperTex.createView(),
      uniform,
      halfVolume,
      halfVolumeView: halfVolume.createView(),
    };
    return this.gpu;
  }

  public get gpuResources(): DepthStrataGpuResources | null {
    return this.gpu;
  }

  public get deviceRef(): GPUDevice | null {
    return this.device;
  }

  public dispose(): void {
    if (this.disposed) return;
    if (this.gpu !== null) {
      this.gpu.noiseAtlas.destroy();
      this.gpu.paper.destroy();
      this.gpu.halfVolume.destroy();
      this.gpu.uniform.destroy();
      this.gpu = null;
    }
    this.device = null;
    this.disposed = true;
  }
}

function xuanPaperRgba(paper: XuanPaper): Uint8Array<ArrayBuffer> {
  const n = paper.size * paper.size;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = Math.round(clamp01(paper.fiberHeight[i] ?? 0) * 255);
    out[i * 4 + 1] = Math.round(clamp01(paper.fiberDirection[i] ?? 0) * 255);
    out[i * 4 + 2] = Math.round(clamp01(paper.porosity[i] ?? 0) * 255);
    out[i * 4 + 3] = Math.round(clamp01(paper.warmth[i] ?? 0) * 255);
  }
  return out;
}

/** IEEE-754 binary32 -> binary16 (round-to-nearest-even). */
export function floatToHalf(value: number): number {
  if (!Number.isFinite(value)) return value > 0 ? 0x7c00 : value < 0 ? 0xfc00 : 0x7e00;
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = value;
  const x = u32[0]!;
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant !== 0 ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let halfMant = mant >>> shift;
    const roundBit = (mant >>> (shift - 1)) & 1;
    if (roundBit === 1 && (mant & ((1 << (shift - 1)) - 1)) !== 0) halfMant += 1;
    return sign | halfMant;
  }
  let halfMant = mant >>> 13;
  const roundBit = (mant >>> 12) & 1;
  if (roundBit === 1 && (mant & 0xfff) !== 0) halfMant += 1;
  if (halfMant === 0x400) {
    halfMant = 0;
    e += 1;
    if (e >= 0x1f) return sign | 0x7c00;
  }
  return sign | (e << 10) | halfMant;
}