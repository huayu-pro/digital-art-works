/**
 * Olafur Eliasson-inspired Broad-Source Soft-Penumbra Triple-Light System.
 *
 * Three wide warm light sources (additive sum = pure sunlit noon alabaster white):
 *   1. Source A — Zenith Honey-Gold     -> casts Air-Cerulean Penumbra
 *   2. Source B — Diagonal Camellia     -> casts Apricot-Saffron Penumbra
 *   3. Source C — Pointer Opal-Sun      -> casts Camellia-Coral Penumbra
 *
 * Soft-penumbra craft: wide feathered blur (10..24px), gentle translucent alpha (0.16..0.28),
 * painterly 'multiply' overlap (ZERO muddy gray, ZERO hard knife-cut silhouettes).
 * Includes surreal Autonomous Soft Shadows gliding 0.22s ahead on swift pointer sweeps.
 */

import {
  formatOklch,
  mixOklab,
  sampleMovementPalette,
  type OklchColor,
} from './colorScore';
import {
  clamp,
  clamp01,
  expDamp,
  GOLDEN_ANGLE,
  lerp,
  SILK_DRIFT,
  softClampSigned,
  Spring2D,
} from './motionPhysics';

export type LightSourceId = 'zenith-gold' | 'diagonal-camellia' | 'pointer-opal';

export interface LightSourceState {
  readonly id: LightSourceId;
  readonly x: number;
  readonly y: number;
  readonly broadRadius: number;
  readonly sourceColor: OklchColor;
  readonly penumbraColor: OklchColor;
}

export interface PenumbraShadowLayer {
  readonly sourceId: LightSourceId;
  readonly dx: number;
  readonly dy: number;
  /** Broad-source soft feather radius in CSS pixels (strictly within 10..24px). */
  readonly blur: number;
  /** Translucent watercolor opacity (strictly within 0.16..0.28). */
  readonly alpha: number;
  readonly color: OklchColor;
  readonly colorCss: string;
  readonly composite: 'multiply';
}

export interface SpectralFeatherBand {
  readonly color: OklchColor;
  readonly colorCss: string;
  readonly angleOffset: number;
  readonly spreadScale: number;
  readonly alpha: number;
}

export interface SpectralFeatherField {
  /** Primary light-to-lens propagation angle in radians (backlit shadow direction). */
  readonly directionAngle: number;
  /** Soft cone half-angle of the restrained 2-3 hue micro-prism fan. */
  readonly fanHalfAngle: number;
  /** Radial reach of the feathered light fan beyond the lens rim. */
  readonly fanReach: number;
  /** Strictly curated 2-3 adjacent + complementary hues (NEVER a 7-color rainbow). */
  readonly bands: readonly SpectralFeatherBand[];
  /** Focused luminous platinum-white caustic hotspot nested inside the lens shadow. */
  readonly focalX: number;
  readonly focalY: number;
  readonly focalRadius: number;
  readonly focalIntensity: number;
}

export interface GpuLightRigUniforms {
  /** Packed WebGL bottom-up UV coordinates for [Sun A, Sun B, Sun C] (6 floats). */
  readonly lightPosUv: Float32Array;
  /**
   * Additive-white-balanced physical trichromatic light fluxes (9 floats).
   * Exact sum = (1.0, 1.0, 1.0) -> unoccluded pure noon white;
   * single occlusion -> Air-Cerulean / Apricot-Honey / Camellia-Coral;
   * double overlap -> subtractive Opal-Mint / Periwinkle-Lapis / Persimmon-Coral.
   */
  readonly lightColorsLinear: Float32Array;
  /** Surreal autonomous shadow slip vector for Sun C in WebGL UV coordinates. */
  readonly autonomousLeadUv: readonly [number, number];
  /** Critically-damped pointer position in WebGL bottom-up UV coordinates. */
  readonly pointerUv: readonly [number, number];
}

const AUTONOMOUS_LEAD_SECONDS = 0.18;

// Exact trichromatic additive-white-balanced flux weights (column sums === 1.00)
const PHYSICAL_SUN_COLORS = new Float32Array([
  0.56, 0.30, 0.14, // Sun A (zenith honey-gold) -> occlusion reveals Air-Cerulean
  0.22, 0.26, 0.52, // Sun B (oblique camellia-sky) -> occlusion reveals Apricot-Honey
  0.22, 0.44, 0.34, // Sun C (pointer opal-prism) -> occlusion reveals Camellia-Coral
]);

export class LightRig {
  private viewportW = 1440;
  private viewportH = 900;
  private pointerX = 720;
  private pointerY = 420;
  private pointerActive = false;
  private pointerIdleSec = 2.0;

  private rawVx = 0;
  private rawVy = 0;
  private pointerSpring: Spring2D;
  private autonomousLeadSpring: Spring2D;

  private elapsed = 0;
  private breathValue = 0.5;
  private movementPosition = 0;
  private sunAngleOffsetRad = 0;
  private readonly gpuLightPosUv = new Float32Array(6);

  public constructor(width = 1440, height = 900) {
    this.viewportW = Math.max(1, width);
    this.viewportH = Math.max(1, height);
    this.pointerX = this.viewportW * 0.54;
    this.pointerY = this.viewportH * 0.44;
    this.pointerSpring = new Spring2D(this.pointerX, this.pointerY, SILK_DRIFT);
    this.autonomousLeadSpring = new Spring2D(0, 0, { k: 56, d: 15.2 });
  }

  public resize(width: number, height: number): void {
    const nextW = Math.max(1, width);
    const nextH = Math.max(1, height);
    if (!this.pointerActive) {
      this.pointerX = nextW * 0.54;
      this.pointerY = nextH * 0.44;
      this.pointerSpring.snap(this.pointerX, this.pointerY);
    }
    this.viewportW = nextW;
    this.viewportH = nextH;
  }

  public setMovementPosition(position: number): void {
    this.movementPosition = clamp(position, 0, 4);
  }

  public setMovementIndex(index: number): void {
    this.setMovementPosition(index);
  }

  public setSunAngleOffset(rad: number): void {
    this.sunAngleOffsetRad = rad;
  }

  public setPointer(x: number, y: number, dtHint = 1 / 60): void {
    const safeDt = clamp(dtHint, 1 / 240, 0.05);
    const instantVx = (x - this.pointerX) / safeDt;
    const instantVy = (y - this.pointerY) / safeDt;

    this.rawVx = expDamp(this.rawVx, instantVx, 14, safeDt);
    this.rawVy = expDamp(this.rawVy, instantVy, 14, safeDt);
    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = true;
    this.pointerIdleSec = 0;
  }

  public releasePointer(): void {
    this.pointerActive = false;
  }

  /** Deterministically snaps pointer and optional velocity (in normalized viewport coords) for audit captures. */
  public setPointerImmediate(xNorm: number, yNorm: number, vxNorm = 0, vyNorm = 0): void {
    const px = clamp01(xNorm) * this.viewportW;
    const py = clamp01(yNorm) * this.viewportH;
    this.pointerX = px;
    this.pointerY = py;
    this.pointerSpring.snap(px, py);
    this.rawVx = vxNorm * this.viewportW;
    this.rawVy = vyNorm * this.viewportH;
    const speed = Math.hypot(this.rawVx, this.rawVy);
    const sweepEngage = clamp01((speed - 55) / 360);
    this.autonomousLeadSpring.snap(
      softClampSigned(this.rawVx * AUTONOMOUS_LEAD_SECONDS, 44) * sweepEngage,
      softClampSigned(this.rawVy * AUTONOMOUS_LEAD_SECONDS, 36) * sweepEngage,
    );
    this.pointerActive = true;
    this.pointerIdleSec = 0;
  }

  public getPointer(): { readonly x: number; readonly y: number; readonly active: boolean } {
    return {
      x: this.pointerSpring.x,
      y: this.pointerSpring.y,
      active: this.pointerActive,
    };
  }

  public getPointerVelocity(): { readonly vx: number; readonly vy: number } {
    return {
      vx: this.rawVx,
      vy: this.rawVy,
    };
  }

  public getAutonomousLeadMagnitude(): number {
    return Math.hypot(this.autonomousLeadSpring.x, this.autonomousLeadSpring.y);
  }

  public update(dt: number, elapsed: number, breathValue: number): void {
    this.elapsed = elapsed;
    this.breathValue = clamp01(breathValue);
    this.pointerIdleSec += dt;

    // Gentle decay of raw pointer speed when pointer rests
    this.rawVx = expDamp(this.rawVx, 0, 7.5, dt);
    this.rawVy = expDamp(this.rawVy, 0, 7.5, dt);

    // When pointer is resting or absent, Source C drifts in a serene sunlit arc
    let targetX = this.pointerX;
    let targetY = this.pointerY;
    if (!this.pointerActive || this.pointerIdleSec > 3.2) {
      const idleBlend = this.pointerActive
        ? clamp01((this.pointerIdleSec - 3.2) / 2.4)
        : 1;
      const orbitX =
        this.viewportW * (0.56 + 0.20 * Math.cos(elapsed * 0.24 + 0.5));
      const orbitY =
        this.viewportH * (0.36 + 0.14 * Math.sin(elapsed * 0.19 + GOLDEN_ANGLE * 0.3));
      targetX = lerp(this.pointerX, orbitX, idleBlend);
      targetY = lerp(this.pointerY, orbitY, idleBlend);
    }

    this.pointerSpring.setTarget(targetX, targetY);
    this.pointerSpring.step(dt);

    // Autonomous Soft Shadow lead: glides 0.22s ahead on swift sweeps, fanning softly like three silk light-mists
    const speed = Math.hypot(this.rawVx, this.rawVy);
    const sweepEngage = clamp01((speed - 55) / 360);
    const leadTargetX =
      softClampSigned(this.rawVx * AUTONOMOUS_LEAD_SECONDS, 44) * sweepEngage;
    const leadTargetY =
      softClampSigned(this.rawVy * AUTONOMOUS_LEAD_SECONDS, 36) * sweepEngage;

    this.autonomousLeadSpring.setTarget(leadTargetX, leadTargetY);
    this.autonomousLeadSpring.step(dt);
  }

  /** Returns the three active broad-area warm luminous light sources (continuously choreographed over drift 0..4). */
  public getSources(movementPosition = this.movementPosition): readonly [
    LightSourceState,
    LightSourceState,
    LightSourceState,
  ] {
    const pos = clamp(movementPosition, 0, 4);
    const palette = sampleMovementPalette(pos);
    const breatheDrift = (this.breathValue - 0.5) * 2;

    // Continuous oblique zenith drift across the 5 movements:
    // M0 upper-right Mediterranean noon -> M1 breezy diagonal slant -> M2 warm symmetric embrace
    // -> M3 open gallery slant -> M4 calm near-zenith stillness
    const sourceAAnchorsX = [0.78, 0.86, 0.72, 0.76, 0.56] as const;
    const sourceAAnchorsY = [-0.16, -0.10, -0.18, -0.14, -0.22] as const;
    const sourceBAnchorsX = [0.14, 0.10, 0.24, 0.16, 0.42] as const;
    const sourceBAnchorsY = [-0.06, -0.14, -0.12, -0.08, -0.20] as const;

    const i0 = Math.floor(pos);
    const i1 = Math.min(4, i0 + 1);
    const frac = pos - i0;
    const axBase = lerp(sourceAAnchorsX[i0] ?? 0.78, sourceAAnchorsX[i1] ?? 0.78, frac);
    const ayBase = lerp(sourceAAnchorsY[i0] ?? -0.16, sourceAAnchorsY[i1] ?? -0.16, frac);
    const bxBase = lerp(sourceBAnchorsX[i0] ?? 0.14, sourceBAnchorsX[i1] ?? 0.14, frac);
    const byBase = lerp(sourceBAnchorsY[i0] ?? -0.06, sourceBAnchorsY[i1] ?? -0.06, frac);

    const cosOff = Math.cos(this.sunAngleOffsetRad);
    const sinOff = Math.sin(this.sunAngleOffsetRad);
    const rotateAroundZenith = (nx: number, ny: number): readonly [number, number] => {
      const rx = nx - 0.5;
      const ry = ny - 0.45;
      return [0.5 + rx * cosOff - ry * sinOff, 0.45 + rx * sinOff + ry * cosOff];
    };

    const [axRot, ayRot] = rotateAroundZenith(
      axBase + 0.062 * Math.sin(this.elapsed * 0.17),
      ayBase + 0.045 * Math.sin(this.elapsed * 0.11 + 0.72) + 0.02 * breatheDrift,
    );
    const [bxRot, byRot] = rotateAroundZenith(
      bxBase + 0.048 * Math.cos(this.elapsed * 0.14 * Math.PI * 0.5) + 0.022 * breatheDrift,
      byBase + 0.052 * breatheDrift,
    );

    const sourceA: LightSourceState = {
      id: 'zenith-gold',
      // Slow Lissajous trajectory across zenith noon sky rotated by continuous sunRigAngleOffset
      x: this.viewportW * axRot,
      y: this.viewportH * ayRot,
      broadRadius: Math.max(this.viewportW, this.viewportH) * 0.42,
      sourceColor: { l: 0.945, c: 0.095, h: 86 },
      penumbraColor: palette.shadowCerulean,
    };

    const sourceB: LightSourceState = {
      id: 'diagonal-camellia',
      // Gentle 0.14 Hz breath-coupled oblique sway rotated by continuous sunRigAngleOffset
      x: this.viewportW * bxRot,
      y: this.viewportH * byRot,
      broadRadius: Math.max(this.viewportW, this.viewportH) * 0.38,
      sourceColor: { l: 0.920, c: 0.088, h: 18 },
      penumbraColor: palette.shadowApricot,
    };

    const sourceC: LightSourceState = {
      id: 'pointer-opal',
      x: this.pointerSpring.x,
      y: this.pointerSpring.y,
      broadRadius: Math.max(this.viewportW, this.viewportH) * 0.34,
      sourceColor: { l: 0.940, c: 0.068, h: 204 },
      penumbraColor: palette.shadowCamellia,
    };

    return [sourceA, sourceB, sourceC];
  }

  /**
   * Packs the live 3-source Eliasson light rig into zero-allocation WebGL2 bottom-up UV uniforms
   * for SpectralOptics, RadianceCascades, and LuminousCompositor.
   */
  public getGpuLightUniforms(movementPosition = this.movementPosition): GpuLightRigUniforms {
    const [sourceA, sourceB, sourceC] = this.getSources(movementPosition);
    const invW = 1 / Math.max(1, this.viewportW);
    const invH = 1 / Math.max(1, this.viewportH);

    // WebGL bottom-up UV: u = x / W, v = 1 - y / H
    this.gpuLightPosUv[0] = sourceA.x * invW;
    this.gpuLightPosUv[1] = 1 - sourceA.y * invH;
    this.gpuLightPosUv[2] = sourceB.x * invW;
    this.gpuLightPosUv[3] = 1 - sourceB.y * invH;
    this.gpuLightPosUv[4] = sourceC.x * invW;
    this.gpuLightPosUv[5] = 1 - sourceC.y * invH;

    return {
      lightPosUv: this.gpuLightPosUv,
      lightColorsLinear: PHYSICAL_SUN_COLORS,
      autonomousLeadUv: [
        this.autonomousLeadSpring.x * invW,
        -this.autonomousLeadSpring.y * invH,
      ],
      pointerUv: [
        clamp01(this.pointerSpring.x * invW),
        clamp01(1 - this.pointerSpring.y * invH),
      ],
    };
  }

  /**
   * Computes the three broad-source soft-penumbra translucent colored shadows for an object
   * at (x, y) floating at normalized sunlit elevation (default 1.0).
   */
  public computeShadowLayers(
    x: number,
    y: number,
    elevation = 1.0,
    movementPosition = this.movementPosition,
  ): readonly [PenumbraShadowLayer, PenumbraShadowLayer, PenumbraShadowLayer] {
    const [sourceA, sourceB, sourceC] = this.getSources(movementPosition);
    const elev = clamp(elevation, 0.35, 2.2);
    const diag = Math.hypot(this.viewportW, this.viewportH);
    const breathLift = 1 + 0.16 * this.breathValue;

    const leadX = this.autonomousLeadSpring.x;
    const leadY = this.autonomousLeadSpring.y;

    const buildLayer = (
      source: LightSourceState,
      baseSpreadPx: number,
      baseBlurPx: number,
      baseAlpha: number,
      fanAngleRad: number,
      leadWeight: number,
    ): PenumbraShadowLayer => {
      const vx = x - source.x;
      const vy = y - source.y;
      const dist = Math.hypot(vx, vy) + 1e-4;
      const nx = vx / dist;
      const ny = vy / dist;
      const distFactor = clamp(dist / (diag * 0.58), 0.35, 1.35);

      // Rotate autonomous lead slightly per source so the 3 silk ribbons separate softly
      const cosA = Math.cos(fanAngleRad);
      const sinA = Math.sin(fanAngleRad);
      const rotLeadX = (leadX * cosA - leadY * sinA) * leadWeight;
      const rotLeadY = (leadX * sinA + leadY * cosA) * leadWeight;

      const reach = baseSpreadPx * elev * breathLift * (0.62 + 0.48 * distFactor);
      const dx = nx * reach + rotLeadX;
      const dy = ny * reach + rotLeadY;

      const leadSpeedNorm = clamp01(Math.hypot(rotLeadX, rotLeadY) / 28);
      // Enforce Law 2 broad-source soft penumbra bounds: blur in [10, 24], alpha in [0.16, 0.28]
      const blur = clamp(
        baseBlurPx * (0.85 + 0.28 * elev) + 3.5 * this.breathValue + 3.0 * leadSpeedNorm,
        10,
        24,
      );
      const alpha = clamp(
        baseAlpha * (1.06 - 0.12 * this.breathValue) + 0.02 * leadSpeedNorm,
        0.16,
        0.28,
      );

      return {
        sourceId: source.id,
        dx,
        dy,
        blur,
        alpha,
        color: source.penumbraColor,
        colorCss: formatOklch(source.penumbraColor, alpha),
        composite: 'multiply',
      };
    };

    const ceruleanLayer = buildLayer(sourceA, 17.5, 13.5, 0.24, -0.28, 0.80);
    const apricotLayer = buildLayer(sourceB, 17.5, 14.5, 0.22, 0.26, 0.96);
    const camelliaLayer = buildLayer(sourceC, 16.5, 13.0, 0.23, 0.02, 1.24);

    return [ceruleanLayer, apricotLayer, camelliaLayer];
  }

  /**
   * Computes a restrained museum-grade 2-3 hue spectral edge-feather fan and focused
   * platinum-white caustic hotspot on the backlit side of a translucent luminous lens.
   * NEVER produces a garish 7-band cartoon rainbow.
   */
  public computeSpectralFeather(
    lensX: number,
    lensY: number,
    lensRadius: number,
    movementPosition = this.movementPosition,
  ): SpectralFeatherField {
    const [sourceA, , sourceC] = this.getSources(movementPosition);
    const palette = sampleMovementPalette(movementPosition);

    // Weighted blend of zenith sunlight and pointer opal-sun for organic directionality
    const effectiveLightX = lerp(sourceA.x, sourceC.x, 0.52);
    const effectiveLightY = lerp(sourceA.y, sourceC.y, 0.52);
    const vx = lensX - effectiveLightX;
    const vy = lensY - effectiveLightY;
    const dist = Math.hypot(vx, vy) + 1e-4;
    const directionAngle = Math.atan2(vy, vx);
    const nx = vx / dist;
    const ny = vy / dist;

    const r = Math.max(12, lensRadius);
    const [hue0, hue1, hue2] = palette.spectralFeather;
    const softCenter = mixOklab(hue1, palette.specularVeil, 0.24);

    // Strictly 3 curated velvety hues gently staggered across a narrow optical dispersion arc
    const bands: readonly SpectralFeatherBand[] = [
      {
        color: hue0,
        colorCss: formatOklch(hue0, 0.24),
        angleOffset: -0.19,
        spreadScale: 0.94,
        alpha: 0.24,
      },
      {
        color: softCenter,
        colorCss: formatOklch(softCenter, 0.20),
        angleOffset: 0.0,
        spreadScale: 1.06,
        alpha: 0.20,
      },
      {
        color: hue2,
        colorCss: formatOklch(hue2, 0.22),
        angleOffset: 0.19,
        spreadScale: 0.96,
        alpha: 0.22,
      },
    ];

    // Focused caustic platinum-white bright spot resting softly inside the lens shadow
    const focalDistance = r * (0.48 + 0.10 * this.breathValue);
    return {
      directionAngle,
      fanHalfAngle: 0.56,
      fanReach: r * (0.78 + 0.12 * this.breathValue),
      bands,
      focalX: lensX + nx * focalDistance,
      focalY: lensY + ny * focalDistance,
      focalRadius: r * (0.28 + 0.05 * this.breathValue),
      focalIntensity: 0.62 + 0.18 * this.breathValue,
    };
  }
}
