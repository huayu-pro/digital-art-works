/**
 * 0.14 Hz (7.142857s) asymmetric parasympathetic breath clock with smooth cosine-bell
 * time dilation and zero-power background-tab freeze.
 */

import { clamp } from './motionPhysics';

export const BREATH_FREQ_HZ = 0.14;
export const BREATH_PERIOD_SEC = 1 / BREATH_FREQ_HZ; // 7.142857142857142s

export type BreathPhaseName = 'inhale' | 'luminous-hover' | 'exhale';

export interface BreathSnapshot {
  /** Monotonic dilated elapsed seconds (frozen while document.hidden). */
  readonly time: number;
  /** Time-dilated frame delta seconds. */
  readonly dt: number;
  /** Real un-dilated frame delta seconds (clamped <= 0.05s, 0 while frozen). */
  readonly rawDt: number;
  /** Asymmetric breath value in [0, 1]. */
  readonly breathValue: number;
  /** Analytical time derivative d(breathValue)/dt in Hz-normalized units. */
  readonly breathDeriv: number;
  /** Current time-dilation multiplier in [minScale, 1.0]. */
  readonly timeScale: number;
  /** Normalized cycle phase in [0, 1). */
  readonly phase: number;
  /** Semantic stage within the current breath cycle. */
  readonly phaseName: BreathPhaseName;
  /** Whether prefers-reduced-motion: reduce is active. */
  readonly reducedMotion: boolean;
  /** Whether the clock is paused due to document.hidden. */
  readonly paused: boolean;
}

interface TimeDilationPulse {
  elapsed: number;
  duration: number;
  minScale: number;
}

const MAX_FRAME_DT = 0.05;

/**
 * Evaluates the exact 0.14 Hz asymmetric breath curve and its analytical time derivative:
 *   [0.00, 0.36) : 0.5 - 0.5 * cos(PI * (p / 0.36))
 *   [0.36, 0.50) : 1.0
 *   [0.50, 1.00) : 0.5 + 0.5 * cos(PI * ((p - 0.50) / 0.50))
 */
export function evaluateBreathCurve(cyclePhase: number): {
  readonly breathValue: number;
  readonly breathDeriv: number;
  readonly phaseName: BreathPhaseName;
} {
  const p = ((cyclePhase % 1) + 1) % 1;

  if (p < 0.36) {
    const u = p / 0.36;
    const angle = Math.PI * u;
    return {
      breathValue: 0.5 - 0.5 * Math.cos(angle),
      breathDeriv: 0.5 * (Math.PI / 0.36) * BREATH_FREQ_HZ * Math.sin(angle),
      phaseName: 'inhale',
    };
  }

  if (p < 0.50) {
    return {
      breathValue: 1.0,
      breathDeriv: 0.0,
      phaseName: 'luminous-hover',
    };
  }

  const u = (p - 0.50) / 0.50;
  const angle = Math.PI * u;
  return {
    breathValue: 0.5 + 0.5 * Math.cos(angle),
    breathDeriv: -0.5 * (Math.PI / 0.50) * BREATH_FREQ_HZ * Math.sin(angle),
    phaseName: 'exhale',
  };
}

export class BreathClock {
  private time = 0;
  private lastTimestampMs: number | null = null;
  private paused = typeof document !== 'undefined' ? document.hidden : false;
  private reducedMotion = false;
  private dilations: TimeDilationPulse[] = [];
  private snapshot: BreathSnapshot;
  private readonly mediaQuery: MediaQueryList | null;
  private readonly handleVisibilityBound: () => void;
  private readonly handleReducedMotionBound: (event: MediaQueryListEvent) => void;

  public constructor() {
    this.mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    this.reducedMotion = this.mediaQuery ? this.mediaQuery.matches : false;

    this.handleVisibilityBound = () => {
      this.paused = document.hidden;
      if (!this.paused) {
        this.lastTimestampMs = null;
      }
    };

    this.handleReducedMotionBound = (event: MediaQueryListEvent) => {
      this.reducedMotion = event.matches;
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityBound);
    }
    if (this.mediaQuery) {
      this.mediaQuery.addEventListener('change', this.handleReducedMotionBound);
    }

    const initialPhase = 0.22;
    this.time = initialPhase * BREATH_PERIOD_SEC;
    const initial = this.reducedMotion
      ? { breathValue: 0.62, breathDeriv: 0, phaseName: 'luminous-hover' as const }
      : evaluateBreathCurve(initialPhase);

    this.snapshot = {
      time: this.time,
      dt: 0,
      rawDt: 0,
      breathValue: initial.breathValue,
      breathDeriv: initial.breathDeriv,
      timeScale: 1,
      phase: initialPhase,
      phaseName: initial.phaseName,
      reducedMotion: this.reducedMotion,
      paused: this.paused,
    };
  }

  /**
   * Triggers a C-infinity smooth cosine-bell time dilation without step discontinuities.
   */
  public triggerTimeDilation(duration = 0.88, minScale = 0.22): void {
    const safeDuration = Math.max(0.15, duration);
    const safeMinScale = clamp(minScale, 0.08, 1.0);
    this.dilations.push({
      elapsed: 0,
      duration: safeDuration,
      minScale: safeMinScale,
    });
  }

  public getSnapshot(): BreathSnapshot {
    return this.snapshot;
  }

  public tick(nowMs: number): BreathSnapshot {
    if (this.paused) {
      this.lastTimestampMs = null;
      this.snapshot = {
        ...this.snapshot,
        dt: 0,
        rawDt: 0,
        paused: true,
        reducedMotion: this.reducedMotion,
      };
      return this.snapshot;
    }

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = nowMs;
      this.snapshot = {
        ...this.snapshot,
        dt: 0,
        rawDt: 0,
        paused: false,
        reducedMotion: this.reducedMotion,
      };
      return this.snapshot;
    }

    const rawDt = clamp((nowMs - this.lastTimestampMs) / 1000, 0, MAX_FRAME_DT);
    this.lastTimestampMs = nowMs;

    // Smooth raised cosine-bell envelope: 0.5 - 0.5 * cos(2 * PI * u)
    let timeScale = 1;
    if (this.dilations.length > 0) {
      const remaining: TimeDilationPulse[] = [];
      for (const pulse of this.dilations) {
        pulse.elapsed += rawDt;
        if (pulse.elapsed < pulse.duration) {
          const u = clamp(pulse.elapsed / pulse.duration, 0, 1);
          const bell = 0.5 - 0.5 * Math.cos(2 * Math.PI * u);
          const pulseScale = 1 - (1 - pulse.minScale) * bell;
          if (pulseScale < timeScale) {
            timeScale = pulseScale;
          }
          remaining.push(pulse);
        }
      }
      this.dilations = remaining;
    }

    if (this.reducedMotion) {
      this.snapshot = {
        time: this.time,
        dt: rawDt * timeScale,
        rawDt,
        breathValue: 0.62,
        breathDeriv: 0,
        timeScale: 1,
        phase: 0.38,
        phaseName: 'luminous-hover',
        reducedMotion: true,
        paused: false,
      };
      return this.snapshot;
    }

    const dt = rawDt * timeScale;
    this.time += dt;

    const phase = (this.time * BREATH_FREQ_HZ) % 1;
    const { breathValue, breathDeriv, phaseName } = evaluateBreathCurve(phase);

    this.snapshot = {
      time: this.time,
      dt,
      rawDt,
      breathValue,
      breathDeriv,
      timeScale,
      phase,
      phaseName,
      reducedMotion: false,
      paused: false,
    };

    return this.snapshot;
  }

  public dispose(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    }
    if (this.mediaQuery) {
      this.mediaQuery.removeEventListener('change', this.handleReducedMotionBound);
    }
    this.dilations = [];
  }
}
