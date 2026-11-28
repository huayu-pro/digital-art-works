/**
 * Round 14 Mode 3 — Durand–Kerner root finder for the 活字剧场.
 *
 * Everything is preallocated at construction: the real/imaginary root arrays,
 * the next-step scratch and the trajectory ring. The solver advances in
 * caller-sized batches so the instrument can spread a 120+ iteration solve
 * across animation frames without blocking the main thread.
 *
 * Convergence is never assumed: a root set is only reported as converged once
 * at least `MIN_ITERATIONS` (120) iterations have run *and* every
 * |p(root)| <= 1e-8. If the safe cap is reached first the result is reported
 * as unconverged with the true iteration count and residuals.
 */

export const DK_MIN_ITERATIONS = 120;
export const DK_MAX_ITERATIONS = 512;
export const DK_RESIDUAL_EPS = 1e-8;

export interface DkRoot {
  readonly re: number;
  readonly im: number;
  readonly residual: number;
}

export interface DurandKernerSnapshot {
  readonly coefficients: readonly number[];
  readonly roots: readonly DkRoot[];
  readonly iterations: number;
  readonly maxResidual: number;
  readonly converged: boolean;
  readonly complete: boolean;
}

/** x^5 - 1, written as explicit ascending coefficients (never pre-written roots). */
export const DEFAULT_DK_COEFFICIENTS: readonly number[] = [-1, 0, 0, 0, 0, 1];

export class DurandKernerSession {
  private readonly capacity: number;
  private degree = 0;
  private coeffs: Float64Array;
  private zRe: Float64Array;
  private zIm: Float64Array;
  private nextRe: Float64Array;
  private nextIm: Float64Array;
  private residual: Float64Array;
  private readonly pScratch = new Float64Array(2);
  private readonly trajectory: Float64Array;
  private iterations = 0;
  private converged = false;
  private complete = false;
  private maxResidual = Infinity;
  /** Monotone version, bumped whenever the root set changes materially. */
  private version = 0;

  public constructor(maxDegree = 8) {
    this.capacity = Math.max(1, Math.floor(maxDegree));
    this.coeffs = new Float64Array(this.capacity + 1);
    this.zRe = new Float64Array(this.capacity);
    this.zIm = new Float64Array(this.capacity);
    this.nextRe = new Float64Array(this.capacity);
    this.nextIm = new Float64Array(this.capacity);
    this.residual = new Float64Array(this.capacity);
    this.trajectory = new Float64Array(DK_MAX_ITERATIONS * this.capacity * 2);
    if (this.capacity >= 5) this.load(DEFAULT_DK_COEFFICIENTS);
    else this.load([-1, 0, 1]);
  }

  /** Loads ascending coefficients `[a0, a1, … an]` for a0 + a1 x + … + an x^n. */
  public load(coefficients: readonly number[]): void {
    const n = coefficients.length - 1;
    if (n < 1) throw new Error("Durand–Kerner needs a polynomial of degree >= 1");
    if (n > this.capacity) throw new Error(`Durand–Kerner capacity is degree ${this.capacity}, got ${n}`);
    const lead = coefficients[n] ?? 0;
    if (!Number.isFinite(lead) || Math.abs(lead) < 1e-14) {
      throw new Error("Durand–Kerner leading coefficient must be non-zero and finite");
    }
    this.degree = n;
    this.coeffs.fill(0);
    for (let k = 0; k <= n; k += 1) {
      const c = coefficients[k] ?? 0;
      if (!Number.isFinite(c)) throw new Error("Durand–Kerner coefficients must be finite");
      this.coeffs[k] = c / lead;
    }
    this.iterations = 0;
    this.converged = false;
    this.complete = false;
    this.maxResidual = Infinity;
    this.version += 1;
    this.seed();
    this.evaluateResiduals();
  }

  private seed(): void {
    const n = this.degree;
    let radius = 1;
    for (let k = 0; k < n; k += 1) radius = Math.max(radius, 1 + Math.abs(this.coeffs[k] ?? 0));
    const theta0 = 0.234567891;
    for (let k = 0; k < n; k += 1) {
      const angle = (2 * Math.PI * k) / n + theta0;
      const r = radius * (0.45 + (0.15 * (k + 1)) / n);
      this.zRe[k] = r * Math.cos(angle);
      this.zIm[k] = r * Math.sin(angle);
    }
  }

  /** p(z) by Horner in place, returns [re, im] into the scratch pair. */
  private evaluateAt(re: number, im: number, out: Float64Array, offset: number): void {
    let pr = 0;
    let pi = 0;
    for (let k = this.degree; k >= 0; k -= 1) {
      const c = this.coeffs[k] ?? 0;
      const nr = pr * re - pi * im + c;
      const ni = pr * im + pi * re;
      pr = nr;
      pi = ni;
    }
    out[offset] = pr;
    out[offset + 1] = pi;
  }

  private evaluateResiduals(): void {
    let worst = 0;
    for (let k = 0; k < this.degree; k += 1) {
      this.evaluateAt(this.zRe[k]!, this.zIm[k]!, this.pScratch, 0);
      const pr = this.pScratch[0] ?? 0;
      const pi = this.pScratch[1] ?? 0;
      const mag = Math.hypot(pr, pi);
      this.residual[k] = mag;
      if (mag > worst) worst = mag;
    }
    this.maxResidual = worst;
  }

  /**
   * Advances at most `batch` iterations. Returns true when the root set moved,
   * so the caller only re-lays out MSDF text when something actually changed.
   */
  public step(batch = 1): boolean {
    if (this.complete) return false;
    let moved = false;
    for (let b = 0; b < batch && !this.complete; b += 1) {
      if (this.iterations >= DK_MAX_ITERATIONS) {
        this.complete = true;
        this.converged = false;
        break;
      }
      this.iterations += 1;
      let maxDelta = 0;
      for (let k = 0; k < this.degree; k += 1) {
        this.evaluateAt(this.zRe[k]!, this.zIm[k]!, this.pScratch, 0);
        const pRe = this.pScratch[0] ?? 0;
        const pIm = this.pScratch[1] ?? 0;
        let dRe = 1;
        let dIm = 0;
        for (let j = 0; j < this.degree; j += 1) {
          if (j === k) continue;
          const sr = this.zRe[k]! - this.zRe[j]!;
          const si = this.zIm[k]! - this.zIm[j]!;
          const nr = dRe * sr - dIm * si;
          const ni = dRe * si + dIm * sr;
          dRe = nr;
          dIm = ni;
        }
        const denom = dRe * dRe + dIm * dIm;
        let qRe: number;
        let qIm: number;
        if (denom < 1e-30) {
          qRe = pRe * 1e12;
          qIm = pIm * 1e12;
        } else {
          qRe = (pRe * dRe + pIm * dIm) / denom;
          qIm = (pIm * dRe - pRe * dIm) / denom;
        }
        this.nextRe[k] = this.zRe[k]! - qRe;
        this.nextIm[k] = this.zIm[k]! - qIm;
        const delta = Math.hypot(qRe, qIm);
        if (delta > maxDelta) maxDelta = delta;
      }
      for (let k = 0; k < this.degree; k += 1) {
        if (this.zRe[k] !== this.nextRe[k] || this.zIm[k] !== this.nextIm[k]) moved = true;
        this.zRe[k] = this.nextRe[k]!;
        this.zIm[k] = this.nextIm[k]!;
      }
      this.recordTrajectory();
      this.evaluateResiduals();
      if (this.iterations >= DK_MIN_ITERATIONS && this.maxResidual <= DK_RESIDUAL_EPS) {
        this.converged = true;
        this.complete = true;
      } else if (maxDelta < 1e-15 && this.iterations >= DK_MIN_ITERATIONS) {
        // Stalled before reaching the residual target: report honestly.
        this.complete = true;
        this.converged = this.maxResidual <= DK_RESIDUAL_EPS;
      }
    }
    if (moved) this.version += 1;
    return moved;
  }

  private recordTrajectory(): void {
    const n = this.degree;
    const base = (this.iterations - 1) * this.capacity * 2;
    if (base < 0 || base + n * 2 > this.trajectory.length) return;
    for (let k = 0; k < n; k += 1) {
      this.trajectory[base + k * 2] = this.zRe[k]!;
      this.trajectory[base + k * 2 + 1] = this.zIm[k]!;
    }
  }

  /** Runs to completion in one call (still batched internally). */
  public solveAll(batch = 16): void {
    while (!this.complete) this.step(batch);
  }

  public get currentVersion(): number {
    return this.version;
  }

  public get trajectoryBuffer(): Float64Array {
    return this.trajectory;
  }

  public snapshot(): DurandKernerSnapshot {
    const roots: DkRoot[] = [];
    for (let k = 0; k < this.degree; k += 1) {
      roots.push({ re: this.zRe[k]!, im: this.zIm[k]!, residual: this.residual[k] ?? Infinity });
    }
    const coefficients: number[] = [];
    const lead = this.coeffs[this.degree] ?? 0;
    for (let k = 0; k <= this.degree; k += 1) coefficients.push((this.coeffs[k] ?? 0) * lead);
    return {
      coefficients,
      roots,
      iterations: this.iterations,
      maxResidual: this.maxResidual,
      converged: this.converged,
      complete: this.complete,
    };
  }
}

/** Formats a root as `a ± bi` with fixed precision, for MSDF typesetting. */
export function formatDkRoot(root: DkRoot, digits = 5): string {
  const re = root.re.toFixed(digits);
  const im = Math.abs(root.im).toFixed(digits);
  return `${re} ${root.im < 0 ? "-" : "+"} ${im}i`;
}
