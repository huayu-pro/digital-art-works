import {
  MMIO,
  POLARITY_TRANSITION_MS,
  hermiteSmoothstep,
  hudContrast,
  hudPalette,
  polarityMaterials,
  type HudPalette,
  type PolarityMaterials,
} from "@tianyuan/shared-abi";

/**
 * Round 15 — the single owner of the polarity display value.
 *
 * `MMIO.POLARITY_INVERT` (0x200D) is the *logical* truth: `0x0000` is 阳刻,
 * `0xFFFF` is 阴拓. The controller reads that word and derives a continuous
 * `displayPolarity` in [0,1] with a fixed 750 ms Hermite transition.
 *
 * Two rules the Round 15 plan insists on:
 *
 *  - The interpolated value is **never** written back into RAM. The VM word
 *    stays a clean logical flag; only the renderer sees the interpolation.
 *  - A reversal in mid-flight re-Hermites from the *current* display value to
 *    the new target, so the screen never snaps back to 0 or 1.
 */

export interface PolarityTransitionState {
  /** The interpolated value the renderer is using right now. */
  readonly display: number;
  /** The value the transition started from. */
  readonly from: number;
  /** The value the transition is heading to. */
  readonly to: number;
  /** `performance.now()` when the current transition began. */
  readonly startedAtMs: number;
  /** Duration of the current transition in milliseconds. */
  readonly durationMs: number;
}

export interface PolaritySnapshot {
  readonly display: number;
  readonly from: number;
  readonly to: number;
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly target: number;
  readonly mmioWord: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class PolarityController {
  private display = 0;
  private from = 0;
  private to = 0;
  private startedAtMs = 0;
  private durationMs = POLARITY_TRANSITION_MS;
  private mmioWord = 0;
  private lastNowMs = 0;
  /** Serial of the last completed transition, for telemetry. */
  private transitionSerial = 0;
  private readonly transitionStateCache: {
    display: number;
    from: number;
    to: number;
    startedAtMs: number;
    durationMs: number;
  } = { display: 0, from: 0, to: 0, startedAtMs: 0, durationMs: POLARITY_TRANSITION_MS };

  public constructor(initialWord = 0) {
    this.mmioWord = initialWord & 0xffff;
    const target = this.targetFromWord(this.mmioWord);
    this.display = target;
    this.from = target;
    this.to = target;
  }

  private targetFromWord(word: number): number {
    // An external patch may write an intermediate value; treat it as a
    // normalized target rather than a boolean.
    return clamp01((word & 0xffff) / 0xffff);
  }

  /**
   * Read the logical word from RAM and start a transition if it changed.
   * Returns true when a new transition began.
   */
  public syncFromMmio(word: number, nowMs: number): boolean {
    const next = word & 0xffff;
    if (next === this.mmioWord) {
      this.lastNowMs = nowMs;
      return false;
    }
    this.mmioWord = next;
    const target = this.targetFromWord(next);
    this.beginTransition(target, nowMs);
    return true;
  }

  /** Start (or restart) a transition towards `target`. */
  public beginTransition(target: number, nowMs: number): void {
    const clamped = clamp01(target);
    // Re-Hermite from wherever the display currently is; never snap.
    this.from = this.display;
    this.to = clamped;
    this.startedAtMs = nowMs;
    this.durationMs = POLARITY_TRANSITION_MS;
    this.transitionSerial += 1;
    this.lastNowMs = nowMs;
  }

  /** Advance the interpolation. Call once per frame, before rendering. */
  public update(nowMs: number): number {
    const elapsed = nowMs - this.startedAtMs;
    const t = this.durationMs <= 0 ? 1 : clamp01(elapsed / this.durationMs);
    this.display = this.from + (this.to - this.from) * hermiteSmoothstep(t);
    this.lastNowMs = nowMs;
    return this.display;
  }

  /** The interpolated polarity the renderer must use. */
  public get displayPolarity(): number {
    return this.display;
  }

  /** The logical target, exactly as the MMIO word expresses it. */
  public get targetPolarity(): number {
    return this.to;
  }

  public get isTransitioning(): boolean {
    return this.display !== this.to;
  }

  public get transitionCount(): number {
    return this.transitionSerial;
  }

  public get lastUpdateMs(): number {
    return this.lastNowMs;
  }

  /**
   * The transition state. The object is reused and mutated in place: the
   * render loop reads it every frame, and a fresh object per frame would
   * add measurable GC pressure to the hot path.
   */
  public get transitionState(): PolarityTransitionState {
    this.transitionStateCache.display = this.display;
    this.transitionStateCache.from = this.from;
    this.transitionStateCache.to = this.to;
    this.transitionStateCache.startedAtMs = this.startedAtMs;
    this.transitionStateCache.durationMs = this.durationMs;
    return this.transitionStateCache;
  }

  /** World materials at the current display polarity. */
  public get materials(): PolarityMaterials {
    return polarityMaterials(this.display);
  }

  /** HUD palette at the current display polarity. */
  public get hudPalette(): HudPalette {
    return hudPalette(this.display);
  }

  /** WCAG contrast of the HUD ink against the HUD sheet right now. */
  public get hudContrastRatio(): number {
    return hudContrast(this.display);
  }

  /** Capture for the timeline ring (no allocation beyond the small object). */
  public capture(): PolaritySnapshot {
    return {
      display: this.display,
      from: this.from,
      to: this.to,
      startedAtMs: this.startedAtMs,
      durationMs: this.durationMs,
      target: this.to,
      mmioWord: this.mmioWord,
    };
  }

  /**
   * Restore a captured polarity state, e.g. when the user rewinds the
   * timeline. The transition is not restarted: the display value is restored
   * verbatim so the frame looks exactly as it did.
   */
  public restore(snapshot: PolaritySnapshot): void {
    this.display = snapshot.display;
    this.from = snapshot.from;
    this.to = snapshot.to;
    this.startedAtMs = snapshot.startedAtMs;
    this.durationMs = snapshot.durationMs;
    this.mmioWord = snapshot.mmioWord;
  }
}

/** Convenience: read the polarity word out of a RAM view. */
export function readPolarityWord(ram: Uint16Array): number {
  return ram[MMIO.POLARITY_INVERT] ?? 0;
}
