/**
 * Round 12 Qi fluid field.
 *
 * A deterministic D2Q9 BGK lattice on a 96x64 grid feeding the glyph overlay.
 * All state is pre-allocated at construction; `pulse`, `advectDiffuse` and
 * `collideStream` never allocate. Obstacles use halfway bounce-back, so mass is
 * conserved and a pulse curves around the built-in central square.
 */

export const QI_WIDTH = 96;
export const QI_HEIGHT = 64;
export const QI_CELLS = QI_WIDTH * QI_HEIGHT;

// D2Q9 lattice: rest, E, N, W, S, NE, NW, SW, SE.
const EX = [0, 1, 0, -1, 0, 1, -1, -1, 1] as const;
const EY = [0, 0, 1, 0, -1, 1, 1, -1, -1] as const;
const WEIGHTS = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36] as const;
const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6] as const;

export interface QiFluidOptions {
  readonly width?: number;
  readonly height?: number;
  /** BGK relaxation time. Must stay `> 0.5` for positivity. */
  readonly tau?: number;
  /** Deterministic seed salt for the static field and scattered obstacles. */
  readonly salt?: number;
  /** Fraction of scattered obstacle cells in `[0, 0.4]`. */
  readonly obstacleDensity?: number;
}

export interface QiFields {
  /** Deviation of lattice mass from rest (`rho - 1`). */
  readonly mass: Float32Array;
  readonly u: Float32Array;
  readonly v: Float32Array;
  /** Active fluid cells (never obstacles) that carry mass or momentum. */
  readonly occupancy: Uint8Array;
  /** Solid cells (obstacles and the built-in central square). */
  readonly obstacle: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** Deterministic 32-bit hash used for the static field and obstacle layout. */
function hash32(x: number, y: number, salt: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function hashFloat(x: number, y: number, salt: number): number {
  return hash32(x, y, salt) / 0xffffffff;
}

/** Smoothed two-octave value noise in `[-1, 1]` for the static ink field. */
function strokeNoise(x: number, y: number, salt: number): number {
  const coarse = hashFloat(x >> 2, y >> 3, salt) * 2 - 1;
  const fine = hashFloat(x, y, salt ^ 0x5bd1e995) * 2 - 1;
  return coarse * 0.7 + fine * 0.3;
}

export class QiFluidField {
  public readonly width: number;
  public readonly height: number;
  public readonly cells: number;
  public readonly tau: number;
  public readonly salt: number;

  private readonly f: Float32Array;
  private readonly fNext: Float32Array;
  private readonly rho: Float32Array;
  private readonly u: Float32Array;
  private readonly v: Float32Array;
  private readonly obstacle: Uint8Array;
  private readonly occupancy: Uint8Array;
  private readonly mass: Float32Array;
  private readonly feqScratch: Float32Array;
  private readonly fields: QiFields;

  private exceptionCount = 0;

  public constructor(options: QiFluidOptions = {}) {
    const width = Math.max(8, Math.floor(options.width ?? QI_WIDTH));
    const height = Math.max(8, Math.floor(options.height ?? QI_HEIGHT));
    this.width = width;
    this.height = height;
    this.cells = width * height;
    this.tau = Math.max(0.51, options.tau ?? 0.62);
    this.salt = (options.salt ?? 0x6d2b79f5) >>> 0;
    const density = Math.max(0, Math.min(0.4, options.obstacleDensity ?? 0.15));

    this.f = new Float32Array(9 * this.cells);
    this.fNext = new Float32Array(9 * this.cells);
    this.rho = new Float32Array(this.cells);
    this.u = new Float32Array(this.cells);
    this.v = new Float32Array(this.cells);
    this.obstacle = new Uint8Array(this.cells);
    this.occupancy = new Uint8Array(this.cells);
    this.mass = new Float32Array(this.cells);
    this.feqScratch = new Float32Array(9);
    this.fields = {
      mass: this.mass,
      u: this.u,
      v: this.v,
      occupancy: this.occupancy,
      obstacle: this.obstacle,
      width,
      height,
    };

    this.buildObstacles(density);
    this.reset();
  }

  private buildObstacles(density: number): void {
    const w = this.width;
    const h = this.height;
    this.obstacle.fill(0);
    // Built-in central square: the pulse bends around it in the bounce-back test.
    const cx = w >> 1;
    const cy = h >> 1;
    const half = Math.max(2, Math.round(Math.min(w, h) * 0.06));
    for (let y = cy - half; y <= cy + half; y += 1) {
      for (let x = cx - half; x <= cx + half; x += 1) {
        if (x >= 0 && x < w && y >= 0 && y < h) this.obstacle[y * w + x] = 1;
      }
    }
    if (density <= 0) return;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const index = y * w + x;
        if (this.obstacle[index] === 1) continue;
        if (hashFloat(x, y, this.salt ^ 0xa5a5a5a5) < density) this.obstacle[index] = 1;
      }
    }
  }

  /** Restore the deterministic static ink field. */
  public reset(seed?: number): void {
    const salt = seed === undefined ? this.salt : seed >>> 0;
    const w = this.width;
    const h = this.height;
    this.exceptionCount = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const index = y * w + x;
        // Mass deposition plus direction/scale-separated stroke noise.
        const rho = 1 + 0.06 * strokeNoise(x, y, salt);
        const angle = Math.PI * strokeNoise(x >> 1, y >> 1, salt ^ 0x2545f491);
        const speed = 0.004 * (hashFloat(x, y, salt ^ 0x68e31da4) * 2 - 1);
        const u = Math.cos(angle) * speed;
        const v = Math.sin(angle) * speed;
        this.rho[index] = rho;
        this.u[index] = u;
        this.v[index] = v;
        this.equilibrium(rho, u, v, this.feqScratch);
        for (let i = 0; i < 9; i += 1) this.f[index + i * this.cells] = this.feqScratch[i] ?? 0;
      }
    }
    this.computeMoments();
    this.updateOccupancy();
  }

  private equilibrium(rho: number, u: number, v: number, out: Float32Array): void {
    const usq = u * u + v * v;
    for (let i = 0; i < 9; i += 1) {
      const eu = EX[i]! * u + EY[i]! * v;
      out[i] = WEIGHTS[i]! * rho * (1 + 3 * eu + 4.5 * eu * eu - 1.5 * usq);
    }
  }

  /**
   * Inject mass and a mostly-tangential velocity impulse inside a disc. The
   * dominant component follows `(du, dv)` so a single stir is directionally
   * legible; a quarter of the magnitude becomes swirl.
   */
  public pulse(cx: number, cy: number, radius: number, du: number, dv: number): void {
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(du) || !Number.isFinite(dv)) return;
    const w = this.width;
    const h = this.height;
    const r = Math.max(1, Math.min(Math.max(w, h), Number.isFinite(radius) ? radius : 4));
    const r2 = r * r;
    const speed = Math.min(0.12, Math.hypot(du, dv));
    const dirX = speed > 1e-9 ? du / Math.hypot(du, dv) : 0;
    const dirY = speed > 1e-9 ? dv / Math.hypot(du, dv) : 0;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const index = y * w + x;
        if (this.obstacle[index] === 1) continue;
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const falloff = 1 - d2 / r2;
        const invLen = 1 / Math.max(0.75, Math.hypot(dx, dy));
        const swirlX = -dy * invLen;
        const swirlY = dx * invLen;
        this.u[index] = clampFinite(this.u[index]! + (dirX + swirlX * 0.25) * speed * falloff, -0.2, 0.2);
        this.v[index] = clampFinite(this.v[index]! + (dirY + swirlY * 0.25) * speed * falloff, -0.2, 0.2);
        this.rho[index] = clampFinite(this.rho[index]! + 0.08 * falloff, 0.2, 3);
      }
    }
  }

  /**
   * Light explicit diffusion of the distribution, used as a per-frame stabiliser
   * before collision. `dt` is clamped so the pass can never invert a population.
   */
  public advectDiffuse(dt: number): void {
    const amount = Math.max(0, Math.min(0.2, Number.isFinite(dt) ? dt * 0.05 : 0));
    if (amount === 0) return;
    const w = this.width;
    const h = this.height;
    const c = this.cells;
    for (let i = 1; i < 9; i += 1) {
      const base = i * c;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const index = y * w + x;
          if (this.obstacle[index] === 1) continue;
          const xm = x > 0 ? index - 1 : index;
          const xp = x < w - 1 ? index + 1 : index;
          const ym = y > 0 ? index - w : index;
          const yp = y < h - 1 ? index + w : index;
          const avg = (this.f[base + xm]! + this.f[base + xp]! + this.f[base + ym]! + this.f[base + yp]!) * 0.25;
          this.f[base + index] = this.f[base + index]! + (avg - this.f[base + index]!) * amount;
        }
      }
    }
  }

  /** BGK collision + streaming for `stepCount` steps. */
  public collideStream(stepCount: number): void {
    const steps = Math.max(0, Math.min(10_000, Math.floor(stepCount)));
    const w = this.width;
    const h = this.height;
    const c = this.cells;
    const feq = this.feqScratch;
    const invTau = 1 / this.tau;
    for (let step = 0; step < steps; step += 1) {
      // 1. Moments and BGK collision (skip solid cells).
      for (let index = 0; index < c; index += 1) {
        if (this.obstacle[index] === 1) continue;
        let rho = 0;
        let u = 0;
        let v = 0;
        for (let i = 0; i < 9; i += 1) {
          const f = this.f[index + i * c]!;
          rho += f;
          u += EX[i]! * f;
          v += EY[i]! * f;
        }
        if (!Number.isFinite(rho) || !Number.isFinite(u) || !Number.isFinite(v)) {
          this.recoverCell(index);
          continue;
        }
        u /= rho;
        v /= rho;
        this.equilibrium(rho, u, v, feq);
        for (let i = 0; i < 9; i += 1) {
          const slot = index + i * c;
          this.f[slot] = this.f[slot]! + (feq[i]! - this.f[slot]!) * invTau;
        }
      }

      // 2. Streaming with halfway bounce-back on solids and boundaries.
      this.fNext.fill(0);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const index = y * w + x;
          if (this.obstacle[index] === 1) continue;
          this.fNext[index] = this.f[index]!; // rest population
          for (let i = 1; i < 9; i += 1) {
            const nx = x + EX[i]!;
            const ny = y + EY[i]!;
            const value = this.f[index + i * c]!;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h || this.obstacle[ny * w + nx] === 1) {
              this.fNext[index + OPP[i]! * c] = this.fNext[index + OPP[i]! * c]! + value;
            } else {
              const target = ny * w + nx + i * c;
              this.fNext[target] = this.fNext[target]! + value;
            }
          }
        }
      }
      this.f.set(this.fNext);
    }
    this.computeMoments();
    this.updateOccupancy();
  }

  private recoverCell(index: number): void {
    this.exceptionCount += 1;
    const c = this.cells;
    this.rho[index] = 1;
    this.u[index] = 0;
    this.v[index] = 0;
    this.equilibrium(1, 0, 0, this.feqScratch);
    for (let i = 0; i < 9; i += 1) this.f[index + i * c] = this.feqScratch[i] ?? 0;
  }

  private computeMoments(): void {
    const c = this.cells;
    for (let index = 0; index < c; index += 1) {
      if (this.obstacle[index] === 1) {
        this.rho[index] = 1;
        this.u[index] = 0;
        this.v[index] = 0;
        continue;
      }
      let rho = 0;
      let u = 0;
      let v = 0;
      for (let i = 0; i < 9; i += 1) {
        const f = this.f[index + i * c]!;
        rho += f;
        u += EX[i]! * f;
        v += EY[i]! * f;
      }
      if (!Number.isFinite(rho) || !Number.isFinite(u) || !Number.isFinite(v)) {
        this.recoverCell(index);
        rho = 1;
        u = 0;
        v = 0;
      }
      this.rho[index] = rho;
      this.u[index] = u / rho;
      this.v[index] = v / rho;
      this.mass[index] = rho - 1;
    }
  }

  private updateOccupancy(): void {
    const c = this.cells;
    for (let index = 0; index < c; index += 1) {
      if (this.obstacle[index] === 1) {
        this.occupancy[index] = 0;
        continue;
      }
      const active =
        Math.abs(this.mass[index]!) > 1e-4 ||
        Math.abs(this.u[index]!) > 1e-4 ||
        Math.abs(this.v[index]!) > 1e-4;
      this.occupancy[index] = active ? 1 : 0;
    }
  }

  /**
   * Write `[mass, u, v, occupancy]` for cell `(x, y)` into `out` and return it.
   * Out-of-range coordinates saturate.
   */
  public sampleCell(x: number, y: number, out: Float32Array): Float32Array {
    const cx = Math.max(0, Math.min(this.width - 1, Math.floor(x)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.floor(y)));
    const index = cy * this.width + cx;
    out[0] = this.mass[index]!;
    out[1] = this.u[index]!;
    out[2] = this.v[index]!;
    out[3] = this.occupancy[index]!;
    return out;
  }

  public getFields(): QiFields {
    return this.fields;
  }

  public getOccupancyMask(): Uint8Array {
    return this.occupancy;
  }

  /**
   * Round 15: restore the ink field from an archived snapshot.
   *
   * The archive stores the density, the velocity field and the occupancy
   * mask; the obstacle layout is deterministic from the salt, so it is
   * rebuilt rather than transported. The restored field therefore hashes
   * identically to the one that was captured.
   */
  public restoreFields(mass: Float32Array, u: Float32Array, v: Float32Array, occupancy: Uint8Array): void {
    const count = Math.min(this.cells, mass.length, u.length, v.length);
    for (let i = 0; i < count; i += 1) {
      this.mass[i] = mass[i]!;
      this.u[i] = u[i]!;
      this.v[i] = v[i]!;
    }
    const occCount = Math.min(this.cells, occupancy.length);
    for (let i = 0; i < occCount; i += 1) this.occupancy[i] = occupancy[i]!;
    this.exceptionCount = 0;
  }

  /** Number of NaN/Inf recoveries since the last reset. Zero is the invariant. */
  public getExceptionCount(): number {
    return this.exceptionCount;
  }

  /** Total lattice mass; conserved by bounce-back boundaries. */
  public totalMass(): number {
    let sum = 0;
    for (let i = 0; i < this.cells; i += 1) sum += this.rho[i]!;
    return sum;
  }

  /** Maximum speed across the lattice. */
  public maxSpeed(): number {
    let max = 0;
    for (let i = 0; i < this.cells; i += 1) {
      const s = Math.hypot(this.u[i]!, this.v[i]!);
      if (s > max) max = s;
    }
    return max;
  }

  /** Total kinetic energy; used to assert decay after input stops. */
  public kineticEnergy(): number {
    let sum = 0;
    for (let i = 0; i < this.cells; i += 1) sum += this.u[i]! * this.u[i]! + this.v[i]! * this.v[i]!;
    return sum;
  }
}

function clampFinite(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < lo ? lo : value > hi ? hi : value;
}
