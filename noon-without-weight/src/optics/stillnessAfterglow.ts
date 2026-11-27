/**
 * Realm 4 (`drift = 4.0`) — 《静观余晖 / WIDE-OPEN STILLNESS》 (`src/optics/stillnessAfterglow.ts`).
 *
 * Implements the genuine physiological retinal complementary afterimage protocol:
 *   - Centers a wide, mist-feathered Turrell x Albers pure-color breathing halo at (50vw, 46vh).
 *   - Rewards the visitor for pausing completely: when pointer speed < 2px/s (or calm rest in
 *     the halo region) persists beyond 2.0s:
 *       1. Smoothly raises Eulerian fluid damping (`extraFluidDamping`) until the air becomes a
 *          windless noon mirror.
 *       2. Saturation Rise (3.5s): elevates the central halo smoothly toward an Albers warm
 *          saffron-camellia chromatic sweet spot, surrounded by 4 soft concentric breath veils.
 *       3. Exhale Retreat (2.2s): intentionally lowers halo chroma by 38% while keeping alabaster
 *          lightness radiant — engaging L/M/S retinal opponent adaptation so the viewer's own
 *          eyes perceive a serene cerulean-pearl complementary afterglow halo!
 *   - Also manages Realm 4's two symmetrical minimalist wordless optical micro-seals at (50vw, 84vh):
 *       Left  seal: export museum fine-art print (2400x3200 PNG)
 *       Right seal: smooth glide back to Realm 0
 */

import { clamp, clamp01, expDamp, smootherstep } from '../core/motionPhysics';

export type StillnessPhase = 'RESTING' | 'SATURATION_RISE' | 'EXHALE_RETREAT';
export type Realm4SealId = 'export' | 'return';

export interface StillnessFrame {
  /** vec4(weight, saturationLevel, exhaleRetreatFactor, breathVeilPhase) for WORLD_RADIANCE_FRAG. */
  readonly haloUniform: readonly [number, number, number, number];
  /** Target Albers warm saffron-camellia halo color in Oklab (L, a, b). */
  readonly haloColorLab: readonly [number, number, number];
  /** Extra Eulerian fluid damping added when visitor enters contemplative stillness. */
  readonly extraFluidDamping: number;
  /** Latent verse visibility [0, 1] rising gently as stillness deepens. */
  readonly latentReveal: number;
  /** Packed 2x vec4(u, v, radiusIso, hoverWeight) for Realm 4's two bottom wordless micro-seals. */
  readonly sealsUniform: Float32Array;
  readonly sealsOpacity: number;
  readonly phase: StillnessPhase;
  readonly stillSeconds: number;
}

const STILLNESS_TRIGGER_SEC = 2.0;
const SATURATION_RISE_SEC = 3.5;
const EXHALE_RETREAT_SEC = 2.2;
const CYCLE_TOTAL_SEC = SATURATION_RISE_SEC + EXHALE_RETREAT_SEC;

export class StillnessAfterglow {
  private viewportW: number;
  private viewportH: number;
  private isMobile: boolean;

  private stillSec = 0;
  private protocolElapsedSec = 0;
  private saturationLevel = 0;
  private exhaleRetreat = 0;
  private extraDamping = 0;
  private latentReveal = 0;
  private phase: StillnessPhase = 'RESTING';

  private hoverExport = 0;
  private hoverReturn = 0;
  private readonly sealsUniform = new Float32Array(8);

  public constructor(viewportW: number, viewportH: number) {
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;
  }

  public resize(viewportW: number, viewportH: number): void {
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;
  }

  private getSealPositionsNorm(): {
    readonly exportX: number;
    readonly returnX: number;
    readonly y: number;
  } {
    return this.isMobile
      ? { exportX: 0.37, returnX: 0.63, y: 0.84 }
      : { exportX: 0.445, returnX: 0.555, y: 0.84 };
  }

  public hitTestSeal(xPx: number, yPx: number, realm4Weight: number): Realm4SealId | null {
    if (realm4Weight < 0.45) return null;
    const pos = this.getSealPositionsNorm();
    const hitR = this.isMobile ? 30 : 26;

    const ex = pos.exportX * this.viewportW;
    const ey = pos.y * this.viewportH;
    if (Math.hypot(xPx - ex, yPx - ey) <= hitR) return 'export';

    const rx = pos.returnX * this.viewportW;
    const ry = pos.y * this.viewportH;
    if (Math.hypot(xPx - rx, yPx - ry) <= hitR) return 'return';

    return null;
  }

  public step(params: {
    readonly dt: number;
    readonly time: number;
    readonly breathValue: number;
    readonly realm4Weight: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerSpeedPx: number;
    readonly pointerHoverActive: boolean;
  }): StillnessFrame {
    const safeDt = clamp(params.dt, 0, 0.05);
    const w4 = clamp01(params.realm4Weight);

    // Check stillness condition: speed < 2px/s OR serene rest inside central halo zone
    const haloCx = this.viewportW * 0.5;
    const haloCy = this.viewportH * 0.46;
    const haloRadiusPx = Math.min(this.viewportW, this.viewportH) * 0.24;
    const insideHalo =
      Math.hypot(params.pointerX - haloCx, params.pointerY - haloCy) <= haloRadiusPx;
    const isCalm = params.pointerSpeedPx < 2.0 || (insideHalo && params.pointerSpeedPx < 14.0);

    if (w4 > 0.65 && isCalm) {
      this.stillSec += safeDt;
    } else {
      this.stillSec = Math.max(0, this.stillSec - safeDt * 1.8);
    }

    if (this.stillSec >= STILLNESS_TRIGGER_SEC && w4 > 0.65) {
      this.protocolElapsedSec += safeDt;
      const cyclePos = this.protocolElapsedSec % CYCLE_TOTAL_SEC;

      if (cyclePos < SATURATION_RISE_SEC) {
        this.phase = 'SATURATION_RISE';
        const riseT = smootherstep(0, SATURATION_RISE_SEC, cyclePos);
        this.saturationLevel = expDamp(this.saturationLevel, 0.35 + 0.65 * riseT, 3.2, safeDt);
        this.exhaleRetreat = expDamp(this.exhaleRetreat, 0.0, 4.0, safeDt);
      } else {
        // Exhale retreat: intentionally reduces halo chroma by 38% to reveal retinal complementary glow
        this.phase = 'EXHALE_RETREAT';
        const retreatT = smootherstep(0, EXHALE_RETREAT_SEC, cyclePos - SATURATION_RISE_SEC);
        this.saturationLevel = expDamp(this.saturationLevel, 1.0, 4.0, safeDt);
        this.exhaleRetreat = expDamp(this.exhaleRetreat, 0.38 * retreatT, 4.5, safeDt);
      }

      this.extraDamping = expDamp(this.extraDamping, 1.75 * w4, 2.2, safeDt);
      this.latentReveal = expDamp(this.latentReveal, 0.92 * w4, 1.8, safeDt);
    } else {
      this.phase = 'RESTING';
      this.protocolElapsedSec = 0;
      // Serene resting presence so the Turrell halo always breathes gently in Realm 4
      const warmRest = clamp01(this.stillSec / STILLNESS_TRIGGER_SEC) * 0.32;
      this.saturationLevel = expDamp(this.saturationLevel, warmRest, 2.5, safeDt);
      this.exhaleRetreat = expDamp(this.exhaleRetreat, 0, 3.2, safeDt);
      this.extraDamping = expDamp(this.extraDamping, 0, 2.4, safeDt);
      this.latentReveal = expDamp(
        this.latentReveal,
        clamp01(this.stillSec / STILLNESS_TRIGGER_SEC) * 0.55 * w4,
        2.0,
        safeDt,
      );
    }

    // Update hover bloom on Realm 4's two symmetrical minimalist wordless micro-seals
    const hoveredSeal = params.pointerHoverActive
      ? this.hitTestSeal(params.pointerX, params.pointerY, w4)
      : null;
    this.hoverExport = expDamp(this.hoverExport, hoveredSeal === 'export' ? 1 : 0, 10, safeDt);
    this.hoverReturn = expDamp(this.hoverReturn, hoveredSeal === 'return' ? 1 : 0, 10, safeDt);

    const pos = this.getSealPositionsNorm();
    const sealRadiusIso = this.isMobile ? 0.022 : 0.020;

    // Seal 0: Left (Museum Print Export)
    this.sealsUniform[0] = pos.exportX;
    this.sealsUniform[1] = 1 - pos.y;
    this.sealsUniform[2] = sealRadiusIso;
    this.sealsUniform[3] = this.hoverExport;

    // Seal 1: Right (Return to Realm 0)
    this.sealsUniform[4] = pos.returnX;
    this.sealsUniform[5] = 1 - pos.y;
    this.sealsUniform[6] = sealRadiusIso;
    this.sealsUniform[7] = this.hoverReturn;

    // Albers warm saffron-camellia chromatic sweet spot (luminous yet unmistakable Turrell aura)
    const camelliaSway = 0.5 + 0.5 * Math.sin(params.time * 0.24);
    const haloColorLab: readonly [number, number, number] = [
      0.926 - 0.028 * this.saturationLevel * (1 - this.exhaleRetreat),
      0.064 + 0.040 * camelliaSway,
      0.104 - 0.032 * camelliaSway,
    ];

    return {
      haloUniform: [w4, this.saturationLevel, this.exhaleRetreat, params.breathValue],
      haloColorLab,
      extraFluidDamping: this.extraDamping,
      latentReveal: this.latentReveal,
      sealsUniform: this.sealsUniform,
      sealsOpacity: w4,
      phase: this.phase,
      stillSeconds: this.stillSec,
    };
  }
}
