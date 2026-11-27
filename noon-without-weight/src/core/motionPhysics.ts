/**
 * Silky critically-damped dynamics for NOON WITHOUT WEIGHT.
 * Every motion breathes with unhurried silk buoyancy — ZERO rubber bounce or stiff linear snaps.
 */

export const PHI = 1.61803398875;
export const GOLDEN_ANGLE = 2.3999632297;

export interface SpringConfig {
  readonly k: number;
  readonly d: number;
}

/** Graceful upward lift when sunlit pointer glides near optical forms. */
export const LEVITATE_SOFT: SpringConfig = { k: 118, d: 19.2 } as const;

/** Unhurried silk-in-warm-air drift for light sources and autonomous penumbras. */
export const SILK_DRIFT: SpringConfig = { k: 62, d: 16.5 } as const;

/** Warm expansive pulse for optical tides and breath-coupled blooms. */
export const RESONANT_TIDE: SpringConfig = { k: 165, d: 21.0 } as const;

const MAX_DT = 0.05;
const MAX_SUBSTEP = 1 / 120;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Frame-rate independent exponential smoothing for ultra-soft parameter tracking. */
export function expDamp(current: number, target: number, rate: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-rate * Math.max(0, dt)));
}

/** Asymptotic velvety limiter: smoothly caps magnitude without hard clipping knees. */
export function softClampSigned(value: number, limit: number): number {
  if (limit <= 0) return 0;
  return limit * Math.tanh(value / limit);
}

/** Sub-stepped 1D critically-damped spring with velvety stability across any refresh rate. */
export class Spring1D {
  public value: number;
  public velocity = 0;
  public target: number;
  private config: SpringConfig;

  public constructor(initial: number, config: SpringConfig = SILK_DRIFT) {
    this.value = initial;
    this.target = initial;
    this.config = config;
  }

  public setConfig(config: SpringConfig): void {
    this.config = config;
  }

  public setTarget(target: number): void {
    this.target = target;
  }

  public snap(value: number): void {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  public impulse(deltaVelocity: number): void {
    this.velocity += deltaVelocity;
  }

  public step(dt: number): number {
    const safeDt = clamp(dt, 0, MAX_DT);
    if (safeDt === 0) return this.value;

    const steps = Math.max(1, Math.ceil(safeDt / MAX_SUBSTEP));
    const h = safeDt / steps;
    const { k, d } = this.config;

    for (let i = 0; i < steps; i++) {
      const displacement = this.value - this.target;
      const acceleration = -k * displacement - d * this.velocity;
      this.velocity += acceleration * h;
      this.value += this.velocity * h;
    }

    return this.value;
  }

  public isSettled(epsilon = 0.001): boolean {
    return Math.abs(this.value - this.target) < epsilon && Math.abs(this.velocity) < epsilon;
  }
}

/** Sub-stepped 2D silk spring for light sources, lenses, and floating optical vectors. */
export class Spring2D {
  public readonly xSpring: Spring1D;
  public readonly ySpring: Spring1D;

  public constructor(x: number, y: number, config: SpringConfig = SILK_DRIFT) {
    this.xSpring = new Spring1D(x, config);
    this.ySpring = new Spring1D(y, config);
  }

  public get x(): number {
    return this.xSpring.value;
  }

  public get y(): number {
    return this.ySpring.value;
  }

  public get vx(): number {
    return this.xSpring.velocity;
  }

  public get vy(): number {
    return this.ySpring.velocity;
  }

  public setTarget(x: number, y: number): void {
    this.xSpring.setTarget(x);
    this.ySpring.setTarget(y);
  }

  public snap(x: number, y: number): void {
    this.xSpring.snap(x);
    this.ySpring.snap(y);
  }

  public step(dt: number): { readonly x: number; readonly y: number } {
    return {
      x: this.xSpring.step(dt),
      y: this.ySpring.step(dt),
    };
  }
}
