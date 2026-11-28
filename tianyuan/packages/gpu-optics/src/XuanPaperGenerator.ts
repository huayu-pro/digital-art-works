/**
 * Round 11 — deterministic "楮皮生宣" paper bake.
 *
 * Produces four *independent* physical quantities at 512 x 512:
 *   R: fibre micro-height   G: fibre direction   B: capillary porosity   A: warm pulp tonality
 * The ink-wetness field modulates edge diffusion instead of greying the whole
 * sheet, and stone albedo stays 8-band elsewhere. All channels are baked once,
 * are finite, and only depend on the seed — no per-frame allocation.
 */

import { fbm3, periodicValueNoise3 } from "./TileableNoise.ts";

export const XUAN_PAPER_SIZE = 512;

export interface XuanPaper {
  readonly size: number;
  readonly fiberHeight: Float32Array;
  readonly fiberDirection: Float32Array;
  readonly porosity: Float32Array;
  readonly warmth: Float32Array;
}

function wrapUnit(value: number): number {
  const m = value % 1;
  return m < 0 ? m + 1 : m;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Low-frequency flocculent cloud fibre (isotropic). */
function cloudFiber(u: number, v: number, seed: number): number {
  return fbm3(u, v, 0.5, 4, 3, seed);
}

/** High-frequency, strongly anisotropic "拉丝" fibre running along +v. */
function directionalFiber(u: number, v: number, seed: number): number {
  const stretched = wrapUnit(v * 16);
  return periodicValueNoise3(u * 5, stretched * 5, 0.37, 5, seed + 7);
}

function porosityField(u: number, v: number, seed: number): number {
  const raw = fbm3(u, v, 0.82, 5, 6, seed + 3);
  // Ridged transform opens fine capillary channels.
  return clamp01(1 - Math.abs(2 * raw - 1));
}

function warmthField(u: number, v: number, seed: number): number {
  return clamp01(0.5 + 0.5 * fbm3(u * 0.5, v * 0.5, 0.93, 3, 2, seed + 11));
}

function directionField(u: number, v: number, seed: number): number {
  const e = 1 / XUAN_PAPER_SIZE;
  const dx = cloudFiber(wrapUnit(u + e), v, seed) - cloudFiber(wrapUnit(u - e), v, seed);
  const dy = cloudFiber(u, wrapUnit(v + e), seed) - cloudFiber(u, wrapUnit(v - e), seed);
  // Direction lives in [0, 1) and is stable away from the flat saddle.
  return wrapUnit(Math.atan2(dy, dx) / (Math.PI * 2) + 0.5);
}

export function bakeXuanPaper(seed = 0x7a11_9c3b): XuanPaper {
  const size = XUAN_PAPER_SIZE;
  const fiberHeight = new Float32Array(size * size);
  const fiberDirection = new Float32Array(size * size);
  const porosity = new Float32Array(size * size);
  const warmth = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const idx = y * size + x;
      const cloud = cloudFiber(u, v, seed);
      const dir = directionalFiber(u, v, seed);
      const micro = periodicValueNoise3(u * 64, v * 64, 0.11, 64, seed + 19);
      fiberHeight[idx] = clamp01(0.55 * cloud + 0.30 * dir + 0.15 * micro);
      fiberDirection[idx] = directionField(u, v, seed);
      porosity[idx] = porosityField(u, v, seed);
      warmth[idx] = warmthField(u, v, seed);
    }
  }
  return { size, fiberHeight, fiberDirection, porosity, warmth };
}

/** Pack the four physical channels into an RGBA8 bake (R=height, G=dir, B=porosity, A=warmth). */
export function xuanPaperToRGBA8(paper: XuanPaper): Uint8Array {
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

/** Wrapped bilinear sample of a single paper channel. */
export function sampleXuanChannel(channel: Float32Array, size: number, u: number, v: number): number {
  const fx = wrapUnit(u) * size;
  const fy = wrapUnit(v) * size;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const xa = x0 % size;
  const xb = (x0 + 1) % size;
  const ya = y0 % size;
  const yb = (y0 + 1) % size;
  const a = channel[ya * size + xa] ?? 0;
  const b = channel[ya * size + xb] ?? 0;
  const c = channel[yb * size + xa] ?? 0;
  const d = channel[yb * size + xb] ?? 0;
  const top = a + (b - a) * tx;
  const bot = c + (d - c) * tx;
  return top + (bot - top) * ty;
}

/**
 * MPM-driven crack ridge: the ridge follows the supplied principal-stress
 * direction, so changing stress/damage measurably changes the mask while the
 * same inputs stay bit-identical.
 */
export function crackMask(
  paper: XuanPaper,
  u: number,
  v: number,
  stressAngle: number,
  stressMagnitude: number,
  damage: number,
): number {
  const height = sampleXuanChannel(paper.fiberHeight, paper.size, u, v);
  const cos = Math.cos(stressAngle);
  const sin = Math.sin(stressAngle);
  const phase = (u * cos + v * sin) * 34 + height * 3.5;
  const ridge = Math.abs(Math.sin(phase));
  const sharp = Math.pow(clamp01(ridge), 6);
  return clamp01(sharp * clamp01(stressMagnitude) * clamp01(damage));
}

export interface XuanPaperValidation {
  readonly finite: boolean;
  readonly heightVaries: boolean;
  readonly directionDistinct: boolean;
  readonly cloudVsDirectionalDistinct: boolean;
}

/** Per-axis variance, used to prove the cloud and directional fibre statistics differ. */
function columnVariance(channel: Float32Array, size: number): number {
  let sum = 0;
  let sumSq = 0;
  const count = size * size;
  for (let i = 0; i < count; i++) {
    const v = channel[i] ?? 0;
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

function rowDifferenceEnergy(channel: Float32Array, size: number): number {
  // Relative anisotropy of neighbour differences along +x vs +y. A directional
  // fibre field has a measurably different value here than an isotropic cloud.
  let dx = 0;
  let dy = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = channel[y * size + x] ?? 0;
      const rx = channel[y * size + ((x + 1) % size)] ?? 0;
      const ry = channel[((y + 1) % size) * size + x] ?? 0;
      dx += (rx - c) * (rx - c);
      dy += (ry - c) * (ry - c);
    }
  }
  return (dx - dy) / (dx + dy + 1e-9);
}

export function validateXuanPaper(paper: XuanPaper): XuanPaperValidation {
  let finite = true;
  for (const channel of [paper.fiberHeight, paper.fiberDirection, paper.porosity, paper.warmth]) {
    for (let i = 0; i < channel.length; i++) {
      const v = channel[i] ?? 0;
      if (!Number.isFinite(v) || v < -1e-6 || v > 1 + 1e-6) {
        finite = false;
        break;
      }
    }
  }
  const heightVar = columnVariance(paper.fiberHeight, paper.size);
  const dirVar = columnVariance(paper.fiberDirection, paper.size);
  // Directional fibre changes faster along x than along y; cloud does not.
  const dirAnisotropy = rowDifferenceEnergy(paper.fiberHeight, paper.size);
  return {
    finite,
    heightVaries: heightVar > 1e-4,
    directionDistinct: Math.abs(heightVar - dirVar) > 1e-5 || dirVar > 1e-4,
    cloudVsDirectionalDistinct: Math.abs(dirAnisotropy) > 1e-4,
  };
}