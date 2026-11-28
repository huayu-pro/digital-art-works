import {
  MMIO,
  SCALE_BOUNDARY_MACRO,
  SCALE_BOUNDARY_MESO,
  SCALE_BOUNDARY_MICRO,
  SCALE_FEATHER_HALF_WIDTH,
  SCALE_LOG10_MAX,
  SCALE_LOG10_MIN,
  SCALE_LOG_DEPTH_C,
  SCALE_LOG_DEPTH_INV_DENOM,
  SCALE_UNIFORM_BYTES,
  SCALE_Z_FAR,
  SCALE_Z_NEAR,
  SO4_OMEGA_REGISTERS,
  decodeLogDepth,
  encodeLogDepth,
  encodeQ8_8Signed,
  q4_12ToFloat,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";

export type ScaleRegimeName = "macro" | "meso" | "micro" | "planck";

export interface ScaleRegimeWeights {
  /** Relativistic Schwarzschild metric + 28 Mansions celestial sphere (+6 .. +2). */
  readonly macro: number;
  /** 4D SO(4) polychoron + Song courtyard architecture + VM memory (+2 .. -2). */
  readonly meso: number;
  /** MLS-MPM continuum mechanics (-2 .. -4). */
  readonly micro: number;
  /** Split-Step 2D FFT TDSE quantum wavefunction (-4 .. -6). */
  readonly planck: number;
}

export interface ScaleRenormalizerState {
  readonly log10Scale: number;
  readonly targetLog10Scale: number;
  readonly unitMeters: number;
  readonly decadeIndex: number;
  readonly decadeMantissa: number;
  readonly weights: ScaleRegimeWeights;
  readonly dominantRegime: ScaleRegimeName;
  readonly rsEffective: number;
  readonly observerREffective: number;
  readonly so4ProjectionBlend: number;
  readonly so4WSlice: number;
  readonly so4Angles: Float32Array;
  readonly so4Omegas: Float32Array;
  readonly logC: number;
  readonly invLogDenom: number;
  readonly zNear: number;
  readonly zFar: number;
}

export interface ScaleRenormalizerOptions {
  readonly initialLog10Scale?: number;
  readonly smoothingRate?: number;
  readonly featherHalfWidth?: number;
  readonly logC?: number;
  readonly zNear?: number;
  readonly zFar?: number;
}

/** C2 quintic Hermite smootherstep on [0, 1] with zero 1st and 2nd derivatives at endpoints. */
export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0.0, Math.min(1.0, (x - edge0) / (edge1 - edge0)));
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

export function clampLog10Scale(log10Scale: number): number {
  if (!Number.isFinite(log10Scale)) return 0.0;
  return Math.max(SCALE_LOG10_MIN, Math.min(SCALE_LOG10_MAX, log10Scale));
}

/**
 * Evaluate exact C2 partition-of-unity blend weights across the 12 orders of magnitude:
 *   Macro Relativistic (+6 .. +2)
 *   Meso 4D / Architecture / VM (+2 .. -2)
 *   Micro Continuum (-2 .. -4)
 *   Planck Quantum (-4 .. -6)
 *
 * Because all 3 feather bands are disjoint, `macro + meso + micro + planck === 1.0`
 * identically everywhere in [-6, +6] and `max(weights) >= 0.5`, preventing any black-frame
 * dip or abrupt regime pop during continuous infinite zoom.
 */
export function computeScaleWeights(
  log10Scale: number,
  featherHalfWidth = SCALE_FEATHER_HALF_WIDTH,
): ScaleRegimeWeights {
  const s = clampLog10Scale(log10Scale);
  const hw = Math.max(0.05, Math.min(0.95, featherHalfWidth));

  const tMacro = smootherstep(SCALE_BOUNDARY_MACRO - hw, SCALE_BOUNDARY_MACRO + hw, s);
  const tMeso = smootherstep(SCALE_BOUNDARY_MESO - hw, SCALE_BOUNDARY_MESO + hw, s);
  const tMicro = smootherstep(SCALE_BOUNDARY_MICRO - hw, SCALE_BOUNDARY_MICRO + hw, s);

  const macro = tMacro;
  const meso = Math.max(0.0, tMeso - tMacro);
  const micro = Math.max(0.0, tMicro - tMeso);
  const planck = Math.max(0.0, 1.0 - tMicro);

  return { macro, meso, micro, planck };
}

export function dominantScaleRegime(weights: ScaleRegimeWeights): ScaleRegimeName {
  if (weights.macro >= weights.meso && weights.macro >= weights.micro && weights.macro >= weights.planck) {
    return "macro";
  }
  if (weights.meso >= weights.micro && weights.meso >= weights.planck) {
    return "meso";
  }
  if (weights.micro >= weights.planck) {
    return "micro";
  }
  return "planck";
}

/**
 * 12-Order-of-Magnitude Continuous Scale Renormalization Controller (`log10Scale ∈ [-6.0, +6.0]`).
 *
 * Pre-allocates all mutable state and GPU uniform staging buffers at construction so hot-loop
 * `update()` and `packScaleUniform()` perform zero heap allocations.
 */
export class ScaleRenormalizer {
  private log10Scale: number;
  private targetLog10Scale: number;
  private readonly smoothingRate: number;
  private readonly featherHalfWidth: number;
  private readonly logC: number;
  private readonly zNear: number;
  private readonly zFar: number;
  private readonly invLogDenom: number;

  private readonly so4Angles = new Float32Array(6);
  private readonly so4Omegas = new Float32Array(6);
  private so4WSlice = 0.0;

  private readonly mutableWeights = { macro: 0, meso: 1, micro: 0, planck: 0 };
  private readonly uniformBuffer = new ArrayBuffer(SCALE_UNIFORM_BYTES);
  private readonly uniformView = new DataView(this.uniformBuffer);

  public constructor(options: ScaleRenormalizerOptions = {}) {
    this.log10Scale = clampLog10Scale(options.initialLog10Scale ?? 0.0);
    this.targetLog10Scale = this.log10Scale;
    this.smoothingRate = Math.max(0.1, options.smoothingRate ?? 8.0);
    this.featherHalfWidth = options.featherHalfWidth ?? SCALE_FEATHER_HALF_WIDTH;
    this.logC = options.logC ?? SCALE_LOG_DEPTH_C;
    this.zNear = options.zNear ?? SCALE_Z_NEAR;
    this.zFar = options.zFar ?? SCALE_Z_FAR;
    this.invLogDenom =
      this.logC === SCALE_LOG_DEPTH_C && this.zFar === SCALE_Z_FAR
        ? SCALE_LOG_DEPTH_INV_DENOM
        : 1.0 / Math.log2(this.logC * this.zFar + 1.0);
    this.recomputeWeights();
  }

  public get currentLog10Scale(): number {
    return this.log10Scale;
  }

  public get weights(): ScaleRegimeWeights {
    return this.mutableWeights;
  }

  public setTargetLog10Scale(log10Scale: number): void {
    this.targetLog10Scale = clampLog10Scale(log10Scale);
  }

  public jumpToLog10Scale(log10Scale: number): void {
    this.log10Scale = clampLog10Scale(log10Scale);
    this.targetLog10Scale = this.log10Scale;
    this.recomputeWeights();
  }

  /**
   * Round 12 camera hook: set the six SO(4) plane angles directly (wrapped to
   * `[-pi, pi]`). The next `update()` still integrates live MMIO omegas on top,
   * so orbit input and continuous spin compose instead of fighting.
   */
  public setSo4Angles(angles: ArrayLike<number>): void {
    for (let i = 0; i < 6; i += 1) {
      const value = angles[i];
      if (value === undefined || !Number.isFinite(value)) continue;
      this.so4Angles[i] = Math.atan2(Math.sin(value), Math.cos(value));
    }
  }

  /** Round 12 camera hook: set the SO(4) w-slice bias immediately. */
  public setSo4WSlice(w: number): void {
    if (Number.isFinite(w)) this.so4WSlice = Math.max(-2, Math.min(2, w));
  }

  public nudgeLog10Scale(deltaDecades: number): void {
    this.targetLog10Scale = clampLog10Scale(this.targetLog10Scale + deltaDecades);
  }

  /** Sync target scale directly from `TIANYUAN-16` MMIO `0x2008` (`SCALE_LOG10`, signed Q8.8). */
  public syncScaleFromMmio(ram: Uint16Array, immediate = false): void {
    const raw = ram[MMIO.SCALE_LOG10] ?? 0;
    const decoded = clampLog10Scale(q8_8ToFloat(raw));
    this.targetLog10Scale = decoded;
    if (immediate) {
      this.log10Scale = decoded;
      this.recomputeWeights();
    }
  }

  /** Write current scale back into `TIANYUAN-16` MMIO `0x2008` (`SCALE_LOG10`, signed Q8.8). */
  public writeScaleToMmio(ram: Uint16Array): void {
    ram[MMIO.SCALE_LOG10] = encodeQ8_8Signed(this.log10Scale);
  }

  /**
   * Zero-allocation per-frame step: advances exponential scale smoothing, updates partition-of-unity
   * weights, and integrates live 6-plane SO(4) angular velocities + w-slice from MMIO `0x2001..0x2007`.
   */
  public update(dtSec: number, ram?: Uint16Array, followMmioScale = false): ScaleRenormalizerState {
    const dt = Number.isFinite(dtSec) ? Math.max(0.0, Math.min(0.25, dtSec)) : 0.0;

    if (ram !== undefined) {
      if (followMmioScale) {
        this.syncScaleFromMmio(ram, false);
      }
      for (let i = 0; i < 6; i++) {
        const addr = SO4_OMEGA_REGISTERS[i] ?? MMIO.SO4_OMEGA_XY;
        const omega = q4_12ToFloat(ram[addr] ?? 0);
        this.so4Omegas[i] = omega;
        const nextAngle = (this.so4Angles[i] ?? 0) + omega * dt;
        // Wrap angles cleanly to [-pi, pi] to preserve long-run f32 trigonometric accuracy.
        this.so4Angles[i] = Math.atan2(Math.sin(nextAngle), Math.cos(nextAngle));
      }
      this.so4WSlice = q4_12ToFloat(ram[MMIO.SO4_W_SLICE] ?? 0);
    }

    const alpha = 1.0 - Math.exp(-this.smoothingRate * dt);
    this.log10Scale = clampLog10Scale(
      this.log10Scale + (this.targetLog10Scale - this.log10Scale) * alpha,
    );
    this.recomputeWeights();
    return this.snapshot();
  }

  private recomputeWeights(): void {
    const w = computeScaleWeights(this.log10Scale, this.featherHalfWidth);
    this.mutableWeights.macro = w.macro;
    this.mutableWeights.meso = w.meso;
    this.mutableWeights.micro = w.micro;
    this.mutableWeights.planck = w.planck;
  }

  /** Whether the Schwarzschild macroscopic shader should execute at the current scale. */
  public get isMacroActive(): boolean {
    return this.mutableWeights.macro > 1e-4;
  }

  /** Whether the 4D SO(4) / architectural mesoscopic shader should execute at the current scale. */
  public get isMesoActive(): boolean {
    return this.mutableWeights.meso > 1e-4;
  }

  /** Whether the continuum micro regime (`-2..-4`) is active. */
  public get isMicroActive(): boolean {
    return this.mutableWeights.micro > 1e-4;
  }

  /** Whether the quantum Planck regime (`-4..-6`) is active. */
  public get isPlanckActive(): boolean {
    return this.mutableWeights.planck > 1e-4;
  }

  /** Monotonic logarithmic depth encoding over [10^-6, 10^+6]. */
  public encodeLogDepth(zMeters: number): number {
    return encodeLogDepth(zMeters, this.logC, this.zFar);
  }

  /** Inverse logarithmic depth decoding back to linear distance in meters. */
  public decodeLogDepth(logDepth: number): number {
    return decodeLogDepth(logDepth, this.logC, this.zFar);
  }

  /** Reverse-Z logarithmic depth (`1.0` near, `0.0` far) for hardware depth precision. */
  public encodeReverseLogDepth(zMeters: number): number {
    return 1.0 - this.encodeLogDepth(zMeters);
  }

  /** Renormalized Schwarzschild radius `r_s` in local camera units across `log10Scale ∈ [+1.5, +6.0]`. */
  public get effectiveSchwarzschildRadius(): number {
    const t = smootherstep(1.5, 5.5, this.log10Scale);
    return 0.65 + 0.65 * t;
  }

  /** Renormalized static observer radial distance `r_0` in local units (`>= 9 * r_s`). */
  public get effectiveObserverRadius(): number {
    const t = smootherstep(2.0, 6.0, this.log10Scale);
    return this.effectiveSchwarzschildRadius * (10.5 + 9.5 * t);
  }

  /** Smooth blend between hyperplane slicing (`0.0`) and stereographic S^3 projection (`1.0`). */
  public get effectiveSo4ProjectionBlend(): number {
    return smootherstep(-1.0, 1.5, this.log10Scale);
  }

  public snapshot(): ScaleRenormalizerState {
    const decadeIndex = Math.floor(this.log10Scale);
    const decadeMantissa = Math.pow(10.0, this.log10Scale - decadeIndex);
    return {
      log10Scale: this.log10Scale,
      targetLog10Scale: this.targetLog10Scale,
      unitMeters: Math.pow(10.0, this.log10Scale),
      decadeIndex,
      decadeMantissa,
      weights: {
        macro: this.mutableWeights.macro,
        meso: this.mutableWeights.meso,
        micro: this.mutableWeights.micro,
        planck: this.mutableWeights.planck,
      },
      dominantRegime: dominantScaleRegime(this.mutableWeights),
      rsEffective: this.effectiveSchwarzschildRadius,
      observerREffective: this.effectiveObserverRadius,
      so4ProjectionBlend: this.effectiveSo4ProjectionBlend,
      so4WSlice: this.so4WSlice,
      so4Angles: this.so4Angles,
      so4Omegas: this.so4Omegas,
      logC: this.logC,
      invLogDenom: this.invLogDenom,
      zNear: this.zNear,
      zFar: this.zFar,
    };
  }

  /** Pack 64-byte 16-byte-aligned `ScaleUniform` into pre-allocated ArrayBuffer (zero allocations). */
  public packScaleUniform(polarity = 0.0): ArrayBuffer {
    const view = this.uniformView;
    const decadeIndex = Math.floor(this.log10Scale);
    const decadeMantissa = Math.pow(10.0, this.log10Scale - decadeIndex);

    // offset 0: weights (macro, meso, micro, planck)
    view.setFloat32(0, this.mutableWeights.macro, true);
    view.setFloat32(4, this.mutableWeights.meso, true);
    view.setFloat32(8, this.mutableWeights.micro, true);
    view.setFloat32(12, this.mutableWeights.planck, true);

    // offset 16: scale_params (log10_scale, decade_mantissa, decade_index, polarity)
    view.setFloat32(16, this.log10Scale, true);
    view.setFloat32(20, decadeMantissa, true);
    view.setFloat32(24, decadeIndex, true);
    view.setFloat32(28, polarity, true);

    // offset 32: depth_params (z_near, z_far, log_c, inv_log_denom)
    view.setFloat32(32, this.zNear, true);
    view.setFloat32(36, this.zFar, true);
    view.setFloat32(40, this.logC, true);
    view.setFloat32(44, this.invLogDenom, true);

    // offset 48: coupling_params (rs_effective, observer_r_effective, so4_projection_blend, so4_w_slice)
    view.setFloat32(48, this.effectiveSchwarzschildRadius, true);
    view.setFloat32(52, this.effectiveObserverRadius, true);
    view.setFloat32(56, this.effectiveSo4ProjectionBlend, true);
    view.setFloat32(60, this.so4WSlice, true);

    return this.uniformBuffer;
  }
}
