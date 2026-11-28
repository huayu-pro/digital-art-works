import {
  ACOUSTIC_WEAR_CELL_BYTES,
  ACOUSTIC_WEAR_ENVELOPE_FRAMES,
  ACOUSTIC_WEAR_FLAGS_OFFSET,
  ACOUSTIC_WEAR_FLAG_ACTIVE,
  ACOUSTIC_WEAR_FLAG_DOUBLE_CLICK,
  ACOUSTIC_WEAR_PRESSURE_OFFSET,
  ACOUSTIC_WEAR_SCRATCH_OFFSET,
  ACOUSTIC_WEAR_SEED_OFFSET,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  SCREEN_COLS,
  SCREEN_ROWS,
} from "@tianyuan/shared-abi";

/**
 * Round 12 acoustic-wear reference model.
 *
 * A pressure-driven set of fine cinnabar scratches on top of the existing MSDF
 * wear. The main-peak profile is `exp(-2·(d/σ)²)` with `σ = pixelSize·0.09`,
 * four hashed crack directions are tested per cell, and static pressure is
 * strictly silent (scratch 0). The sidecar is 16 bytes per 256x128 cell.
 *
 * The WGSL/GLSL shaders implement exactly this math on the GPU; this module is
 * the CPU reference used for tuning and unit tests.
 */

export const ACOUSTIC_WEAR_CELLS = SCREEN_COLS * SCREEN_ROWS;
export const ACOUSTIC_WEAR_SIDECAR_BYTES = ACOUSTIC_WEAR_CELLS * ACOUSTIC_WEAR_CELL_BYTES;

export interface AcousticWearOptions {
  /** R12 default: `f/8`. */
  readonly fNumber?: number;
  /** Focus distance in the same units as the scene depth (R11 CoC contract). */
  readonly focusDistance?: number;
  /** Maximum circle of confusion in cells. */
  readonly maxCoc?: number;
  /** Pressure below this magnitude never produces a scratch. */
  readonly pressureThreshold?: number;
  /** Overall scratch gain. */
  readonly intensity?: number;
  /** Deterministic salt for the four crack directions. */
  readonly salt?: number;
}

export const DEFAULT_ACOUSTIC_WEAR: Required<AcousticWearOptions> = {
  fNumber: 8.0,
  focusDistance: 420,
  maxCoc: 18,
  pressureThreshold: 2e-4,
  intensity: 1.0,
  salt: 0x6d2b79f5,
};

function hash32(a: number, b: number, salt: number): number {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Main-peak scratch profile. */
export function acousticBell(distance: number, pixelSize: number): number {
  const sigma = Math.max(1e-6, pixelSize * 0.09);
  const t = distance / sigma;
  return Math.exp(-2 * t * t);
}

/** Four deterministic crack directions (radians) for a cell. */
export function crackDirections(seed: number, out: Float32Array): Float32Array {
  for (let i = 0; i < 4; i += 1) {
    const h = hash32(seed >>> 0, i, 0x9e3779b1);
    out[i] = (h / 0xffffffff) * Math.PI * 2;
  }
  return out;
}

/**
 * Signed crack distance for one of four hashed directions. A thin ridge lies
 * along `angle`, so the distance is the perpendicular offset of the sample from
 * the crack line through the cell centre.
 */
export function crackDistance(seed: number, direction: number, localX: number, localY: number): number {
  const h = hash32(seed >>> 0, direction, 0x85ebca6b);
  const angle = (h / 0xffffffff) * Math.PI * 2;
  const offset = ((h >>> 16) / 0xffff - 0.5) * 0.6;
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  return Math.abs(localX * nx + localY * ny + offset);
}

/** Effective lens aperture radius scales as `1/fNumber`. */
export function apertureRadius(fNumber: number, focalScale = 1): number {
  const f = fNumber > 0 ? fNumber : DEFAULT_ACOUSTIC_WEAR.fNumber;
  return focalScale / f;
}

/** Circle-of-confusion fraction in `[0,1]` used to soften far scratches. */
export function cocFraction(depth: number, focus: number, fNumber: number, maxCoc: number): number {
  const aperture = apertureRadius(fNumber);
  const defocus = Math.abs(depth - focus) / Math.max(1, focus);
  const coc = Math.min(maxCoc, defocus * aperture * maxCoc * 8);
  return Math.max(0, Math.min(1, coc / Math.max(1e-6, maxCoc)));
}

/** Double-click scratch envelope: `1` at the click frame, `0` after 30 frames. */
export function doubleClickEnvelope(frameSinceClick: number): number {
  if (!Number.isFinite(frameSinceClick) || frameSinceClick < 0) return 0;
  if (frameSinceClick >= ACOUSTIC_WEAR_ENVELOPE_FRAMES) return 0;
  return 1 - frameSinceClick / ACOUSTIC_WEAR_ENVELOPE_FRAMES;
}

/**
 * Per-cell scratch from the pressure field. Returns 0 for silent cells and
 * applies `1 - cocT` depth blending and the double-click envelope.
 */
export function acousticScratch(
  pressure: number,
  seed: number,
  localX: number,
  localY: number,
  cocT: number,
  envelope: number,
  pixelSize: number,
  options: AcousticWearOptions = {},
): number {
  const intensity = options.intensity ?? DEFAULT_ACOUSTIC_WEAR.intensity;
  const threshold = options.pressureThreshold ?? DEFAULT_ACOUSTIC_WEAR.pressureThreshold;
  const magnitude = Math.abs(pressure) + envelope * 0.05;
  if (magnitude < threshold) return 0;
  let best = 0;
  for (let direction = 0; direction < 4; direction += 1) {
    const d = crackDistance(seed, direction, localX, localY);
    const value = acousticBell(d, pixelSize);
    if (value > best) best = value;
  }
  const gain = Math.min(1, Math.log2(1 + magnitude * 4096) * 0.2);
  return best * gain * intensity * (1 - Math.max(0, Math.min(1, cocT)));
}

export interface AcousticWearFieldParams {
  /** Full-resolution pressure field (`FDTD_GRID_WIDTH x FDTD_GRID_HEIGHT`). */
  readonly pressure: Float32Array;
  readonly frameIndex: number;
  /** Frames since the last double-click, or `-1` when none is pending. */
  readonly framesSinceDoubleClick: number;
  readonly cocT: number;
  readonly pixelSize: number;
  readonly options?: AcousticWearOptions;
}

/**
 * Fill a 16-byte-per-cell sidecar `Float32Array`/`Uint32Array` view. The buffer
 * must be at least `ACOUSTIC_WEAR_CELLS * 4` words (16 KiB per 256x128 grid =
 * 512 KiB when interpreted as bytes). Writes scratch/pressure/seed/flags.
 */
export function computeAcousticWearField(
  params: AcousticWearFieldParams,
  out: Float32Array,
): Float32Array {
  const words = ACOUSTIC_WEAR_CELLS * 4;
  if (out.length < words) throw new RangeError(`out must hold >= ${words} floats`);
  const u32 = new Uint32Array(out.buffer, out.byteOffset, words);
  const envelope = params.framesSinceDoubleClick >= 0 ? doubleClickEnvelope(params.framesSinceDoubleClick) : 0;
  const options = params.options ?? {};
  const salt = options.salt ?? DEFAULT_ACOUSTIC_WEAR.salt;
  for (let sy = 0; sy < SCREEN_ROWS; sy += 1) {
    const gy = Math.min(FDTD_GRID_HEIGHT - 1, Math.floor((sy * FDTD_GRID_HEIGHT) / SCREEN_ROWS));
    for (let sx = 0; sx < SCREEN_COLS; sx += 1) {
      const gx = Math.min(FDTD_GRID_WIDTH - 1, Math.floor((sx * FDTD_GRID_WIDTH) / SCREEN_COLS));
      const cell = sy * SCREEN_COLS + sx;
      const seed = hash32(sx, sy, salt);
      const pressure = params.pressure[gy * FDTD_GRID_WIDTH + gx] ?? 0;
      const localX = (sx & 7) - 3.5;
      const localY = (sy & 15) - 7.5;
      const scratch = acousticScratch(
        pressure,
        seed,
        localX * params.pixelSize,
        localY * params.pixelSize,
        params.cocT,
        envelope,
        params.pixelSize,
        options,
      );
      const base = cell * 4;
      out[base + ACOUSTIC_WEAR_SCRATCH_OFFSET / 4] = scratch;
      out[base + ACOUSTIC_WEAR_PRESSURE_OFFSET / 4] = pressure;
      u32[base + ACOUSTIC_WEAR_SEED_OFFSET / 4] = seed;
      const flags =
        (scratch > 0 ? ACOUSTIC_WEAR_FLAG_ACTIVE : 0) |
        (envelope > 0 ? ACOUSTIC_WEAR_FLAG_DOUBLE_CLICK : 0);
      u32[base + ACOUSTIC_WEAR_FLAGS_OFFSET / 4] = flags >>> 0;
    }
  }
  return out;
}

/** Count nonzero scratch cells in a sidecar buffer. */
export function countActiveScratches(sidecar: Float32Array): number {
  let count = 0;
  for (let cell = 0; cell < ACOUSTIC_WEAR_CELLS; cell += 1) {
    if ((sidecar[cell * 4] ?? 0) > 0) count += 1;
  }
  return count;
}

/** Maximum and mean scratch over a sidecar buffer. */
export function scratchStats(sidecar: Float32Array): { max: number; mean: number } {
  let max = 0;
  let sum = 0;
  for (let cell = 0; cell < ACOUSTIC_WEAR_CELLS; cell += 1) {
    const v = sidecar[cell * 4] ?? 0;
    if (v > max) max = v;
    sum += v;
  }
  return { max, mean: sum / ACOUSTIC_WEAR_CELLS };
}
