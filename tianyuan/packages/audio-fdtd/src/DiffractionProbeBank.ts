import {
  ACOUSTIC_PROBE_COUNT,
  ACOUSTIC_PROBE_X_MIN,
  ACOUSTIC_PROBE_Y,
  ACOUSTIC_SOURCE_X,
  ACOUSTIC_SOURCE_Y,
  FDTD_GRID_WIDTH,
  R12_DOOR_COL_COUNT,
  r12DoorBitToCell,
  readR12DoorSolid,
} from "@tianyuan/shared-abi";

/**
 * Round 12 diffraction probe bank.
 *
 * Fixed source `(72, 42)`, a 144-cell probe line `x = 48..191, y = 72`. Measured
 * intensity is the windowed RMS of the full-resolution pressure snapshot; the
 * reference is the free-space/single-door Fresnel path-sum `Σ exp(i·k·(Sg−S0))`.
 * All buffers are pre-allocated; only cold-path door collection allocates.
 */

export interface DoorCell {
  readonly x: number;
  readonly y: number;
}

/** Open door cells (`bit=0`) from a 3-word door mask bank. */
export function collectOpenDoors(doorMasks: Uint16Array): DoorCell[] {
  const doors: DoorCell[] = [];
  for (let bit = 0; bit < R12_DOOR_COL_COUNT; bit += 1) {
    if (!readR12DoorSolid(doorMasks, bit)) {
      const cell = r12DoorBitToCell(bit);
      doors.push({ x: cell.x, y: cell.y });
    }
  }
  return doors;
}

/** Probe `x` for index `i` (`0..143`). */
export function probeX(i: number): number {
  return ACOUSTIC_PROBE_X_MIN + i;
}

/**
 * Free-space reference: the source-to-probe complex amplitude is normalized to
 * exactly 1 at every probe (uniform plane wave after normalization).
 */
export function freeSpaceReference(out: Float32Array): Float32Array {
  out.fill(1);
  return out;
}

/**
 * Single-door reference amplitude `A(x) = Σ_g exp(i·k·(Sg − S0))` as intensity
 * `|A|²`, normalized so a single centred door peaks near 1. With no open door
 * the intensity is exactly 0.
 */
export function singleDoorReference(
  doors: readonly DoorCell[],
  k: number,
  out: Float32Array,
): Float32Array {
  out.fill(0);
  if (doors.length === 0) return out;
  for (let i = 0; i < ACOUSTIC_PROBE_COUNT; i += 1) {
    const px = probeX(i);
    const py = ACOUSTIC_PROBE_Y;
    const s0 = Math.hypot(px - ACOUSTIC_SOURCE_X, py - ACOUSTIC_SOURCE_Y);
    let re = 0;
    let im = 0;
    for (const door of doors) {
      const s1 = Math.hypot(door.x - ACOUSTIC_SOURCE_X, door.y - ACOUSTIC_SOURCE_Y);
      const s2 = Math.hypot(px - door.x, py - door.y);
      const phase = k * (s1 + s2 - s0);
      re += Math.cos(phase);
      im += Math.sin(phase);
    }
    out[i] = (re * re + im * im) / doors.length;
  }
  return out;
}

/** Pearson correlation of two equal-length arrays (returns 0 on zero variance). */
export function pearsonCorrelation(a: ArrayLike<number>, b: ArrayLike<number>, count = a.length): number {
  const n = Math.min(count, a.length, b.length);
  if (n === 0) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i += 1) {
    sumA += a[i] ?? 0;
    sumB += b[i] ?? 0;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = (a[i] ?? 0) - meanA;
    const db = (b[i] ?? 0) - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA <= 1e-20 || varB <= 1e-20) return 0;
  return cov / Math.sqrt(varA * varB);
}

/** Read a probe amplitude directly from a 160x80 pressure snapshot. */
export function probeAmplitude(pressure: Float32Array, i: number): number {
  const x = probeX(i);
  if (x >= FDTD_GRID_WIDTH) return 0;
  return pressure[ACOUSTIC_PROBE_Y * FDTD_GRID_WIDTH + x] ?? 0;
}

export class DiffractionProbeBank {
  /** Accumulated squared pressure per probe over the sampling window. */
  private readonly sumSquares = new Float32Array(ACOUSTIC_PROBE_COUNT);
  private readonly measuredIntensity = new Float32Array(ACOUSTIC_PROBE_COUNT);
  private readonly reference = new Float32Array(ACOUSTIC_PROBE_COUNT);
  private sampleCount = 0;

  public reset(): void {
    this.sumSquares.fill(0);
    this.measuredIntensity.fill(0);
    this.reference.fill(0);
    this.sampleCount = 0;
  }

  /** Accumulate one full-resolution pressure frame into the RMS window. */
  public accumulate(pressure: Float32Array): void {
    for (let i = 0; i < ACOUSTIC_PROBE_COUNT; i += 1) {
      const p = probeAmplitude(pressure, i);
      this.sumSquares[i] = this.sumSquares[i]! + p * p;
    }
    this.sampleCount += 1;
  }

  /** Freeze the windowed RMS into `measuredIntensity` (intensity = mean square). */
  public finalize(): Float32Array {
    const n = Math.max(1, this.sampleCount);
    for (let i = 0; i < ACOUSTIC_PROBE_COUNT; i += 1) {
      this.measuredIntensity[i] = this.sumSquares[i]! / n;
    }
    return this.measuredIntensity;
  }

  public buildReference(doors: readonly DoorCell[], k: number): Float32Array {
    return singleDoorReference(doors, k, this.reference);
  }

  public getMeasured(): Float32Array {
    return this.measuredIntensity;
  }

  public getReference(): Float32Array {
    return this.reference;
  }

  /** Pearson correlation between measured intensity and the reference. */
  public correlation(): number {
    return pearsonCorrelation(this.measuredIntensity, this.reference, ACOUSTIC_PROBE_COUNT);
  }

  public copyMeasuredTo(out: Float32Array): Float32Array {
    out.set(this.measuredIntensity.subarray(0, Math.min(out.length, ACOUSTIC_PROBE_COUNT)));
    return out;
  }

  public copyReferenceTo(out: Float32Array): Float32Array {
    out.set(this.reference.subarray(0, Math.min(out.length, ACOUSTIC_PROBE_COUNT)));
    return out;
  }

  public get probeCount(): number {
    return ACOUSTIC_PROBE_COUNT;
  }

  public get samples(): number {
    return this.sampleCount;
  }
}
