/**
 * Minimalist Wordless Phase Micro-Bead Navigation (`src/movements/phaseNav.ts`)
 * for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Placement:
 *   - Desktop: vertical whisper-light column on right edge `(95.5vw, 38vh..62vh)`
 *   - Mobile : horizontal whisper-light row on bottom center `(34vw..66vw, 94.5vh)`
 *
 * Hovering any micro-bead on desktop softly unfurls a miniature 《流曦体 / LUMAIA 3.0》
 * Roman numeral (`I`–`V`) right beside the bead (100% Zero-Font Law compliant).
 */

import { PALETTE, sampleMovementPalette } from '../core/colorScore';
import { clamp, clamp01, expDamp } from '../core/motionPhysics';
import { REALM_COUNT, REALMS } from './realmsData';
import { oklchToLinearRgb } from '../typeface/lumaiaEngine';
import type { LinearRgb, TextRunSpec } from '../typeface/types';

export interface PhaseNavFrame {
  /** Packed 5x vec4(u, v, radiusIso, activeOrHoverWeight) for LENS_DISPERSION_FINAL_FRAG. */
  readonly beadsUniform: Float32Array;
  /** Current realm's curated bead accent in linear Display-P3 / sRGB. */
  readonly accentRgb: LinearRgb;
  /** Optional hovered miniature LUMAIA Roman numeral text run (`I`–`V`). */
  readonly hoverLabelRun: TextRunSpec | null;
  readonly hoveredIndex: number | null;
}

export class PhaseNav {
  private viewportW: number;
  private viewportH: number;
  private isMobile: boolean;

  private readonly hoverWeights = new Float32Array(REALM_COUNT);
  private readonly beadsUniform = new Float32Array(REALM_COUNT * 4);
  private hoveredIndex: number | null = null;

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

  private getBeadPositionNorm(index: number): readonly [number, number] {
    if (this.isMobile) {
      // Bottom-center horizontal row: 34vw .. 66vw at 94.5vh
      return [0.34 + index * 0.08, 0.945];
    }
    // Right-margin vertical column: 95.5vw at 38vh .. 62vh
    return [0.955, 0.38 + index * 0.06];
  }

  public hitTest(xPx: number, yPx: number): number | null {
    const hitRadiusPx = this.isMobile ? 22 : 18;
    let bestIdx: number | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < REALM_COUNT; i++) {
      const [nx, ny] = this.getBeadPositionNorm(i);
      const bx = nx * this.viewportW;
      const by = ny * this.viewportH;
      const d = Math.hypot(xPx - bx, yPx - by);
      if (d <= hitRadiusPx && d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  public step(params: {
    readonly dt: number;
    readonly drift: number;
    readonly breathValue: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerHoverActive: boolean;
    readonly useDisplayP3: boolean;
  }): PhaseNavFrame {
    const safeDt = clamp(params.dt, 0, 0.05);

    this.hoveredIndex =
      params.pointerHoverActive && !this.isMobile
        ? this.hitTest(params.pointerX, params.pointerY)
        : null;

    const baseRadiusIso = this.isMobile ? 0.0052 : 0.0044;
    const breathPulse = 1 + 0.08 * (params.breathValue - 0.5);

    for (let i = 0; i < REALM_COUNT; i++) {
      const targetHover = this.hoveredIndex === i ? 1 : 0;
      this.hoverWeights[i] = expDamp(this.hoverWeights[i]!, targetHover, 12, safeDt);

      const distDrift = Math.abs(params.drift - i);
      const activeProx = clamp01(1 - distDrift * 1.15);
      const emphasis = Math.max(activeProx, this.hoverWeights[i]! * 0.85);

      const [nx, ny] = this.getBeadPositionNorm(i);
      const off = i * 4;
      this.beadsUniform[off] = nx;
      this.beadsUniform[off + 1] = 1 - ny;
      this.beadsUniform[off + 2] = baseRadiusIso * (1 + 0.65 * emphasis) * (activeProx > 0.5 ? breathPulse : 1);
      this.beadsUniform[off + 3] = emphasis;
    }

    const palette = sampleMovementPalette(params.drift);
    const accentRgb = oklchToLinearRgb(palette.beadAccent, params.useDisplayP3);

    // Emit miniature LUMAIA 3.0 Roman numeral (`I`–`V`) softly beside hovered bead on desktop
    let hoverLabelRun: TextRunSpec | null = null;
    if (!this.isMobile) {
      let peakIdx = -1;
      let peakW = 0.04;
      for (let i = 0; i < REALM_COUNT; i++) {
        if (this.hoverWeights[i]! > peakW) {
          peakW = this.hoverWeights[i]!;
          peakIdx = i;
        }
      }

      if (peakIdx >= 0) {
        const realm = REALMS[peakIdx]!;
        const [nx, ny] = this.getBeadPositionNorm(peakIdx);
        const fontSizePx = clamp(this.viewportH * 0.0155, 11.5, 14.5);
        const labelInk = oklchToLinearRgb(PALETTE.inkLapis, params.useDisplayP3);
        hoverLabelRun = {
          id: `phase-roman-${realm.roman}`,
          text: realm.roman,
          x: nx * this.viewportW - 18,
          y: ny * this.viewportH + fontSizePx * 0.36,
          fontSizePx,
          align: 'right',
          letterSpacingEm: 0.12,
          unfurl: clamp01(peakW * 1.25),
          opacity: clamp01(peakW * 0.82),
          materialClass: 0.25,
          colorStartRgb: labelInk,
          colorEndRgb: accentRgb,
          fluidYieldScale: 0.0,
          breathFloatPx: 0.0,
          showBeads: false,
          srHidden: true,
        };
      }
    }

    return {
      beadsUniform: this.beadsUniform,
      accentRgb,
      hoverLabelRun,
      hoveredIndex: this.hoveredIndex,
    };
  }
}
