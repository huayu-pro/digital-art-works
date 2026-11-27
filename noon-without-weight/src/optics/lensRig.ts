/**
 * Unified Blown-Air Optical Lens Rig & Realm 2 Dual Gravitational Einstein-Ring Conjunction
 * (`src/optics/lensRig.ts`) for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Orchestrates physical refractive blown-air lenses continuously across drift in [0.0, 4.0]:
 *   - Realm 0 (`drift = 0.0`): 1 floating draggable blown-air lens at (78vw, 28vh) —
 *     dragging across `炽 明` or `NOON WITHOUT WEIGHT` exhibits 6-wavelength CIE dispersion.
 *   - Realm 2 (`drift = 2.0`): 2 monumental draggable blown-air lenses:
 *       Left  (Persimmon-Saffron) at (31vw, 52vh) desktop / (38vw, 42vh) mobile
 *       Right (Camellia-Cerulean) at (69vw, 52vh) desktop / (62vw, 60vh) mobile
 *     Subtle Eulerian warm micro-current flows silently between them, inviting conjunction.
 *   - Conjunction Climax (`d < 0.34 * min(R1, R2)`):
 *       1. Soft magnetic alignment into exact concentric overlap
 *       2. `breathClock.triggerTimeDilation(0.88, 0.22)`
 *       3. Radiant Golden-Pearl Einstein Ring Caustic around critical radius
 *       4. Symmetric golden-camellia wave + fluid tidal ring across the full cosmos
 *       5. Sustains 2.6s sublime glow, then separates weightlessly like an unhurried exhale
 */

import type { BreathClock } from '../core/breathClock';
import { PALETTE } from '../core/colorScore';
import { clamp, clamp01, expDamp, lerp, SILK_DRIFT, Spring2D } from '../core/motionPhysics';
import type { EtherFluid } from '../gpu/etherFluid';
import type { OpticalWaveField } from '../gpu/opticalWaveField';
import { oklchToLinearRgb } from '../typeface/lumaiaEngine';
import type { LinearRgb } from '../typeface/types';

export type ConjunctionPhase = 'SEPARATED' | 'CONJUNCTION_LOCK' | 'SEPARATING';

export interface PackedLensFrame {
  /** 4x vec4(u, v, radiusIso, height) for WebGL2 uniform `uLenses[4]`. */
  readonly lensUniforms: Float32Array;
  /** 4x vec3(r, g, b) linear meniscus tint for WebGL2 uniform `uLensTints[4]`. */
  readonly lensTints: Float32Array;
  readonly activeCount: number;
  /** vec4(centerU, centerV, ringRadiusIso, intensity) for Einstein Ring Caustic boost. */
  readonly einsteinBoost: readonly [number, number, number, number];
  readonly conjunctionPhase: ConjunctionPhase;
  /** Normalized approach proximity in [0, 1] used to softly reveal Realm 2's latent verse. */
  readonly approachProximity: number;
}

interface ManagedLens {
  readonly spring: Spring2D;
  restXNorm: number;
  restYNorm: number;
  userOffsetX: number;
  userOffsetY: number;
  baseRadius: number;
  baseHeight: number;
  liveRadius: number;
  liveHeight: number;
  driftPhase: number;
  overrideActive: boolean;
}

const CONJUNCTION_HOLD_SEC = 2.6;
const SEPARATING_COOLDOWN_SEC = 2.4;

export class LensRig {
  private aspect: number;
  private isMobile: boolean;

  // Slot 0: Realm 0 lens; Slots 1 & 2: Realm 2 dual gravitational lenses
  private readonly r0Lens: ManagedLens;
  private readonly r2Left: ManagedLens;
  private readonly r2Right: ManagedLens;

  private draggingSlot: 'r0' | 'r2L' | 'r2R' | null = null;
  private conjunctionPhase: ConjunctionPhase = 'SEPARATED';
  private conjunctionTimerSec = 0;
  private conjunctionCenterU = 0.5;
  private conjunctionCenterV = 0.48;
  private einsteinIntensity = 0;
  private microStreamCooldown = 0;
  private approachProximity = 0;

  private readonly lensUniforms = new Float32Array(16);
  private readonly lensTints = new Float32Array(12);

  public constructor(aspect: number) {
    this.aspect = Math.max(0.4, aspect);
    this.isMobile = this.aspect < 0.85;

    this.r0Lens = this.createLens(
      this.isMobile ? 0.76 : 0.78,
      this.isMobile ? 0.74 : 0.28,
      this.isMobile ? 0.088 : 0.128,
      0.64,
      0.4,
    );
    this.r2Left = this.createLens(
      this.isMobile ? 0.36 : 0.31,
      this.isMobile ? 0.40 : 0.52,
      this.isMobile ? 0.112 : 0.162,
      0.68,
      1.3,
    );
    this.r2Right = this.createLens(
      this.isMobile ? 0.64 : 0.69,
      this.isMobile ? 0.56 : 0.52,
      this.isMobile ? 0.112 : 0.162,
      0.68,
      3.7,
    );
  }

  private createLens(
    xNorm: number,
    yNorm: number,
    radius: number,
    height: number,
    driftPhase: number,
  ): ManagedLens {
    return {
      spring: new Spring2D(xNorm, 1 - yNorm, SILK_DRIFT),
      restXNorm: xNorm,
      restYNorm: yNorm,
      userOffsetX: 0,
      userOffsetY: 0,
      baseRadius: radius,
      baseHeight: height,
      liveRadius: 0,
      liveHeight: 0,
      driftPhase,
      overrideActive: false,
    };
  }

  public resize(aspect: number): void {
    this.aspect = Math.max(0.4, aspect);
    const nextMobile = this.aspect < 0.85;
    if (nextMobile === this.isMobile) return;
    this.isMobile = nextMobile;

    this.r0Lens.baseRadius = this.isMobile ? 0.088 : 0.128;
    this.r0Lens.restXNorm = this.isMobile ? 0.76 : 0.78;
    this.r0Lens.restYNorm = this.isMobile ? 0.74 : 0.28;

    this.r2Left.restXNorm = this.isMobile ? 0.36 : 0.31;
    this.r2Left.restYNorm = this.isMobile ? 0.40 : 0.52;
    this.r2Left.baseRadius = this.isMobile ? 0.112 : 0.162;

    this.r2Right.restXNorm = this.isMobile ? 0.64 : 0.69;
    this.r2Right.restYNorm = this.isMobile ? 0.56 : 0.52;
    this.r2Right.baseRadius = this.isMobile ? 0.112 : 0.162;
  }

  public beginDrag(xNorm: number, yNorm: number, realm0Weight: number, realm2Weight: number): boolean {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm);

    const candidates: Array<{ slot: 'r0' | 'r2L' | 'r2R'; lens: ManagedLens; active: boolean }> = [
      { slot: 'r0', lens: this.r0Lens, active: realm0Weight > 0.25 },
      { slot: 'r2L', lens: this.r2Left, active: realm2Weight > 0.25 },
      { slot: 'r2R', lens: this.r2Right, active: realm2Weight > 0.25 },
    ];

    let bestSlot: 'r0' | 'r2L' | 'r2R' | null = null;
    let bestDist = Infinity;

    for (const c of candidates) {
      if (!c.active || c.lens.liveRadius <= 0.02) continue;
      const dist = Math.hypot((u - c.lens.spring.x) * this.aspect, v - c.lens.spring.y);
      if (dist <= c.lens.liveRadius * 1.02 && dist < bestDist) {
        bestDist = dist;
        bestSlot = c.slot;
      }
    }

    this.draggingSlot = bestSlot;
    if (bestSlot === 'r2L' || bestSlot === 'r2R') {
      if (this.conjunctionPhase === 'SEPARATING') {
        this.conjunctionPhase = 'SEPARATED';
      }
    }
    return bestSlot !== null;
  }

  public moveDrag(xNorm: number, yNorm: number): void {
    if (!this.draggingSlot) return;
    if (this.conjunctionPhase === 'CONJUNCTION_LOCK' && (this.draggingSlot === 'r2L' || this.draggingSlot === 'r2R')) {
      return; // Honor the 2.6s concentric Einstein-ring stillness
    }

    const u = clamp(xNorm, 0.06, 0.94);
    const v = clamp(1 - yNorm, 0.08, 0.92);
    const target =
      this.draggingSlot === 'r0'
        ? this.r0Lens
        : this.draggingSlot === 'r2L'
          ? this.r2Left
          : this.r2Right;

    target.overrideActive = false;
    target.userOffsetX = u - target.restXNorm;
    target.userOffsetY = v - (1 - target.restYNorm);
    target.spring.setTarget(u, v);
  }

  public endDrag(): void {
    this.draggingSlot = null;
  }

  public isHoveringLens(xNorm: number, yNorm: number, realm0Weight: number, realm2Weight: number): boolean {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm);
    const list = [
      { lens: this.r0Lens, active: realm0Weight > 0.25 },
      { lens: this.r2Left, active: realm2Weight > 0.25 },
      { lens: this.r2Right, active: realm2Weight > 0.25 },
    ];
    for (const item of list) {
      if (!item.active || item.lens.liveRadius <= 0.02) continue;
      const d = Math.hypot((u - item.lens.spring.x) * this.aspect, v - item.lens.spring.y);
      if (d <= item.lens.liveRadius * 1.02) return true;
    }
    return false;
  }

  /** Deterministic positioning for headless visual audits (slot 0=R0, 1=R2Left, 2=R2Right). */
  public setLensDeterministic(
    slotIndex: number,
    xNorm: number,
    yNorm: number,
    radius?: number,
    height?: number,
  ): void {
    const u = clamp01(xNorm);
    const v = clamp01(1 - yNorm);
    const lens = slotIndex === 0 ? this.r0Lens : slotIndex === 1 ? this.r2Left : this.r2Right;
    lens.userOffsetX = u - lens.restXNorm;
    lens.userOffsetY = v - (1 - lens.restYNorm);
    if (radius !== undefined) lens.baseRadius = clamp(radius, 0, 0.42);
    if (height !== undefined) lens.baseHeight = clamp(height, 0, 1.2);
    lens.overrideActive = true;
    lens.spring.snap(u, v);
  }

  /** Deterministic trigger for Realm 2's Einstein Ring Conjunction climax. */
  public triggerConjunctionDeterministic(
    breathClock: BreathClock,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
    onConjunctionStart?: (xNorm: number) => void,
  ): void {
    const midU = 0.5;
    const midV = 0.48;
    this.r2Left.userOffsetX = midU - this.r2Left.restXNorm;
    this.r2Left.userOffsetY = midV - (1 - this.r2Left.restYNorm);
    this.r2Right.userOffsetX = midU - this.r2Right.restXNorm;
    this.r2Right.userOffsetY = midV - (1 - this.r2Right.restYNorm);
    this.r2Left.spring.snap(midU, midV);
    this.r2Right.spring.snap(midU, midV);
    this.engageConjunction(midU, midV, breathClock, etherFluid, waveField, onConjunctionStart);
    this.einsteinIntensity = 1.0;
  }

  public resetPositions(): void {
    for (const lens of [this.r0Lens, this.r2Left, this.r2Right]) {
      lens.userOffsetX = 0;
      lens.userOffsetY = 0;
      lens.overrideActive = false;
      lens.spring.snap(lens.restXNorm, 1 - lens.restYNorm);
    }
    this.conjunctionPhase = 'SEPARATED';
    this.conjunctionTimerSec = 0;
    this.einsteinIntensity = 0;
  }

  private engageConjunction(
    midU: number,
    midV: number,
    breathClock: BreathClock,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
    onConjunctionStart?: (xNorm: number) => void,
  ): void {
    this.conjunctionPhase = 'CONJUNCTION_LOCK';
    this.conjunctionTimerSec = 0;
    this.conjunctionCenterU = midU;
    this.conjunctionCenterV = midV;
    this.draggingSlot = null;

    // 1. 0.88s smooth cosine-bell time dilation + acoustic bloom hook
    breathClock.triggerTimeDilation(0.88, 0.22);
    const cxNorm = clamp01(midU);
    const cyNorm = clamp01(1 - midV);
    onConjunctionStart?.(cxNorm);

    // 2. Full-screen isotropic circular Einstein Ring optical wavefront + Eulerian light tide!
    waveField.impulse(cxNorm, cyNorm, 0.072, 0.52);
    waveField.emitRingWave(cxNorm, cyNorm, 0.118, 0.62, 0.026);

    etherFluid.emitRadialTide(
      cxNorm,
      cyNorm,
      [
        [-0.024, 0.028, 0.155], // Honey-saffron
        [-0.045, 0.125, 0.038], // Camellia blush
        [-0.052, 0.142, 0.095], // Persimmon-vermilion warmth
      ],
      1.05,
      0.145,
    );
  }

  public step(params: {
    readonly dt: number;
    readonly rawDt: number;
    readonly time: number;
    readonly breathValue: number;
    readonly reducedMotion: boolean;
    readonly realm0Weight: number;
    readonly realm2Weight: number;
    readonly introProgress?: number;
    readonly useDisplayP3: boolean;
    readonly breathClock: BreathClock;
    readonly etherFluid: EtherFluid;
    readonly waveField: OpticalWaveField;
    readonly onConjunctionStart?: (xNorm: number) => void;
  }): PackedLensFrame {
    const safeDt = clamp(params.dt, 0, 0.05);
    const safeRawDt = clamp(params.rawDt, 0, 0.05);
    const w0 = clamp01(params.realm0Weight);
    const w2 = clamp01(params.realm2Weight);
    const introP = clamp01(params.introProgress ?? 1.0);

    // Update Realm 0 floating blown-air lens (glides smoothly from upper-right during 550-1500ms intro,
    // immediately yielding if the visitor takes over via drag!)
    const introShift = this.draggingSlot === 'r0' || this.r0Lens.overrideActive ? 0 : 1 - introP;
    if (this.draggingSlot !== 'r0' && !this.r0Lens.overrideActive) {
      const swayX = params.reducedMotion ? 0 : 0.014 * Math.sin(params.time * 0.28 + this.r0Lens.driftPhase);
      const swayY = params.reducedMotion
        ? 0
        : 0.012 * Math.cos(params.time * 0.22 + this.r0Lens.driftPhase) +
          0.005 * (params.breathValue - 0.5);
      const targetU = clamp(this.r0Lens.restXNorm + this.r0Lens.userOffsetX + swayX + introShift * 0.14, 0.08, 1.08);
      const targetV = clamp(1 - this.r0Lens.restYNorm + this.r0Lens.userOffsetY + swayY + introShift * 0.11, 0.10, 1.06);
      this.r0Lens.spring.setTarget(targetU, targetV);
      if (introP < 0.02) {
        this.r0Lens.spring.snap(targetU, targetV);
      }
    }
    this.r0Lens.spring.step(safeDt);
    const introScale = this.draggingSlot === 'r0' ? 1.0 : 0.35 + 0.65 * introP;
    const introAlpha = this.draggingSlot === 'r0' ? 1.0 : clamp01(introP * 1.25);
    this.r0Lens.liveRadius = this.r0Lens.baseRadius * w0 * introScale;
    this.r0Lens.liveHeight = this.r0Lens.baseHeight * w0 * introAlpha;

    // Update Realm 2 dual gravitational lenses + Einstein Ring Conjunction state machine
    if (w2 < 0.05 && this.conjunctionPhase !== 'SEPARATED') {
      this.conjunctionPhase = 'SEPARATED';
      this.conjunctionTimerSec = 0;
    }

    const rMin = Math.min(this.r2Left.baseRadius, this.r2Right.baseRadius);
    const distIso = Math.hypot(
      (this.r2Left.spring.x - this.r2Right.spring.x) * this.aspect,
      this.r2Left.spring.y - this.r2Right.spring.y,
    );
    const restDistIso = Math.hypot(
      (this.r2Right.restXNorm - this.r2Left.restXNorm) * this.aspect,
      this.r2Right.restYNorm - this.r2Left.restYNorm,
    );
    this.approachProximity =
      w2 > 0.1 ? clamp01(1 - (distIso - rMin * 0.34) / Math.max(0.15, restDistIso * 0.85)) : 0;

    if (w2 > 0.35 && this.conjunctionPhase === 'SEPARATED') {
      // Check concentric conjunction threshold: d < 0.34 * min(R1, R2)
      if (distIso < 0.34 * rMin) {
        const midU = 0.5 * (this.r2Left.spring.x + this.r2Right.spring.x);
        const midV = 0.5 * (this.r2Left.spring.y + this.r2Right.spring.y);
        this.engageConjunction(
          midU,
          midV,
          params.breathClock,
          params.etherFluid,
          params.waveField,
          params.onConjunctionStart,
        );
      } else if (distIso < 0.62 * rMin) {
        // Gentle gravitational pull toward concentric lock as visitor brings the two lights close
        const pull = (1 - distIso / (0.62 * rMin)) * 0.35 * safeDt;
        const midU = 0.5 * (this.r2Left.spring.x + this.r2Right.spring.x);
        const midV = 0.5 * (this.r2Left.spring.y + this.r2Right.spring.y);
        if (this.draggingSlot !== 'r2L') {
          this.r2Left.userOffsetX = lerp(this.r2Left.userOffsetX, midU - this.r2Left.restXNorm, pull * 4);
          this.r2Left.userOffsetY = lerp(this.r2Left.userOffsetY, midV - (1 - this.r2Left.restYNorm), pull * 4);
        }
        if (this.draggingSlot !== 'r2R') {
          this.r2Right.userOffsetX = lerp(this.r2Right.userOffsetX, midU - this.r2Right.restXNorm, pull * 4);
          this.r2Right.userOffsetY = lerp(this.r2Right.userOffsetY, midV - (1 - this.r2Right.restYNorm), pull * 4);
        }
      }

      // Whisper-faint guiding warm Eulerian micro-current between the two separated lenses
      this.microStreamCooldown -= safeRawDt;
      if (!params.reducedMotion && this.microStreamCooldown <= 0 && w2 > 0.65 && this.draggingSlot === null) {
        this.microStreamCooldown = 0.24;
        const phaseFrac = 0.22 + 0.56 * (0.5 + 0.5 * Math.sin(params.time * 0.65));
        const mx = lerp(this.r2Left.spring.x, this.r2Right.spring.x, phaseFrac);
        const my = 1 - lerp(this.r2Left.spring.y, this.r2Right.spring.y, phaseFrac);
        const dirX = this.r2Right.spring.x - this.r2Left.spring.x;
        const dirY = -(this.r2Right.spring.y - this.r2Left.spring.y);
        const dLen = Math.hypot(dirX, dirY) || 1;
        params.etherFluid.splat(
          mx,
          my,
          (dirX / dLen) * 0.42,
          (dirY / dLen) * 0.42,
          [-0.014, 0.042, 0.058],
          0.075,
          0.095 * w2,
        );
      }
    }

    if (this.conjunctionPhase === 'CONJUNCTION_LOCK') {
      // Use rawDt so the 2.6s sublime glow lasts an exact 2.6s wall-time even through time dilation
      this.conjunctionTimerSec += safeRawDt;
      this.r2Left.spring.setTarget(this.conjunctionCenterU, this.conjunctionCenterV);
      this.r2Right.spring.setTarget(this.conjunctionCenterU, this.conjunctionCenterV);

      const rampIn = clamp01(this.conjunctionTimerSec / 0.32);
      const easeOut = clamp01((CONJUNCTION_HOLD_SEC - this.conjunctionTimerSec) / 0.55);
      this.einsteinIntensity = expDamp(
        this.einsteinIntensity,
        Math.min(rampIn, easeOut) * w2,
        10,
        safeRawDt,
      );

      if (this.conjunctionTimerSec >= CONJUNCTION_HOLD_SEC) {
        this.conjunctionPhase = 'SEPARATING';
        this.conjunctionTimerSec = 0;
        // Release user offsets so both lenses part gracefully like an unhurried exhale
        this.r2Left.userOffsetX = 0;
        this.r2Left.userOffsetY = 0;
        this.r2Right.userOffsetX = 0;
        this.r2Right.userOffsetY = 0;
      }
    } else if (this.conjunctionPhase === 'SEPARATING') {
      this.conjunctionTimerSec += safeRawDt;
      this.einsteinIntensity = expDamp(this.einsteinIntensity, 0, 5.5, safeRawDt);
      if (this.conjunctionTimerSec >= SEPARATING_COOLDOWN_SEC) {
        this.conjunctionPhase = 'SEPARATED';
        this.conjunctionTimerSec = 0;
      }
    } else {
      // Subtle pre-ignition shimmer as lenses begin overlapping before full lock
      const overlapShimmer = clamp01(1 - distIso / Math.max(0.05, rMin * 1.15)) * 0.42 * w2;
      this.einsteinIntensity = expDamp(this.einsteinIntensity, overlapShimmer, 7.5, safeRawDt);
    }

    if (this.conjunctionPhase !== 'CONJUNCTION_LOCK') {
      const stepR2Target = (lens: ManagedLens, slot: 'r2L' | 'r2R'): void => {
        if (this.draggingSlot === slot || lens.overrideActive) return;
        const swayX = params.reducedMotion ? 0 : 0.011 * Math.sin(params.time * 0.30 + lens.driftPhase);
        const swayY = params.reducedMotion
          ? 0
          : 0.013 * Math.cos(params.time * 0.24 + lens.driftPhase) +
            0.006 * (params.breathValue - 0.5);
        lens.spring.setTarget(
          clamp(lens.restXNorm + lens.userOffsetX + swayX, 0.08, 0.92),
          clamp(1 - lens.restYNorm + lens.userOffsetY + swayY, 0.10, 0.90),
        );
      };
      stepR2Target(this.r2Left, 'r2L');
      stepR2Target(this.r2Right, 'r2R');
    }

    this.r2Left.spring.step(safeRawDt);
    this.r2Right.spring.step(safeRawDt);

    const conjunctionLift = 1 + 0.09 * this.einsteinIntensity;
    this.r2Left.liveRadius = this.r2Left.baseRadius * w2 * conjunctionLift;
    this.r2Left.liveHeight = this.r2Left.baseHeight * w2 * (1 + 0.14 * this.einsteinIntensity);
    this.r2Right.liveRadius = this.r2Right.baseRadius * w2 * conjunctionLift;
    this.r2Right.liveHeight = this.r2Right.baseHeight * w2 * (1 + 0.14 * this.einsteinIntensity);

    // Pack active lenses into zero-allocation uniform arrays
    this.lensUniforms.fill(0);
    this.lensTints.fill(0);
    const breathScale = 1 + 0.022 * (params.breathValue - 0.5);
    let count = 0;

    const pushLens = (lens: ManagedLens, tintRgb: LinearRgb): void => {
      if (lens.liveRadius <= 0.004 || lens.liveHeight <= 0.004 || count >= 4) return;
      const uOff = count * 4;
      this.lensUniforms[uOff] = lens.spring.x;
      this.lensUniforms[uOff + 1] = lens.spring.y;
      this.lensUniforms[uOff + 2] = lens.liveRadius * breathScale;
      this.lensUniforms[uOff + 3] = lens.liveHeight;

      const tOff = count * 3;
      this.lensTints[tOff] = tintRgb[0];
      this.lensTints[tOff + 1] = tintRgb[1];
      this.lensTints[tOff + 2] = tintRgb[2];
      count++;
    };

    const r0Tint = oklchToLinearRgb(PALETTE.saffronNoon, params.useDisplayP3);
    const r2LeftTint = oklchToLinearRgb(PALETTE.persimmonGlow, params.useDisplayP3);
    const r2RightTint = oklchToLinearRgb(PALETTE.camelliaBlush, params.useDisplayP3);

    pushLens(this.r0Lens, r0Tint);
    pushLens(this.r2Left, r2LeftTint);
    pushLens(this.r2Right, r2RightTint);

    const ringCenterU =
      this.conjunctionPhase === 'CONJUNCTION_LOCK'
        ? this.conjunctionCenterU
        : 0.5 * (this.r2Left.spring.x + this.r2Right.spring.x);
    const ringCenterV =
      this.conjunctionPhase === 'CONJUNCTION_LOCK'
        ? this.conjunctionCenterV
        : 0.5 * (this.r2Left.spring.y + this.r2Right.spring.y);

    return {
      lensUniforms: this.lensUniforms,
      lensTints: this.lensTints,
      activeCount: count,
      einsteinBoost: [
        ringCenterU,
        ringCenterV,
        Math.max(0.08, this.r2Left.liveRadius * 0.94),
        this.einsteinIntensity,
      ],
      conjunctionPhase: this.conjunctionPhase,
      approachProximity: this.approachProximity,
    };
  }
}
