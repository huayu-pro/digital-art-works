/**
 * Realm 1 (`drift = 1.0`) — Bidirectional Fluid-Coupled Luminous Wind Filaments
 * (`《风弦莫尔 / CURRENTS OF OPEN AIR》`).
 *
 * Three translucent self-emitting silk strings spanning golden oblique angles:
 *   - Each runs an independent 32-node 1D damped wave equation with pinned endpoints.
 *   - Bidirectionally coupled to EtherFluid: Eulerian velocity sways the strings;
 *     plucking/sweeping injects laminar tangential chromatic dye into EtherFluid AND
 *     coherent cylindrical optical wave trains into OpticalWaveField (`uWaveTex`).
 *   - Plucking two adjacent strings produces real GPU 2D wave crest superposition —
 *     a genuine physical optical Moire interference veil bending LUMAIA 3.0 light behind it.
 *   - Emits directly into OpticalMeshBuilder (`uSceneOpticalA` materialClass = 0.75) so
 *     6-level Radiance Cascades traces true colored global illumination off every string!
 */

import { PALETTE } from '../core/colorScore';
import { clamp, clamp01, lerp } from '../core/motionPhysics';
import type { EtherFluid } from '../gpu/etherFluid';
import type { OpticalWaveField } from '../gpu/opticalWaveField';
import {
  REALM1_FILAMENTS_DESKTOP,
  REALM1_FILAMENTS_MOBILE,
  type FilamentAnchor,
  type FilamentTone,
} from '../movements/realmsData';
import { oklchToLinearRgb, type OpticalMeshBuilder } from '../typeface/lumaiaEngine';
import type { LinearRgb } from '../typeface/types';

const NODE_COUNT = 32;
const WAVE_C_SQ = 0.24; // Courant-safe 1D wave speed squared
const STRING_DAMPING = 0.022;
const MAX_DISP_PX = 38;
const SUBSTEP_DT = 1 / 120;

interface FilamentState {
  readonly id: string;
  readonly tone: FilamentTone;
  readonly phase: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  readonly u: Float32Array;
  readonly uPrev: Float32Array;
  readonly uNext: Float32Array;
  energy: number;
  pluckEnergy: number;
  waveEmitCooldown: number;
  dyeEmitCooldown: number;
  lastAudioPluckMs: number;
}

function toneToLinearRgb(tone: FilamentTone, useDisplayP3: boolean): LinearRgb {
  switch (tone) {
    case 'cerulean':
      return oklchToLinearRgb({ l: 0.68, c: 0.145, h: 248 }, useDisplayP3);
    case 'pistachio':
      return oklchToLinearRgb({ l: 0.78, c: 0.138, h: 126 }, useDisplayP3);
    case 'opal':
      return oklchToLinearRgb(PALETTE.opalMist, useDisplayP3);
  }
}

function toneToOklabDelta(tone: FilamentTone): readonly [number, number, number] {
  switch (tone) {
    case 'cerulean':
      return [-0.055, -0.042, -0.135];
    case 'pistachio':
      return [-0.022, -0.072, 0.092];
    case 'opal':
      return [-0.028, -0.058, -0.052];
  }
}

/**
 * Closest approach parameter t in [0,1] between segment (a0->a1) and segment (b0->b1),
 * returning both shortest distance and exact parametric crossing location on segment b.
 */
function segmentSegmentDist(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): { readonly dist: number; readonly tB: number; readonly crossed: boolean } {
  const dax = ax1 - ax0;
  const day = ay1 - ay0;
  const dbx = bx1 - bx0;
  const dby = by1 - by0;

  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) > 1e-6) {
    const rpx = bx0 - ax0;
    const rpy = by0 - ay0;
    const tA = (rpx * dby - rpy * dbx) / denom;
    const tB = (rpx * day - rpy * dax) / denom;
    if (tA >= 0 && tA <= 1 && tB >= 0 && tB <= 1) {
      return { dist: 0, tB, crossed: true };
    }
  }

  // Fallback: shortest distance from endpoint a1 to segment b
  const bLenSq = dbx * dbx + dby * dby;
  const tB = bLenSq > 1e-6 ? clamp01(((ax1 - bx0) * dbx + (ay1 - by0) * dby) / bLenSq) : 0.5;
  const px = bx0 + dbx * tB;
  const py = by0 + dby * tB;
  return { dist: Math.hypot(ax1 - px, ay1 - py), tB, crossed: false };
}

export class ResonantFilaments {
  private readonly filaments: FilamentState[] = [];
  private isMobile = false;
  private accumSec = 0;

  public constructor(viewportW: number) {
    this.isMobile = viewportW < 720;
    this.rebuildAnchors();
  }

  private getAnchors(): readonly FilamentAnchor[] {
    return this.isMobile ? REALM1_FILAMENTS_MOBILE : REALM1_FILAMENTS_DESKTOP;
  }

  private rebuildAnchors(): void {
    const anchors = this.getAnchors();
    if (this.filaments.length === anchors.length) {
      for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i]!;
        const f = this.filaments[i]!;
        f.startX = a.startX;
        f.startY = a.startY;
        f.endX = a.endX;
        f.endY = a.endY;
      }
      return;
    }

    this.filaments.length = 0;
    for (const a of anchors) {
      this.filaments.push({
        id: a.id,
        tone: a.tone,
        phase: a.phase,
        startX: a.startX,
        startY: a.startY,
        endX: a.endX,
        endY: a.endY,
        u: new Float32Array(NODE_COUNT),
        uPrev: new Float32Array(NODE_COUNT),
        uNext: new Float32Array(NODE_COUNT),
        energy: 0,
        pluckEnergy: 0,
        waveEmitCooldown: 0,
        dyeEmitCooldown: 0,
        lastAudioPluckMs: 0,
      });
    }
  }

  public resize(viewportW: number): void {
    const nextMobile = viewportW < 720;
    if (nextMobile !== this.isMobile) {
      this.isMobile = nextMobile;
      this.rebuildAnchors();
    }
  }

  /**
   * Detects pointer sweep crossings & brushes across the 3 wind filaments,
   * exciting the 1D wave string and coupling directly into EtherFluid & OpticalWaveField.
   */
  public handlePointerSweep(
    prevXNorm: number,
    prevYNorm: number,
    currXNorm: number,
    currYNorm: number,
    speedNorm: number,
    realm1Weight: number,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
    onPluck?: (index: number, tAlong: number, strength: number, xNorm: number) => void,
  ): void {
    if (realm1Weight < 0.2) return;

    for (let i = 0; i < this.filaments.length; i++) {
      const fil = this.filaments[i]!;
      const hit = segmentSegmentDist(
        prevXNorm,
        prevYNorm,
        currXNorm,
        currYNorm,
        fil.startX,
        fil.startY,
        fil.endX,
        fil.endY,
      );

      if (hit.crossed || hit.dist < 0.032) {
        const dx = fil.endX - fil.startX;
        const dy = fil.endY - fil.startY;
        const len = Math.hypot(dx, dy) || 1;
        const tx = dx / len;
        const ty = dy / len;
        const nx = -ty;
        const ny = tx;

        const moveDx = currXNorm - prevXNorm;
        const moveDy = currYNorm - prevYNorm;
        const normalSign = moveDx * nx + moveDy * ny >= 0 ? 1 : -1;
        const gain = hit.crossed ? 1.0 : 1.0 - hit.dist / 0.032;
        const strength = clamp(0.45 + speedNorm * 0.42, 0.35, 1.35) * gain * realm1Weight;

        this.pluckFilamentInternal(i, hit.tB, normalSign * strength, etherFluid, waveField, onPluck);
      }
    }
  }

  /** Programmatic / deterministic pluck (also used by visual Moire audit). */
  public pluckFilament(
    index: number,
    tAlong: number,
    signedStrength: number,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
    onPluck?: (index: number, tAlong: number, strength: number, xNorm: number) => void,
  ): void {
    const safeIdx = Math.max(0, Math.min(this.filaments.length - 1, Math.round(index)));
    this.pluckFilamentInternal(safeIdx, clamp01(tAlong), signedStrength, etherFluid, waveField, onPluck);
  }

  private pluckFilamentInternal(
    index: number,
    tAlong: number,
    signedStrength: number,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
    onPluck?: (index: number, tAlong: number, strength: number, xNorm: number) => void,
  ): void {
    const fil = this.filaments[index];
    if (!fil) return;

    const centerNode = clamp(tAlong * (NODE_COUNT - 1), 2, NODE_COUNT - 3);
    const ampPx = clamp(signedStrength * 18.5, -MAX_DISP_PX * 0.85, MAX_DISP_PX * 0.85);

    // Gaussian pluck profile across the 32 wave nodes
    for (let k = 1; k < NODE_COUNT - 1; k++) {
      const dist = (k - centerNode) / 3.4;
      const w = Math.exp(-dist * dist);
      fil.u[k] = clamp(fil.u[k]! + ampPx * w, -MAX_DISP_PX, MAX_DISP_PX);
      fil.uPrev[k] = clamp(fil.uPrev[k]! + ampPx * w * 0.45, -MAX_DISP_PX, MAX_DISP_PX);
    }

    fil.energy = clamp01(fil.energy + Math.abs(signedStrength) * 0.58);
    fil.pluckEnergy = clamp01(fil.pluckEnergy + Math.abs(signedStrength) * 0.85);

    // 1. Inject tangential silky laminar chromatic light into Eulerian fluid
    const dx = fil.endX - fil.startX;
    const dy = fil.endY - fil.startY;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const px = lerp(fil.startX, fil.endX, tAlong);
    const py = lerp(fil.startY, fil.endY, tAlong);

    const swatch = toneToOklabDelta(fil.tone);
    const speedMag = clamp(Math.abs(signedStrength) * 1.9, 0.75, 2.8);
    etherFluid.splat(
      px,
      py,
      tx * speedMag * (signedStrength >= 0 ? 1 : -1),
      ty * speedMag * (signedStrength >= 0 ? 1 : -1),
      swatch,
      0.082,
      clamp(0.42 + Math.abs(signedStrength) * 0.25, 0.35, 0.72),
    );

    // 2. Launch a coherent cylindrical optical wave front along the filament span into uWaveTex!
    //    Plucking two adjacent strings causes direct GPU 2D wave interference (optical Moire veil).
    const spanHalf = 0.24;
    const t0 = clamp01(tAlong - spanHalf);
    const t1 = clamp01(tAlong + spanHalf);
    const x0 = lerp(fil.startX, fil.endX, t0);
    const y0 = lerp(fil.startY, fil.endY, t0);
    const x1 = lerp(fil.startX, fil.endX, t1);
    const y1 = lerp(fil.startY, fil.endY, t1);

    waveField.emitLineWave(
      x0,
      y0,
      x1,
      y1,
      clamp(Math.abs(signedStrength) * 0.52, 0.28, 0.68) * (signedStrength >= 0 ? 1 : -1),
      0.022,
    );
    fil.waveEmitCooldown = 0.085;
    fil.dyeEmitCooldown = 0.095;

    // 3. Acoustic felt-modal harmonic resonance (75ms per-string debounce prevents brush chatter)
    if (onPluck) {
      const nowMs = performance.now();
      if (nowMs - fil.lastAudioPluckMs >= 75) {
        fil.lastAudioPluckMs = nowMs;
        onPluck(index, tAlong, Math.abs(signedStrength), px);
      }
    }
  }

  /** Steps the 32-node 1D damped wave equation with bidirectional EtherFluid & OpticalWaveField coupling. */
  public step(
    dt: number,
    time: number,
    breathValue: number,
    realm1Weight: number,
    reducedMotion: boolean,
    etherFluid: EtherFluid,
    waveField: OpticalWaveField,
  ): void {
    const safeDt = clamp(dt, 0, 0.04);
    if (safeDt <= 0 || realm1Weight < 0.01) return;

    if (reducedMotion) {
      for (const fil of this.filaments) {
        fil.u.fill(0);
        fil.uPrev.fill(0);
        fil.energy = 0;
      }
      return;
    }

    this.accumSec = Math.min(this.accumSec + safeDt, SUBSTEP_DT * 6);
    while (this.accumSec >= SUBSTEP_DT) {
      this.accumSec -= SUBSTEP_DT;

      for (const fil of this.filaments) {
        const dx = fil.endX - fil.startX;
        const dy = fil.endY - fil.startY;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;

        fil.uNext[0] = 0;
        fil.uNext[NODE_COUNT - 1] = 0;

        let energyAcc = 0;
        for (let k = 1; k < NODE_COUNT - 1; k++) {
          const frac = k / (NODE_COUNT - 1);
          const wx = lerp(fil.startX, fil.endX, frac);
          const wy = lerp(fil.startY, fil.endY, frac);

          // Fluid -> String bidirectional breeze coupling
          const [fvx, fvy] = etherFluid.sampleViewportVelocity(wx, wy);
          const normalFlow = fvx * nx + fvy * ny;
          const breathSway =
            Math.sin(Math.PI * frac) *
            Math.sin(time * 0.95 + fil.phase + frac * 1.4) *
            (0.08 + 0.07 * breathValue);
          const drive = (normalFlow * 0.36 + breathSway) * realm1Weight;

          const uC = fil.u[k]!;
          const uP = fil.uPrev[k]!;
          const lap = fil.u[k - 1]! - 2 * uC + fil.u[k + 1]!;
          const nextVal =
            2 * uC - uP + WAVE_C_SQ * lap - STRING_DAMPING * (uC - uP) + drive;

          const clamped = clamp(nextVal, -MAX_DISP_PX, MAX_DISP_PX);
          fil.uNext[k] = clamped;
          energyAcc += Math.abs(clamped - uP);
        }

        // Rotate buffers
        fil.uPrev.set(fil.u);
        fil.u.set(fil.uNext);

        const instEnergy = clamp01(energyAcc / 26);
        fil.energy = Math.max(instEnergy, fil.energy * Math.exp(-SUBSTEP_DT * 1.6));
      }
    }

    // Resonant continuous secondary wave emission strictly from active plucks (never ambient idle sway)
    for (const fil of this.filaments) {
      fil.pluckEnergy *= Math.exp(-safeDt * 0.95);
      fil.waveEmitCooldown = Math.max(0, fil.waveEmitCooldown - safeDt);
      fil.dyeEmitCooldown = Math.max(0, fil.dyeEmitCooldown - safeDt);

      if (fil.pluckEnergy > 0.22 && fil.waveEmitCooldown <= 0) {
        let peakIdx = NODE_COUNT >> 1;
        let peakVel = 0;
        for (let k = 3; k < NODE_COUNT - 3; k++) {
          const v = fil.u[k]! - fil.uPrev[k]!;
          if (Math.abs(v) > Math.abs(peakVel)) {
            peakVel = v;
            peakIdx = k;
          }
        }
        const tPeak = peakIdx / (NODE_COUNT - 1);
        const t0 = clamp01(tPeak - 0.24);
        const t1 = clamp01(tPeak + 0.24);
        waveField.emitLineWave(
          lerp(fil.startX, fil.endX, t0),
          lerp(fil.startY, fil.endY, t0),
          lerp(fil.startX, fil.endX, t1),
          lerp(fil.startY, fil.endY, t1),
          clamp(peakVel * 0.095, -0.38, 0.38) * realm1Weight * fil.pluckEnergy,
          0.020,
        );
        fil.waveEmitCooldown = 0.11;
      }

      if (fil.pluckEnergy > 0.28 && fil.dyeEmitCooldown <= 0) {
        const tMid = 0.5 + 0.2 * Math.sin(time * 2.1 + fil.phase);
        const dx = fil.endX - fil.startX;
        const dy = fil.endY - fil.startY;
        const len = Math.hypot(dx, dy) || 1;
        etherFluid.splat(
          lerp(fil.startX, fil.endX, tMid),
          lerp(fil.startY, fil.endY, tMid),
          (dx / len) * 0.85 * fil.pluckEnergy,
          (dy / len) * 0.85 * fil.pluckEnergy,
          toneToOklabDelta(fil.tone),
          0.075,
          0.22 * fil.pluckEnergy * realm1Weight,
        );
        fil.dyeEmitCooldown = 0.18;
      }
    }
  }

  public getTotalEnergy(): number {
    let sum = 0;
    for (const f of this.filaments) sum += f.pluckEnergy;
    return clamp01(sum / Math.max(1, this.filaments.length));
  }

  /**
   * Emits all 3 vibrating silk filaments directly into LUMAIA's OpticalMeshBuilder
   * with `materialClass = 0.75` (true self-emitting Radiance Cascades light ribbons!).
   */
  public emitOpticalMesh(
    mesh: OpticalMeshBuilder,
    viewportW: number,
    viewportH: number,
    realm1Weight: number,
    breathValue: number,
    useDisplayP3: boolean,
    aaPadPx: number,
  ): void {
    if (realm1Weight <= 0.01) return;

    const baseHalfW = (this.isMobile ? 1.85 : 2.35) * (0.92 + 0.14 * breathValue);
    const pad = Math.max(1.0, aaPadPx);

    for (const fil of this.filaments) {
      const rgb = toneToLinearRgb(fil.tone, useDisplayP3);
      const sx = fil.startX * viewportW;
      const sy = fil.startY * viewportH;
      const ex = fil.endX * viewportW;
      const ey = fil.endY * viewportH;

      const dx = ex - sx;
      const dy = ey - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nxBase = -dy / len;
      const nyBase = dx / len;

      const ptsX = new Float32Array(NODE_COUNT);
      const ptsY = new Float32Array(NODE_COUNT);
      for (let k = 0; k < NODE_COUNT; k++) {
        const f = k / (NODE_COUNT - 1);
        const disp = fil.u[k]!;
        ptsX[k] = lerp(sx, ex, f) + nxBase * disp;
        ptsY[k] = lerp(sy, ey, f) + nyBase * disp;
      }

      const leftIdx: number[] = [];
      const rightIdx: number[] = [];

      // Luminous excitation brightens filament emission smoothly when plucked
      const glowBoost = 1.0 + 0.35 * fil.energy;
      const cr = Math.min(1.4, rgb[0] * glowBoost);
      const cg = Math.min(1.4, rgb[1] * glowBoost);
      const cb = Math.min(1.4, rgb[2] * glowBoost);

      for (let k = 0; k < NODE_COUNT; k++) {
        const kPrev = Math.max(0, k - 1);
        const kNext = Math.min(NODE_COUNT - 1, k + 1);
        const tdx = ptsX[kNext]! - ptsX[kPrev]!;
        const tdy = ptsY[kNext]! - ptsY[kPrev]!;
        const tLen = Math.hypot(tdx, tdy) || 1;
        const nx = -tdy / tLen;
        const ny = tdx / tLen;

        const frac = k / (NODE_COUNT - 1);
        // Gentle silk taper toward both open ends (never needle-sharp)
        const endTaper = 0.45 + 0.55 * Math.sin(Math.PI * frac);
        const halfW = baseHalfW * endTaper * (1.0 + 0.38 * fil.energy);
        const acrossOuter = 1.0 + pad / Math.max(halfW, 0.6);
        const nodeOpacity = clamp01(realm1Weight * (0.64 + 0.28 * fil.energy) * (0.4 + 0.6 * Math.sin(Math.PI * frac)));

        const px = ptsX[k]!;
        const py = ptsY[k]!;

        const li = mesh.pushVertex(
          px - nx * (halfW + pad),
          py - ny * (halfW + pad),
          -acrossOuter,
          nx,
          ny,
          cr,
          cg,
          cb,
          0.75,
          nodeOpacity,
          0.0,
        );
        const ri = mesh.pushVertex(
          px + nx * (halfW + pad),
          py + ny * (halfW + pad),
          acrossOuter,
          nx,
          ny,
          cr,
          cg,
          cb,
          0.75,
          nodeOpacity,
          0.0,
        );
        leftIdx.push(li);
        rightIdx.push(ri);
      }

      for (let k = 0; k < NODE_COUNT - 1; k++) {
        const l0 = leftIdx[k]!;
        const r0 = rightIdx[k]!;
        const l1 = leftIdx[k + 1]!;
        const r1 = rightIdx[k + 1]!;
        mesh.pushTriangle(l0, r0, r1);
        mesh.pushTriangle(l0, r1, l1);
      }
    }
  }
}
