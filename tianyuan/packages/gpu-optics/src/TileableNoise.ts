/**
 * Round 11 — deterministic, strictly periodic 3D noise.
 *
 * The volume is `64 x 64 x 64` and is exported once as a two-channel
 * `rg16float` atlas: 64 z-slices arranged as an 8 x 8 grid of 64 x 64 tiles
 * (`512 x 512`). `xuan_paper_bake.wgsl` / `depth_strata.wgsl` sample the atlas
 * with wrap-around inside a single tile, so neighbouring tiles never bleed.
 *
 * Every octave wraps on periodic lattice points along x, y and z; the result is
 * therefore tileable in all three axes, not merely "looks continuous at the
 * atlas border". All functions are zero-allocation once the atlas is baked.
 */

export const NOISE3D_SIZE = 64;
export const NOISE3D_TILE = NOISE3D_SIZE;
export const NOISE3D_ATLAS_COLS = 8;
export const NOISE3D_ATLAS_ROWS = 8;
export const NOISE3D_SLICES = NOISE3D_ATLAS_COLS * NOISE3D_ATLAS_ROWS; // 64
export const NOISE3D_ATLAS_WIDTH = NOISE3D_ATLAS_COLS * NOISE3D_TILE; // 512
export const NOISE3D_ATLAS_HEIGHT = NOISE3D_ATLAS_ROWS * NOISE3D_TILE; // 512

export const NOISE3D_DEFAULT_SEED = 0x51a7_3e9d >>> 0;

function wrapIndex(value: number, period: number): number {
  const m = value % period;
  return m < 0 ? m + period : m;
}

/** Deterministic 32-bit integer hash mapped to [0, 1). */
export function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    (Math.imul(x | 0, 0x8da6b343) ^
      Math.imul(y | 0, 0xd8163841) ^
      Math.imul(z | 0, 0xcb1ab31f) ^
      Math.imul(seed | 0, 0x9e3779b1)) >>>
    0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function latticeValue(ix: number, iy: number, iz: number, period: number, seed: number): number {
  return hash3(wrapIndex(ix, period), wrapIndex(iy, period), wrapIndex(iz, period), seed);
}

/**
 * Trilinearly-interpolated value noise on a `period`-wide lattice.
 * `(x, y, z)` are in lattice units; wrapping period points keeps it seamless.
 */
export function periodicValueNoise3(
  x: number,
  y: number,
  z: number,
  period: number,
  seed = NOISE3D_DEFAULT_SEED,
): number {
  const p = Math.max(1, Math.floor(period));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const fz = fade(z - z0);
  const c000 = latticeValue(x0, y0, z0, p, seed);
  const c100 = latticeValue(x0 + 1, y0, z0, p, seed);
  const c010 = latticeValue(x0, y0 + 1, z0, p, seed);
  const c110 = latticeValue(x0 + 1, y0 + 1, z0, p, seed);
  const c001 = latticeValue(x0, y0, z0 + 1, p, seed);
  const c101 = latticeValue(x0 + 1, y0, z0 + 1, p, seed);
  const c011 = latticeValue(x0, y0 + 1, z0 + 1, p, seed);
  const c111 = latticeValue(x0 + 1, y0 + 1, z0 + 1, p, seed);
  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);
  const y0v = lerp(x00, x10, fy);
  const y1v = lerp(x01, x11, fy);
  return lerp(y0v, y1v, fz);
}

/**
 * Fractal Brownian motion over `u,v,w ∈ [0,1)`. Each octave uses a doubled,
 * independently-seeded periodic lattice, so the field is tileable in all axes.
 */
export function fbm3(
  u: number,
  v: number,
  w: number,
  octaves = 5,
  basePeriod = 4,
  seed = NOISE3D_DEFAULT_SEED,
): number {
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let period = Math.max(1, Math.floor(basePeriod));
  const count = Math.max(1, Math.floor(octaves));
  for (let o = 0; o < count; o++) {
    const n = periodicValueNoise3(u * period, v * period, w * period, period, seed + o * 0x9e37);
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Periodic Worley/cellular noise returning the inverted F1 distance in [0, 1].
 * `period` is the cell count per unit cube; wrapping keeps the cells seamless.
 */
export function worley3(
  u: number,
  v: number,
  w: number,
  period = 6,
  seed = NOISE3D_DEFAULT_SEED,
): number {
  const p = Math.max(1, Math.floor(period));
  const cx = Math.floor(u * p);
  const cy = Math.floor(v * p);
  const cz = Math.floor(w * p);
  let best = Infinity;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const gx = cx + dx;
        const gy = cy + dy;
        const gz = cz + dz;
        const h = hash3(wrapIndex(gx, p), wrapIndex(gy, p), wrapIndex(gz, p), seed ^ 0x5bd1e995);
        const h2 = hash3(wrapIndex(gx, p), wrapIndex(gy, p), wrapIndex(gz, p), seed ^ 0x1b873593);
        const h3 = hash3(wrapIndex(gx, p), wrapIndex(gy, p), wrapIndex(gz, p), seed ^ 0x85ebca6b);
        // Feature point inside cell (gx, gy, gz), expressed in normalized units.
        const fx = (gx + h) / p;
        const fy = (gy + h2) / p;
        const fz = (gz + h3) / p;
        // Wrap the delta into the nearest periodic image.
        let ddx = fx - u;
        let ddy = fy - v;
        let ddz = fz - w;
        ddx -= Math.round(ddx);
        ddy -= Math.round(ddy);
        ddz -= Math.round(ddz);
        const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 < best) best = d2;
      }
    }
  }
  const f1 = Math.sqrt(best);
  // Normalise so a typical nearest-feature distance maps into [0, 1).
  return Math.min(1, f1 * p * 1.25);
}

/** Two-level domain warp returning wrapped coordinates in [0, 1). */
export function domainWarp3(
  u: number,
  v: number,
  w: number,
  seed = NOISE3D_DEFAULT_SEED,
): { readonly u: number; readonly v: number; readonly w: number } {
  const l1u = fbm3(u, v, w, 3, 4, seed) - 0.5;
  const l1v = fbm3(v, w, u, 3, 4, seed + 17) - 0.5;
  const l1w = fbm3(w, u, v, 3, 4, seed + 31) - 0.5;
  const su = wrapUnit(u + l1u * 0.35);
  const sv = wrapUnit(v + l1v * 0.35);
  const sw = wrapUnit(w + l1w * 0.35);
  const l2u = fbm3(su, sv, sw, 3, 4, seed + 53) - 0.5;
  const l2v = fbm3(sv, sw, su, 3, 4, seed + 71) - 0.5;
  const l2w = fbm3(sw, su, sv, 3, 4, seed + 89) - 0.5;
  return { u: wrapUnit(su + l2u * 0.12), v: wrapUnit(sv + l2v * 0.12), w: wrapUnit(sw + l2w * 0.12) };
}

function wrapUnit(value: number): number {
  const m = value % 1;
  return m < 0 ? m + 1 : m;
}

export interface NoiseAtlas {
  readonly fbm: Float32Array;
  readonly worley: Float32Array;
  readonly width: number;
  readonly height: number;
  readonly tile: number;
  readonly cols: number;
  readonly rows: number;
  readonly slices: number;
}

/** Pixel origin of a z-slice inside the 8 x 8 atlas. */
export function atlasSliceOrigin(slice: number): { readonly x: number; readonly y: number } {
  const s = ((slice % NOISE3D_SLICES) + NOISE3D_SLICES) % NOISE3D_SLICES;
  return {
    x: (s % NOISE3D_ATLAS_COLS) * NOISE3D_TILE,
    y: Math.floor(s / NOISE3D_ATLAS_COLS) * NOISE3D_TILE,
  };
}

/** Atlas pixel coordinate for slice `slice` at in-tile `(tu, tv) ∈ [0,1)`. */
export function atlasPixelForSlice(
  slice: number,
  tu: number,
  tv: number,
): { readonly x: number; readonly y: number } {
  const origin = atlasSliceOrigin(slice);
  return {
    x: origin.x + Math.min(NOISE3D_TILE - 1, Math.max(0, Math.floor(tu * NOISE3D_TILE))),
    y: origin.y + Math.min(NOISE3D_TILE - 1, Math.max(0, Math.floor(tv * NOISE3D_TILE))),
  };
}

/**
 * Safe periodic bilinear sample *within* one tile. The wrap stays inside the
 * tile bounds, so a sample can never read a neighbouring slice.
 */
export function sampleNoiseAtlas(
  atlas: Float32Array,
  width: number,
  slice: number,
  tu: number,
  tv: number,
): number {
  const origin = atlasSliceOrigin(slice);
  const tile = NOISE3D_TILE;
  const fx = wrapUnit(tu) * tile;
  const fy = wrapUnit(tv) * tile;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const xa = x0 % tile;
  const xb = (x0 + 1) % tile;
  const ya = y0 % tile;
  const yb = (y0 + 1) % tile;
  const at = (x: number, y: number): number =>
    atlas[(origin.y + y) * width + (origin.x + x)] ?? 0;
  const v00 = at(xa, ya);
  const v10 = at(xb, ya);
  const v01 = at(xa, yb);
  const v11 = at(xb, yb);
  return lerp(lerp(v00, v10, tx), lerp(v01, v11, tx), ty);
}

/** Bake the full 64³ volume into the two-channel 512 x 512 atlas. */
export function bakeNoiseAtlas(
  options: { readonly seed?: number; readonly fbmOctaves?: number; readonly worleyPeriod?: number } = {},
): NoiseAtlas {
  const seed = (options.seed ?? NOISE3D_DEFAULT_SEED) >>> 0;
  const octaves = options.fbmOctaves ?? 5;
  const worleyPeriod = options.worleyPeriod ?? 7;
  const fbm = new Float32Array(NOISE3D_ATLAS_WIDTH * NOISE3D_ATLAS_HEIGHT);
  const worley = new Float32Array(NOISE3D_ATLAS_WIDTH * NOISE3D_ATLAS_HEIGHT);
  for (let slice = 0; slice < NOISE3D_SLICES; slice++) {
    const origin = atlasSliceOrigin(slice);
    const w = (slice + 0.5) / NOISE3D_SLICES;
    for (let y = 0; y < NOISE3D_TILE; y++) {
      const v = (y + 0.5) / NOISE3D_TILE;
      for (let x = 0; x < NOISE3D_TILE; x++) {
        const u = (x + 0.5) / NOISE3D_TILE;
        const idx = (origin.y + y) * NOISE3D_ATLAS_WIDTH + (origin.x + x);
        fbm[idx] = fbm3(u, v, w, octaves, 4, seed);
        worley[idx] = worley3(u, v, w, worleyPeriod, seed + 101);
      }
    }
  }
  return {
    fbm,
    worley,
    width: NOISE3D_ATLAS_WIDTH,
    height: NOISE3D_ATLAS_HEIGHT,
    tile: NOISE3D_TILE,
    cols: NOISE3D_ATLAS_COLS,
    rows: NOISE3D_ATLAS_ROWS,
    slices: NOISE3D_SLICES,
  };
}

export interface NoiseAtlasValidation {
  readonly finite: boolean;
  readonly fbmVaries: boolean;
  readonly worleyVaries: boolean;
  readonly periodic: boolean;
}

/** Structural validation used by unit tests and the controller's init gate. */
export function validateNoiseAtlas(atlas: NoiseAtlas): NoiseAtlasValidation {
  let finite = true;
  let fbmMin = Infinity;
  let fbmMax = -Infinity;
  let worleyMin = Infinity;
  let worleyMax = -Infinity;
  for (let i = 0; i < atlas.fbm.length; i++) {
    const f = atlas.fbm[i] ?? 0;
    const w = atlas.worley[i] ?? 0;
    if (!Number.isFinite(f) || !Number.isFinite(w)) finite = false;
    if (f < fbmMin) fbmMin = f;
    if (f > fbmMax) fbmMax = f;
    if (w < worleyMin) worleyMin = w;
    if (w > worleyMax) worleyMax = w;
  }
  // Continuity across the periodic seam: sample just inside u=0 and u=1.
  let maxSeam = 0;
  for (let k = 0; k < 16; k++) {
    const tv = (k + 0.5) / 16;
    const a = sampleNoiseAtlas(atlas.fbm, atlas.width, 0, 0.001, tv);
    const b = sampleNoiseAtlas(atlas.fbm, atlas.width, 0, 0.999, tv);
    maxSeam = Math.max(maxSeam, Math.abs(a - b));
  }
  return {
    finite,
    fbmVaries: fbmMax - fbmMin > 1e-3,
    worleyVaries: worleyMax - worleyMin > 1e-3,
    periodic: maxSeam < 0.25,
  };
}