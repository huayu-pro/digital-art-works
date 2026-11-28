/**
 * Round 14 Mode 3 — 轨迹注墨 · 盒计数熵.
 *
 * The ink buffer starts empty: H[0] = 0 means "no trajectory has been
 * injected yet", not "the entropy is zero". Finite deterministic batches of
 * Mandelbrot escape trajectories stamp the cells they actually visit into a
 * reused count buffer; the box-counting dimension and Shannon entropy are then
 * measured from that buffer.
 *
 * Nothing is precomputed: when too few samples or scales exist the dimension is
 * reported as `null` (未收敛/样本不足) rather than a hardcoded value.
 */

export const FRACTAL_DEFAULT_SIZE = 256;
export const FRACTAL_MIN_SCALES = 3;

export interface BoxScale {
  readonly box: number;
  readonly occupied: number;
}

export interface FractalSnapshot {
  readonly size: number;
  readonly injectedPixels: number;
  readonly uniqueCells: number;
  readonly totalInk: number;
  readonly entropyBits: number;
  readonly boxScales: readonly BoxScale[];
  readonly dimension: number | null;
  readonly dimensionConfidence: number;
  readonly sampleSufficient: boolean;
  readonly reason: string;
}

export interface FractalInjectionOptions {
  /** Parameter-plane rectangle (reMin, reMax, imMin, imMax). */
  readonly view?: readonly [number, number, number, number];
  readonly maxIterations?: number;
}

export class FractalTrajectorySession {
  public readonly size: number;
  private readonly counts: Uint32Array;
  private cursor = 0;
  private injectedPixels = 0;
  private totalInk = 0;
  private readonly boxScalesScratch: BoxScale[] = [];

  public constructor(size = FRACTAL_DEFAULT_SIZE) {
    this.size = Math.max(32, Math.floor(size));
    this.counts = new Uint32Array(this.size * this.size);
  }

  public reset(): void {
    this.counts.fill(0);
    this.cursor = 0;
    this.injectedPixels = 0;
    this.totalInk = 0;
  }

  public get inkCounts(): Uint32Array {
    return this.counts;
  }

  /**
   * Injects the trajectories of `batch` parameter samples. Samples walk a
   * deterministic row-major grid, so a partially rendered view is reproducible.
   */
  public injectBatch(batch: number, options: FractalInjectionOptions = {}): number {
    const [reMin, reMax, imMin, imMax] = options.view ?? [-2.2, 0.8, -1.25, 1.25];
    const maxIterations = Math.max(8, Math.min(512, options.maxIterations ?? 80));
    const total = this.size * this.size;
    const n = Math.max(0, Math.min(batch, total - this.cursor));
    for (let i = 0; i < n; i += 1) {
      const index = this.cursor + i;
      const gx = index % this.size;
      const gy = Math.floor(index / this.size);
      const cr = reMin + ((reMax - reMin) * (gx + 0.5)) / this.size;
      const ci = imMin + ((imMax - imMin) * (gy + 0.5)) / this.size;
      this.injectTrajectory(cr, ci, maxIterations);
    }
    this.cursor += n;
    this.injectedPixels += n;
    return n;
  }

  public get complete(): boolean {
    return this.cursor >= this.size * this.size;
  }

  /** Stamps every visited point of one orbit into the ink buffer. */
  private injectTrajectory(cr: number, ci: number, maxIterations: number): void {
    let zr = 0;
    let zi = 0;
    const span = 2.2;
    for (let iter = 0; iter < maxIterations; iter += 1) {
      const zr2 = zr * zr;
      const zi2 = zi * zi;
      if (zr2 + zi2 > 16) break;
      const gx = Math.floor(((zr + span) / (2 * span)) * this.size);
      const gy = Math.floor(((zi + span) / (2 * span)) * this.size);
      if (gx >= 0 && gy >= 0 && gx < this.size && gy < this.size) {
        const cell = gy * this.size + gx;
        this.counts[cell] = (this.counts[cell] ?? 0) + 1;
        this.totalInk += 1;
      }
      const nzr = zr2 - zi2 + cr;
      const nzi = 2 * zr * zi + ci;
      zr = nzr;
      zi = nzi;
    }
  }

  /**
   * Box-counting dimension of an arbitrary occupancy mask. `mask[i]` is truthy
   * when cell i is occupied. Pure, so a Cantor/square fixture can be tested
   * without running the Mandelbrot sampler.
   */
  public static boxDimension(mask: ArrayLike<number>, size: number): { scales: BoxScale[]; dimension: number | null; confidence: number } {
    const scales: BoxScale[] = [];
    const points: { x: number; y: number }[] = [];
    for (let box = 1; box <= size; box *= 2) {
      const nx = Math.ceil(size / box);
      let occupied = 0;
      for (let by = 0; by < nx; by += 1) {
        for (let bx = 0; bx < nx; bx += 1) {
          let hit = false;
          for (let y = by * box; y < Math.min(size, (by + 1) * box) && !hit; y += 1) {
            for (let x = bx * box; x < Math.min(size, (bx + 1) * box); x += 1) {
              if ((mask[y * size + x] ?? 0) !== 0) {
                hit = true;
                break;
              }
            }
          }
          if (hit) occupied += 1;
        }
      }
      if (occupied === 0) continue;
      scales.push({ box, occupied });
      points.push({ x: Math.log(1 / box), y: Math.log(occupied) });
    }
    if (points.length < FRACTAL_MIN_SCALES) return { scales, dimension: null, confidence: 0 };
    // Least-squares slope of log N vs log(1/L).
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    for (const p of points) {
      sumX += p.x;
      sumY += p.y;
      sumXX += p.x * p.x;
      sumXY += p.x * p.y;
    }
    const n = points.length;
    const denom = n * sumXX - sumX * sumX;
    if (Math.abs(denom) < 1e-12) return { scales, dimension: null, confidence: 0 };
    const slope = (n * sumXY - sumX * sumY) / denom;
    // Residual-based confidence in [0, 1]: 1 means every point lies on the line.
    let sse = 0;
    let sst = 0;
    const meanY = sumY / n;
    for (const p of points) {
      const predicted = slope * p.x + (sumY - slope * sumX) / n;
      sse += (p.y - predicted) * (p.y - predicted);
      sst += (p.y - meanY) * (p.y - meanY);
    }
    const r2 = sst > 1e-12 ? 1 - sse / sst : 1;
    const confidence = Math.max(0, Math.min(1, r2));
    return { scales, dimension: Number.isFinite(slope) ? slope : null, confidence };
  }

  /** Shannon entropy (bits) of the ink distribution over occupied cells. */
  public entropyBits(): number {
    if (this.totalInk <= 0) return 0;
    let h = 0;
    for (const c of this.counts) {
      if (c <= 0) continue;
      const p = c / this.totalInk;
      h -= p * Math.log2(p);
    }
    return h;
  }

  public snapshot(): FractalSnapshot {
    const { scales, dimension, confidence } = FractalTrajectorySession.boxDimension(this.counts, this.size);
    let unique = 0;
    for (const c of this.counts) if (c > 0) unique += 1;
    this.boxScalesScratch.length = 0;
    this.boxScalesScratch.push(...scales);
    const sampleSufficient = this.injectedPixels >= this.size * this.size * 0.25 && unique >= 32;
    let reason = "ok";
    if (this.injectedPixels === 0) reason = "no-trajectory";
    else if (!sampleSufficient) reason = "insufficient-samples";
    else if (dimension === null) reason = "insufficient-scales";
    return {
      size: this.size,
      injectedPixels: this.injectedPixels,
      uniqueCells: unique,
      totalInk: this.totalInk,
      entropyBits: this.entropyBits(),
      boxScales: [...this.boxScalesScratch],
      dimension: sampleSufficient ? dimension : null,
      dimensionConfidence: confidence,
      sampleSufficient,
      reason,
    };
  }
}
