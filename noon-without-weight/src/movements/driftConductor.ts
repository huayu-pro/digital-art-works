/**
 * Silky Spatial Drift Conductor (《丝滑空间漫游》) for NOON WITHOUT WEIGHT.
 *
 * Drives continuous realm progress `drift in [0.0, 4.0]` through a critically-damped
 * SILK_DRIFT spring while interpolating all 7 physical universe constants:
 *   - Smart wheel normalization (separates smooth trackpad inertia from notched mouse wheels)
 *   - Mobile single-finger vertical swipe hooks driven exclusively by GestureArbiter
 *   - Keyboard navigation: ArrowUp/Down/Left/Right, Space (Shift+Space backward), PageUp/Down,
 *     Home/End, and numeral keys 1-5
 *   - Gentle magnetic integer settlement: after 1.45s of stillness when |drift - round(drift)| < 0.24
 */

import {
  clamp,
  expDamp,
  SILK_DRIFT,
  softClampSigned,
  Spring1D,
} from '../core/motionPhysics';
import {
  computeRealmWeight,
  REALM_COUNT,
  sampleRealmPhysics,
  type RealmPhysicsConstants,
} from './realmsData';

export interface DriftSnapshot {
  readonly drift: number;
  readonly targetDrift: number;
  readonly velocity: number;
  readonly activeIndex: number;
  readonly weights: readonly [number, number, number, number, number];
  readonly physics: RealmPhysicsConstants;
  readonly idleSec: number;
  readonly isSettling: boolean;
}

export interface DriftConductorOptions {
  /** Optional callback fired whenever the nearest active realm integer changes. */
  readonly onActiveRealmChange?: (index: number) => void;
}

const MAX_DRIFT = REALM_COUNT - 1;
const IDLE_SETTLE_DELAY_SEC = 1.45;
const SETTLE_CAPTURE_RADIUS = 0.24;

export class DriftConductor {
  private readonly spring = new Spring1D(0, SILK_DRIFT);
  private targetDrift = 0;
  private idleSec = IDLE_SETTLE_DELAY_SEC;
  private isSettling = false;
  private lastActiveIndex = 0;

  // Vertical swipe momentum state (driven exclusively by GestureArbiter)
  private swipeActive = false;
  private swipeVelocityDrift = 0;

  private readonly onActiveRealmChange: ((index: number) => void) | null;
  private readonly handleWheelBound: (event: WheelEvent) => void;
  private readonly handleKeyDownBound: (event: KeyboardEvent) => void;

  public constructor(options: DriftConductorOptions = {}) {
    this.onActiveRealmChange = options.onActiveRealmChange ?? null;
    this.handleWheelBound = (event: WheelEvent) => this.onWheel(event);
    this.handleKeyDownBound = (event: KeyboardEvent) => this.onKeyDown(event);

    if (typeof window !== 'undefined') {
      window.addEventListener('wheel', this.handleWheelBound, { passive: false });
      window.addEventListener('keydown', this.handleKeyDownBound);
    }
  }

  /** Smoothly glides to a specific integer realm index (0..4). */
  public goToRealm(index: number): void {
    const next = clamp(Math.round(index), 0, MAX_DRIFT);
    this.targetDrift = next;
    this.idleSec = 0;
    this.isSettling = false;
  }

  /** Immediately snaps spring and target to a continuous or integer drift position. */
  public snapToDrift(position: number): void {
    const next = clamp(position, 0, MAX_DRIFT);
    this.targetDrift = next;
    this.spring.snap(next);
    this.idleSec = IDLE_SETTLE_DELAY_SEC;
    this.isSettling = false;
    this.syncActiveIndex();
  }

  /** Sets a continuous target drift position in [0.0, 4.0]. */
  public setTargetDrift(position: number): void {
    this.targetDrift = clamp(position, 0, MAX_DRIFT);
    this.idleSec = 0;
    this.isSettling = false;
  }

  /** Incrementally shifts target drift with silky clamping. */
  public nudge(delta: number): void {
    this.targetDrift = clamp(this.targetDrift + delta, 0, MAX_DRIFT);
    this.idleSec = 0;
    this.isSettling = false;
  }

  /** Begins a mobile vertical realm swipe (called exclusively by GestureArbiter). */
  public beginVerticalSwipe(): void {
    this.swipeActive = true;
    this.swipeVelocityDrift = 0;
    this.idleSec = 0;
    this.isSettling = false;
  }

  /** Streams vertical swipe delta pixels into smooth continuous realm drift. */
  public moveVerticalSwipe(dyPx: number, viewportH: number, dtSec: number): void {
    if (!this.swipeActive) return;
    const safeH = Math.max(420, viewportH);
    const safeDt = clamp(dtSec, 1 / 240, 0.05);
    const driftDelta = -dyPx / (safeH * 0.64);
    this.swipeVelocityDrift = expDamp(this.swipeVelocityDrift, driftDelta / safeDt, 10, safeDt);
    this.nudge(driftDelta);
  }

  /** Ends a vertical realm swipe with gentle inertia carry toward the next curated realm. */
  public endVerticalSwipe(): void {
    if (!this.swipeActive) return;
    this.swipeActive = false;

    if (Math.abs(this.swipeVelocityDrift) > 0.52) {
      const flickCarry = softClampSigned(this.swipeVelocityDrift * 0.24, 0.62);
      this.targetDrift = clamp(this.targetDrift + flickCarry, 0, MAX_DRIFT);
      const nearest = clamp(Math.round(this.targetDrift), 0, MAX_DRIFT);
      if (Math.abs(this.targetDrift - nearest) < 0.38) {
        this.targetDrift = nearest;
      }
    }
    this.swipeVelocityDrift = 0;
  }

  /** Advances the SILK_DRIFT spring and 1.45s gentle magnetic settlement curve. */
  public update(dt: number, reducedMotion = false): DriftSnapshot {
    const safeDt = clamp(dt, 0, 0.05);

    if (!this.swipeActive) {
      this.idleSec += safeDt;
    } else {
      this.idleSec = 0;
      this.isSettling = false;
    }

    // After 1.45s of resting stillness and within 0.24 of an integer realm, gently draw into alignment
    if (this.idleSec >= IDLE_SETTLE_DELAY_SEC && !this.swipeActive) {
      const nearest = clamp(Math.round(this.targetDrift), 0, MAX_DRIFT);
      const dist = Math.abs(this.targetDrift - nearest);
      if (dist > 0.0005 && dist < SETTLE_CAPTURE_RADIUS) {
        this.isSettling = true;
        this.targetDrift = expDamp(this.targetDrift, nearest, 2.8, safeDt);
        if (Math.abs(this.targetDrift - nearest) < 0.001) {
          this.targetDrift = nearest;
          this.isSettling = false;
        }
      } else {
        this.isSettling = false;
      }
    }

    this.spring.setTarget(this.targetDrift);
    if (reducedMotion) {
      this.spring.value = expDamp(this.spring.value, this.targetDrift, 8.5, safeDt);
      this.spring.velocity = 0;
    } else {
      this.spring.step(safeDt);
    }
    this.spring.value = clamp(this.spring.value, 0, MAX_DRIFT);
    this.syncActiveIndex();

    return this.getSnapshot();
  }

  public getSnapshot(): DriftSnapshot {
    const d = clamp(this.spring.value, 0, MAX_DRIFT);
    return {
      drift: d,
      targetDrift: this.targetDrift,
      velocity: this.spring.velocity,
      activeIndex: this.lastActiveIndex,
      weights: [
        computeRealmWeight(d, 0),
        computeRealmWeight(d, 1),
        computeRealmWeight(d, 2),
        computeRealmWeight(d, 3),
        computeRealmWeight(d, 4),
      ],
      physics: sampleRealmPhysics(d),
      idleSec: this.idleSec,
      isSettling: this.isSettling,
    };
  }

  private syncActiveIndex(): void {
    const nextActive = clamp(Math.round(this.spring.value), 0, MAX_DRIFT);
    if (nextActive !== this.lastActiveIndex) {
      this.lastActiveIndex = nextActive;
      this.onActiveRealmChange?.(nextActive);
    }
  }

  private onWheel(event: WheelEvent): void {
    if (event.ctrlKey) return; // Respect browser pinch-zoom politely
    event.preventDefault();

    const viewportH = Math.max(400, window.innerHeight || 900);
    let rawDelta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.35
        ? event.deltaX
        : event.deltaY;

    if (event.deltaMode === 1) {
      // DOM_DELTA_LINE (notched mouse wheel)
      rawDelta *= 28;
    } else if (event.deltaMode === 2) {
      // DOM_DELTA_PAGE
      rawDelta *= viewportH * 0.85;
    }

    // Separate fine continuous trackpad inertia (< 52px pixel mode) from discrete mouse ticks
    const absDelta = Math.abs(rawDelta);
    let driftDelta: number;
    if (absDelta < 52 && event.deltaMode === 0) {
      driftDelta = softClampSigned(rawDelta / 660, 0.22);
    } else {
      driftDelta = softClampSigned(rawDelta / 360, 0.36);
    }

    this.nudge(driftDelta);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const key = event.key;
    if (key >= '1' && key <= '5') {
      event.preventDefault();
      this.goToRealm(Number(key) - 1);
      return;
    }

    const baseStep = Math.round(this.targetDrift);
    switch (key) {
      case 'ArrowDown':
      case 'ArrowRight':
      case 'PageDown':
        event.preventDefault();
        this.goToRealm(baseStep + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
      case 'PageUp':
        event.preventDefault();
        this.goToRealm(baseStep - 1);
        break;
      case ' ':
        event.preventDefault();
        if (event.shiftKey) {
          this.goToRealm((baseStep + REALM_COUNT - 1) % REALM_COUNT);
        } else {
          this.goToRealm((baseStep + 1) % REALM_COUNT);
        }
        break;
      case 'Home':
        event.preventDefault();
        this.goToRealm(0);
        break;
      case 'End':
        event.preventDefault();
        this.goToRealm(MAX_DRIFT);
        break;
      default:
        break;
    }
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('wheel', this.handleWheelBound);
      window.removeEventListener('keydown', this.handleKeyDownBound);
    }
  }
}
