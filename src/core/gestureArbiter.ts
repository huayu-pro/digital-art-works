/**
 * Strict 6-State Exclusive Gesture Arbiter for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Guarantees zero gesture collisions across desktop mouse/trackpad and mobile touch:
 *   - IDLE                  : resting / passive hover breeze
 *   - DRAG_LENS             : dragging an active blown-air optical lens (Realms 0 & 2)
 *   - DRAG_WORD             : dragging one of the 7 luminous word bodies (Realm 3)
 *   - LIGHT_WELL_HOLD       : blank-space long press (>= 260ms, drift < 12px) — Frankenthaler Light Well
 *   - FREE_ETHER_SWEEP      : active fluid sweeping & Realm 1 luminous filament plucking
 *   - VERTICAL_REALM_SWIPE  : mobile single-finger vertical realm drift
 */

import { clamp, clamp01 } from './motionPhysics';

export type GestureState =
  | 'IDLE'
  | 'DRAG_LENS'
  | 'DRAG_WORD'
  | 'LIGHT_WELL_HOLD'
  | 'FREE_ETHER_SWEEP'
  | 'VERTICAL_REALM_SWIPE';

export interface LightWellSnapshot {
  readonly active: boolean;
  readonly charge: number;
  readonly xNorm: number;
  readonly yNorm: number;
}

export interface GestureArbiterDelegates {
  readonly getViewport: () => { readonly width: number; readonly height: number };
  readonly hitTestAudioSeal?: (xPx: number, yPx: number) => boolean;
  readonly onToggleAudioSeal?: () => void;
  readonly hitTestNavBead: (xPx: number, yPx: number) => number | null;
  readonly onSelectNavBead: (index: number) => void;
  readonly hitTestRealm4Seal: (xPx: number, yPx: number) => 'export' | 'return' | null;
  readonly onActivateRealm4Seal: (seal: 'export' | 'return') => void;
  readonly beginLensDrag: (xNorm: number, yNorm: number) => boolean;
  readonly moveLensDrag: (xNorm: number, yNorm: number) => void;
  readonly endLensDrag: () => void;
  readonly beginWordDrag: (xPx: number, yPx: number) => boolean;
  readonly moveWordDrag: (xPx: number, yPx: number) => void;
  readonly endWordDrag: () => void;
  readonly onPointerHover: (
    xPx: number,
    yPx: number,
    xNorm: number,
    yNorm: number,
    pointerType: string,
    dtSec: number,
  ) => void;
  readonly onPointerLeave: () => void;
  readonly onEtherSweep: (
    prevXNorm: number,
    prevYNorm: number,
    currXNorm: number,
    currYNorm: number,
    vxNorm: number,
    vyNorm: number,
    isPressed: boolean,
  ) => void;
  readonly onQuickTap: (xNorm: number, yNorm: number) => void;
  readonly onLightWellPour: (
    xNorm: number,
    yNorm: number,
    charge: number,
    holdSec: number,
    dtSec: number,
  ) => void;
  readonly onLightWellRelease: (xNorm: number, yNorm: number, charge: number) => void;
  readonly onVerticalSwipeStart: () => void;
  readonly onVerticalSwipeMove: (dyPx: number, viewportH: number, dtSec: number) => void;
  readonly onVerticalSwipeEnd: () => void;
}

const HOLD_THRESHOLD_SEC = 0.26;
const HOLD_MAX_DRIFT_PX = 12;
const SWIPE_ENGAGE_DY_PX = 14;
const SWEEP_ENGAGE_DESKTOP_PX = 5;

export class GestureArbiter {
  private readonly delegates: GestureArbiterDelegates;

  private state: GestureState = 'IDLE';
  private activePointerId: number | null = null;
  private activePointerType = 'mouse';

  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;
  private lastMoveMs = 0;

  // Pending blank-space press disambiguates quick tap vs LIGHT_WELL_HOLD vs swipe/sweep
  private pendingBlankPress = false;
  private holdWaitSec = 0;
  private holdActiveSec = 0;
  private lightWellCharge = 0;

  private readonly onDownBound: (event: PointerEvent) => void;
  private readonly onMoveBound: (event: PointerEvent) => void;
  private readonly onUpBound: (event: PointerEvent) => void;
  private readonly onLeaveBound: () => void;

  public constructor(target: HTMLElement, delegates: GestureArbiterDelegates) {
    this.delegates = delegates;
    this.lastMoveMs = performance.now();

    this.onDownBound = (event: PointerEvent) => this.handlePointerDown(event);
    this.onMoveBound = (event: PointerEvent) => this.handlePointerMove(event);
    this.onUpBound = (event: PointerEvent) => this.handlePointerUpOrCancel(event);
    this.onLeaveBound = () => this.handlePointerLeave();

    target.addEventListener('pointerdown', this.onDownBound);
    window.addEventListener('pointermove', this.onMoveBound, { passive: true });
    window.addEventListener('pointerup', this.onUpBound, { passive: true });
    window.addEventListener('pointercancel', this.onUpBound, { passive: true });
    document.addEventListener('pointerleave', this.onLeaveBound, { passive: true });
  }

  public getState(): GestureState {
    return this.state;
  }

  public getLightWellSnapshot(): LightWellSnapshot {
    const { width, height } = this.delegates.getViewport();
    return {
      active: this.state === 'LIGHT_WELL_HOLD',
      charge: this.lightWellCharge,
      xNorm: clamp01(this.lastX / Math.max(1, width)),
      yNorm: clamp01(this.lastY / Math.max(1, height)),
    };
  }

  /** Must be called every animation frame to advance the 260ms hold threshold & continuous Light Well pour. */
  public step(dtSec: number): void {
    const safeDt = clamp(dtSec, 0, 0.05);
    if (safeDt <= 0) return;

    const { width, height } = this.delegates.getViewport();
    const xNorm = clamp01(this.lastX / Math.max(1, width));
    const yNorm = clamp01(this.lastY / Math.max(1, height));

    if (this.pendingBlankPress && this.state === 'IDLE') {
      this.holdWaitSec += safeDt;
      if (this.holdWaitSec >= HOLD_THRESHOLD_SEC) {
        this.pendingBlankPress = false;
        this.state = 'LIGHT_WELL_HOLD';
        this.holdActiveSec = 0;
        this.lightWellCharge = 0.14;
        this.delegates.onLightWellPour(xNorm, yNorm, this.lightWellCharge, 0, safeDt);
      }
      return;
    }

    if (this.state === 'LIGHT_WELL_HOLD') {
      this.holdActiveSec += safeDt;
      this.lightWellCharge = clamp01(0.14 + this.holdActiveSec / 1.55);
      this.delegates.onLightWellPour(
        xNorm,
        yNorm,
        this.lightWellCharge,
        this.holdActiveSec,
        safeDt,
      );
    } else if (this.lightWellCharge > 0) {
      this.lightWellCharge = Math.max(0, this.lightWellCharge - safeDt * 3.5);
    }
  }

  /** Deterministic helper for visual verification of the Frankenthaler Soak-Stain Light Well. */
  public triggerDeterministicLightWell(xNorm: number, yNorm: number, release = true): void {
    const { width, height } = this.delegates.getViewport();
    this.lastX = clamp01(xNorm) * width;
    this.lastY = clamp01(yNorm) * height;
    for (let i = 0; i < 6; i++) {
      const charge = clamp01(0.28 + i * 0.14);
      this.delegates.onLightWellPour(xNorm, yNorm, charge, i * 0.16, 0.04);
    }
    if (release) {
      this.delegates.onLightWellRelease(xNorm, yNorm, 0.96);
    }
  }

  private handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (this.activePointerId !== null) return; // Ignore secondary fingers cleanly

    const { width, height } = this.delegates.getViewport();
    const xPx = event.clientX;
    const yPx = event.clientY;
    const xNorm = clamp01(xPx / Math.max(1, width));
    const yNorm = clamp01(yPx / Math.max(1, height));

    this.delegates.onPointerHover(xPx, yPx, xNorm, yNorm, event.pointerType, 1 / 60);

    // Priority 0: Top-left minimalist wordless breathing soundwave circular seal
    if (this.delegates.hitTestAudioSeal?.(xPx, yPx)) {
      this.delegates.onToggleAudioSeal?.();
      return;
    }

    // Priority 1: Minimalist wordless phase navigation micro-beads
    const beadIdx = this.delegates.hitTestNavBead(xPx, yPx);
    if (beadIdx !== null) {
      this.delegates.onSelectNavBead(beadIdx);
      return;
    }

    // Priority 2: Realm 4 bottom wordless micro-seals (export / return)
    const seal = this.delegates.hitTestRealm4Seal(xPx, yPx);
    if (seal !== null) {
      this.delegates.onActivateRealm4Seal(seal);
      return;
    }

    this.activePointerId = event.pointerId;
    this.activePointerType = event.pointerType;
    this.downX = xPx;
    this.downY = yPx;
    this.lastX = xPx;
    this.lastY = yPx;
    this.lastMoveMs = performance.now();
    this.pendingBlankPress = false;
    this.holdWaitSec = 0;
    this.holdActiveSec = 0;

    // Priority 3: Blown-Air Optical Lens drag (Realms 0 & 2)
    if (this.delegates.beginLensDrag(xNorm, yNorm)) {
      this.state = 'DRAG_LENS';
      return;
    }

    // Priority 4: Luminous Word-Light drag (Realm 3)
    if (this.delegates.beginWordDrag(xPx, yPx)) {
      this.state = 'DRAG_WORD';
      return;
    }

    // Priority 5: Blank space press -> arm 260ms Light Well hold vs sweep vs mobile vertical swipe
    this.pendingBlankPress = true;
    this.state = 'IDLE';
  }

  private handlePointerMove(event: PointerEvent): void {
    const now = performance.now();
    const dtSec = clamp((now - this.lastMoveMs) / 1000, 1 / 240, 0.05);
    this.lastMoveMs = now;

    const { width, height } = this.delegates.getViewport();
    const xPx = event.clientX;
    const yPx = event.clientY;
    const prevXNorm = clamp01(this.lastX / Math.max(1, width));
    const prevYNorm = clamp01(this.lastY / Math.max(1, height));
    const xNorm = clamp01(xPx / Math.max(1, width));
    const yNorm = clamp01(yPx / Math.max(1, height));

    const dyPx = yPx - this.lastY;
    const vxNorm = (xNorm - prevXNorm) / dtSec;
    const vyNorm = (yNorm - prevYNorm) / dtSec;

    this.delegates.onPointerHover(xPx, yPx, xNorm, yNorm, event.pointerType, dtSec);

    // Passive hover breeze when no pointer is pressed
    if (this.activePointerId === null) {
      this.lastX = xPx;
      this.lastY = yPx;
      if (event.pointerType !== 'touch') {
        this.delegates.onEtherSweep(prevXNorm, prevYNorm, xNorm, yNorm, vxNorm, vyNorm, false);
      }
      return;
    }

    if (event.pointerId !== this.activePointerId) return;

    const totalDx = xPx - this.downX;
    const totalDy = yPx - this.downY;
    const totalDrift = Math.hypot(totalDx, totalDy);

    // Disambiguate pending blank-space press before hold timer locks LIGHT_WELL_HOLD
    if (this.pendingBlankPress && this.state === 'IDLE') {
      if (
        this.activePointerType === 'touch' &&
        Math.abs(totalDy) >= SWIPE_ENGAGE_DY_PX &&
        Math.abs(totalDy) > Math.abs(totalDx) * 1.25
      ) {
        this.pendingBlankPress = false;
        this.state = 'VERTICAL_REALM_SWIPE';
        this.delegates.onVerticalSwipeStart();
        this.delegates.onVerticalSwipeMove(dyPx, height, dtSec);
        this.lastX = xPx;
        this.lastY = yPx;
        return;
      }

      const sweepThreshold =
        this.activePointerType === 'touch' ? HOLD_MAX_DRIFT_PX : SWEEP_ENGAGE_DESKTOP_PX;
      if (totalDrift >= sweepThreshold) {
        this.pendingBlankPress = false;
        this.state = 'FREE_ETHER_SWEEP';
      } else {
        // Still inside <12px stillness deadzone awaiting 260ms LIGHT_WELL_HOLD
        this.lastX = xPx;
        this.lastY = yPx;
        return;
      }
    }

    this.lastX = xPx;
    this.lastY = yPx;

    switch (this.state) {
      case 'DRAG_LENS':
        this.delegates.moveLensDrag(xNorm, yNorm);
        this.delegates.onEtherSweep(
          prevXNorm,
          prevYNorm,
          xNorm,
          yNorm,
          vxNorm * 0.45,
          vyNorm * 0.45,
          true,
        );
        break;
      case 'DRAG_WORD':
        this.delegates.moveWordDrag(xPx, yPx);
        this.delegates.onEtherSweep(
          prevXNorm,
          prevYNorm,
          xNorm,
          yNorm,
          vxNorm * 0.4,
          vyNorm * 0.4,
          true,
        );
        break;
      case 'VERTICAL_REALM_SWIPE':
        this.delegates.onVerticalSwipeMove(dyPx, height, dtSec);
        break;
      case 'FREE_ETHER_SWEEP':
        this.delegates.onEtherSweep(prevXNorm, prevYNorm, xNorm, yNorm, vxNorm, vyNorm, true);
        break;
      case 'LIGHT_WELL_HOLD':
        // Gently track subtle fingertip drift while pouring Frankenthaler soak-stain color
        break;
      case 'IDLE':
        break;
    }
  }

  private handlePointerUpOrCancel(event: PointerEvent): void {
    if (this.activePointerId === null || event.pointerId !== this.activePointerId) return;

    const { width, height } = this.delegates.getViewport();
    const xNorm = clamp01(event.clientX / Math.max(1, width));
    const yNorm = clamp01(event.clientY / Math.max(1, height));

    if (this.pendingBlankPress && this.state === 'IDLE') {
      this.pendingBlankPress = false;
      this.delegates.onQuickTap(xNorm, yNorm);
    } else if (this.state === 'DRAG_LENS') {
      this.delegates.endLensDrag();
    } else if (this.state === 'DRAG_WORD') {
      this.delegates.endWordDrag();
    } else if (this.state === 'LIGHT_WELL_HOLD') {
      this.delegates.onLightWellRelease(xNorm, yNorm, this.lightWellCharge);
    } else if (this.state === 'VERTICAL_REALM_SWIPE') {
      this.delegates.onVerticalSwipeEnd();
    }

    this.state = 'IDLE';
    this.activePointerId = null;
    this.pendingBlankPress = false;
    this.holdWaitSec = 0;
    this.holdActiveSec = 0;
    this.lightWellCharge = 0;
  }

  private handlePointerLeave(): void {
    if (this.activePointerId === null) {
      this.delegates.onPointerLeave();
    }
  }

  public dispose(target: HTMLElement): void {
    target.removeEventListener('pointerdown', this.onDownBound);
    window.removeEventListener('pointermove', this.onMoveBound);
    window.removeEventListener('pointerup', this.onUpBound);
    window.removeEventListener('pointercancel', this.onUpBound);
    document.removeEventListener('pointerleave', this.onLeaveBound);
  }
}
