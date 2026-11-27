/**
 * 《流曦体 / LUMAIA 3.0》 Parametric Light-Ribbon Unfurling, Fluid-Yielding Spine &
 * 3D Optical-Relief GPU Mesh Emitter.
 *
 * Core pipeline per frame:
 *   1. Adaptive arc-length spline sampling (N = 28..44 per CubicStroke, cached per glyph)
 *   2. Continuous topological unfurling via smoothstep(phaseOrder * 0.45, phaseOrder * 0.45 + 0.55, unfurl)
 *   3. Fluid-yielding calligraphic spine displacement (strictly clamped <= 0.14 * fontSizePx)
 *      + 0.14 Hz breath tracking dilation & +-2.2px buoyant lift
 *   4. Warm 1:3.2 sunlit ribbon width envelope (nib = -24 deg, taperStart/End >= 0.35, concave clamp)
 *   5. Interleaved GPU triangle mesh emission (ribbon strips + 8-segment spherical Warm Droplet
 *      End-Caps + 16-segment luminous LightBeadAccent spheres) with sub-pixel AA guard skirts.
 */

import {
  linearSrgbToLinearP3,
  oklabToLinearSrgb,
  oklchToOklab,
  PALETTE,
  type OklchColor,
} from '../core/colorScore';
import { clamp, clamp01, lerp, smoothstep } from '../core/motionPhysics';
import { GLYPH_REGISTRY, KERNING_TABLE } from './glyphRegistry';
import type {
  CubicStroke,
  FluidDisplacementSampler,
  GlyphDefinition,
  LightBeadColorRole,
  LinearRgb,
  OpticalMaterialClass,
  OpticalMeshStats,
  TextRunSpec,
} from './types';

export const LUMAIA_METRICS = {
  emSize: 100,
  ascenderY: 8,
  capTopY: 14,
  baselineY: 92,
  descenderY: 114,
  latinBaseWidth: 11.6,
  cjkBaseWidth: 8.6,
  nibAngleRad: (-24 * Math.PI) / 180,
  capSegments: 8,
  beadSegments: 16,
  /**
   * Interleaved vertex layout (11 floats = 44 bytes):
   *   [0..1]  aPos           (vec2 viewport px)
   *   [2]     aAcross        (float cross-section [-1..+1] + AA skirt)
   *   [3..4]  aNormal2D      (vec2 ribbon outward normal OR radial cap/bead vector)
   *   [5..7]  aColorRGB      (vec3 linear Display-P3 / sRGB color)
   *   [8]     aMaterialClass (float 0.25 | 0.75 | 1.0)
   *   [9]     aOpacity       (float 0..1)
   *   [10]    aIsRadial      (float 0 = ribbon strip, 1 = spherical droplet cap / bead)
   */
  vertexStrideFloats: 11,
} as const;

interface SpineSample {
  readonly x: number;
  readonly y: number;
  readonly tx: number;
  readonly ty: number;
  readonly kappa: number;
  /** Normalized cumulative arc length s in [0, 1]. */
  readonly s: number;
  /** Cubic Bézier parameter t in [0, 1]. */
  readonly t: number;
}

interface CachedStrokeSpine {
  readonly stroke: CubicStroke;
  readonly samples: readonly SpineSample[];
  readonly totalArcLen: number;
}

interface WorldSpinePoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  kappaPx: number;
  s: number;
}

/** Reusable CPU geometry buffer uploaded once per frame to OpticalSceneAtlas VBO/IBO. */
export class OpticalMeshBuilder {
  public vertices: Float32Array;
  public indices: Uint32Array;
  public vertexCount = 0;
  public indexCount = 0;
  public strokeCount = 0;
  public beadCount = 0;
  public maxFluidDispPx = 0;

  private vertexCapacity: number;
  private indexCapacity: number;

  public constructor(initialVertexCapacity = 16384, initialIndexCapacity = 49152) {
    this.vertexCapacity = initialVertexCapacity;
    this.indexCapacity = initialIndexCapacity;
    this.vertices = new Float32Array(this.vertexCapacity * LUMAIA_METRICS.vertexStrideFloats);
    this.indices = new Uint32Array(this.indexCapacity);
  }

  public reset(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
    this.strokeCount = 0;
    this.beadCount = 0;
    this.maxFluidDispPx = 0;
  }

  private ensureVertices(additional: number): void {
    const needed = this.vertexCount + additional;
    if (needed <= this.vertexCapacity) return;
    while (this.vertexCapacity < needed) {
      this.vertexCapacity *= 2;
    }
    const next = new Float32Array(this.vertexCapacity * LUMAIA_METRICS.vertexStrideFloats);
    next.set(this.vertices.subarray(0, this.vertexCount * LUMAIA_METRICS.vertexStrideFloats));
    this.vertices = next;
  }

  private ensureIndices(additional: number): void {
    const needed = this.indexCount + additional;
    if (needed <= this.indexCapacity) return;
    while (this.indexCapacity < needed) {
      this.indexCapacity *= 2;
    }
    const next = new Uint32Array(this.indexCapacity);
    next.set(this.indices.subarray(0, this.indexCount));
    this.indices = next;
  }

  public pushVertex(
    x: number,
    y: number,
    across: number,
    nx: number,
    ny: number,
    r: number,
    g: number,
    b: number,
    materialClass: number,
    opacity: number,
    isRadial: number,
  ): number {
    this.ensureVertices(1);
    const idx = this.vertexCount;
    const base = idx * LUMAIA_METRICS.vertexStrideFloats;
    const v = this.vertices;
    v[base] = x;
    v[base + 1] = y;
    v[base + 2] = across;
    v[base + 3] = nx;
    v[base + 4] = ny;
    v[base + 5] = r;
    v[base + 6] = g;
    v[base + 7] = b;
    v[base + 8] = materialClass;
    v[base + 9] = opacity;
    v[base + 10] = isRadial;
    this.vertexCount = idx + 1;
    return idx;
  }

  public pushTriangle(i0: number, i1: number, i2: number): void {
    this.ensureIndices(3);
    const base = this.indexCount;
    this.indices[base] = i0;
    this.indices[base + 1] = i1;
    this.indices[base + 2] = i2;
    this.indexCount = base + 3;
  }

  public getStats(): OpticalMeshStats {
    return {
      strokeCount: this.strokeCount,
      beadCount: this.beadCount,
      vertexCount: this.vertexCount,
      triangleCount: Math.floor(this.indexCount / 3),
      maxFluidDispPx: this.maxFluidDispPx,
    };
  }
}

/** Converts curated OKLCH token into linear Display-P3 or linear sRGB triplet. */
export function oklchToLinearRgb(color: OklchColor, useDisplayP3: boolean): LinearRgb {
  const linSrgb = oklabToLinearSrgb(oklchToOklab(color));
  const target = useDisplayP3 ? linearSrgbToLinearP3(linSrgb) : linSrgb;
  return [clamp01(target.r), clamp01(target.g), clamp01(target.b)];
}

export function beadRoleToLinearRgb(role: LightBeadColorRole, useDisplayP3: boolean): LinearRgb {
  switch (role) {
    case 'saffron':
      return oklchToLinearRgb(PALETTE.saffronNoon, useDisplayP3);
    case 'persimmon':
      return oklchToLinearRgb(PALETTE.persimmonGlow, useDisplayP3);
    case 'cerulean':
      return oklchToLinearRgb(PALETTE.ceruleanAir, useDisplayP3);
    case 'camellia':
      return oklchToLinearRgb(PALETTE.camelliaBlush, useDisplayP3);
  }
}

function evalCubicPos(stroke: CubicStroke, t: number): readonly [number, number] {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * stroke.p0[0] +
      3 * mt2 * t * stroke.c1[0] +
      3 * mt * t2 * stroke.c2[0] +
      t2 * t * stroke.p3[0],
    mt2 * mt * stroke.p0[1] +
      3 * mt2 * t * stroke.c1[1] +
      3 * mt * t2 * stroke.c2[1] +
      t2 * t * stroke.p3[1],
  ];
}

function evalCubicDeriv1(stroke: CubicStroke, t: number): readonly [number, number] {
  const mt = 1 - t;
  return [
    3 * mt * mt * (stroke.c1[0] - stroke.p0[0]) +
      6 * mt * t * (stroke.c2[0] - stroke.c1[0]) +
      3 * t * t * (stroke.p3[0] - stroke.c2[0]),
    3 * mt * mt * (stroke.c1[1] - stroke.p0[1]) +
      6 * mt * t * (stroke.c2[1] - stroke.c1[1]) +
      3 * t * t * (stroke.p3[1] - stroke.c2[1]),
  ];
}

function evalCubicDeriv2(stroke: CubicStroke, t: number): readonly [number, number] {
  const mt = 1 - t;
  return [
    6 * mt * (stroke.c2[0] - 2 * stroke.c1[0] + stroke.p0[0]) +
      6 * t * (stroke.p3[0] - 2 * stroke.c2[0] + stroke.c1[0]),
    6 * mt * (stroke.c2[1] - 2 * stroke.c1[1] + stroke.p0[1]) +
      6 * t * (stroke.p3[1] - 2 * stroke.c2[1] + stroke.c1[1]),
  ];
}

function evaluateCubicSample(stroke: CubicStroke, t: number, s: number): SpineSample {
  const [x, y] = evalCubicPos(stroke, t);
  const [d1x, d1y] = evalCubicDeriv1(stroke, t);
  const [d2x, d2y] = evalCubicDeriv2(stroke, t);
  let speed = Math.hypot(d1x, d1y);
  let tx: number;
  let ty: number;

  if (speed < 1e-4) {
    const epsT = clamp01(t + (t < 0.5 ? 0.01 : -0.01));
    const [ax, ay] = evalCubicPos(stroke, epsT);
    const dx = t < 0.5 ? ax - x : x - ax;
    const dy = t < 0.5 ? ay - y : y - ay;
    const len = Math.hypot(dx, dy) || 1;
    tx = dx / len;
    ty = dy / len;
    speed = len;
  } else {
    tx = d1x / speed;
    ty = d1y / speed;
  }

  const kappa =
    speed > 1e-3
      ? clamp((d1x * d2y - d1y * d2x) / (speed * speed * speed), -0.42, 0.42)
      : 0;

  return { x, y, tx, ty, kappa, s, t };
}

/**
 * Adaptive arc-length & curvature-weighted sampling strictly within N = 28..44 points.
 * Builds a monotonic normalized arc-length table s[i] in [0, 1] per CubicStroke.
 */
function buildCachedStrokeSpine(stroke: CubicStroke): CachedStrokeSpine {
  const coarseSteps = 64;
  const coarseT: number[] = [0];
  const coarseArc: number[] = [0];
  const coarseWeight: number[] = [0];

  let prev = evalCubicPos(stroke, 0);
  let totalCurvature = 0;

  for (let i = 1; i <= coarseSteps; i++) {
    const t = i / coarseSteps;
    const curr = evalCubicPos(stroke, t);
    const [d1x, d1y] = evalCubicDeriv1(stroke, t);
    const [d2x, d2y] = evalCubicDeriv2(stroke, t);
    const ds = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const speed = Math.hypot(d1x, d1y);
    const absK =
      speed > 1e-4 ? Math.min(Math.abs((d1x * d2y - d1y * d2x) / (speed * speed * speed)), 0.42) : 0;

    totalCurvature += absK * ds;
    coarseT.push(t);
    coarseArc.push((coarseArc[i - 1] ?? 0) + ds);
    // Primarily arc-length uniform with curvature boost where the curve tightens
    coarseWeight.push((coarseWeight[i - 1] ?? 0) + Math.max(1e-5, ds * (1 + 1.85 * absK)));
    prev = curr;
  }

  const totalArcLen = coarseArc[coarseSteps] ?? 0;
  const totalWeight = coarseWeight[coarseSteps] ?? 1;
  // Strictly N = 28..44 sampled points per CubicStroke
  const sampleCount = Math.round(clamp(28 + totalCurvature * 5.2, 28, 44));

  const rawSamples: SpineSample[] = [];
  let cursor = 0;

  for (let i = 0; i < sampleCount; i++) {
    const frac = sampleCount > 1 ? i / (sampleCount - 1) : 0;
    const targetW = frac * totalWeight;

    while (cursor < coarseSteps - 1 && (coarseWeight[cursor + 1] ?? totalWeight) < targetW) {
      cursor++;
    }

    const w0 = coarseWeight[cursor] ?? 0;
    const w1 = coarseWeight[cursor + 1] ?? totalWeight;
    const segFrac = w1 > w0 ? clamp01((targetW - w0) / (w1 - w0)) : 0;
    const t = lerp(coarseT[cursor] ?? 0, coarseT[cursor + 1] ?? 1, segFrac);
    const arcAtT = lerp(coarseArc[cursor] ?? 0, coarseArc[cursor + 1] ?? totalArcLen, segFrac);
    const s = totalArcLen > 1e-4 ? clamp01(arcAtT / totalArcLen) : frac;

    rawSamples.push(evaluateCubicSample(stroke, t, s));
  }

  return {
    stroke,
    samples: rawSamples,
    totalArcLen,
  };
}

/**
 * Warm anti-sharpness taper envelope: guarantees terminals NEVER narrow below 0.35.
 * Internal C1 joins use taperStart=1.0 / taperEnd=1.0 so width carries through seamlessly.
 */
export function smoothTaper(
  u: number,
  taperStart = 0.68,
  taperEnd = 0.68,
  liveEndProgress = 1.0,
): number {
  const ts = clamp(taperStart, 0.35, 1.0);
  const te = clamp(taperEnd, 0.35, 1.0);
  const startRamp = lerp(ts, 1.0, smoothstep(0.0, 0.22, u));
  const effectiveEndTaper = liveEndProgress < 0.999 ? Math.max(0.52, te) : te;
  const distFromTip = liveEndProgress > 1e-4 ? clamp01((liveEndProgress - u) / liveEndProgress) : 0;
  const endRamp = lerp(effectiveEndTaper, 1.0, smoothstep(0.0, 0.22, distFromTip));
  return startRamp * endRamp;
}

/**
 * Exact LUMAIA 3.0 1:3.2 sunlit optical ribbon width equation:
 *   w(u) = w_base * w_scale * (0.34 + 0.66 * |sin(theta(u) - theta_nib)|^0.90) * smoothTaper(...)
 * where theta_nib = -24 deg.
 */
export function evaluateSunlitRibbonWidth(
  baseWidth: number,
  weightScale: number,
  tangentAngle: number,
  u: number,
  taperStart = 0.68,
  taperEnd = 0.68,
  liveEndProgress = 1.0,
): number {
  const directional =
    0.34 + 0.66 * Math.pow(Math.abs(Math.sin(tangentAngle - LUMAIA_METRICS.nibAngleRad)), 0.9);
  const taper = smoothTaper(u, taperStart, taperEnd, liveEndProgress);
  const raw = baseWidth * weightScale * directional * taper;
  // Soft warm droplet floor: never drops to a razor spike
  const warmFloor = baseWidth * weightScale * 0.22;
  return Math.max(raw, warmFloor);
}

/**
 * Extracts the continuous Bézier sub-segment [0 .. localProgress] by arc length s,
 * with exact analytical evaluation at the live advancing tip so unfurling glides seamlessly.
 */
function sliceSpineByArcLength(
  cached: CachedStrokeSpine,
  localProgress: number,
): SpineSample[] {
  const clampedProg = clamp01(localProgress);
  const samples = cached.samples;
  if (clampedProg >= 0.999) {
    return [...samples];
  }

  const out: SpineSample[] = [];
  let prevSample = samples[0]!;
  out.push(prevSample);

  for (let i = 1; i < samples.length; i++) {
    const curr = samples[i]!;
    if (curr.s < clampedProg - 1e-4) {
      out.push(curr);
      prevSample = curr;
    } else {
      const span = curr.s - prevSample.s;
      const frac = span > 1e-5 ? clamp01((clampedProg - prevSample.s) / span) : 0;
      const tEnd = lerp(prevSample.t, curr.t, frac);
      out.push(evaluateCubicSample(cached.stroke, tEnd, clampedProg));
      break;
    }
  }

  return out;
}

export interface EmitRunOptions {
  readonly breathValue: number;
  readonly useDisplayP3: boolean;
  /** CSS pixel margin matching ~1.5 atlas texels so fwidth(r) AA never clips on triangle edges. */
  readonly aaPadPx: number;
  readonly sampleFluidDisplacement?: FluidDisplacementSampler;
}

export class LumaiaEngine {
  private readonly spineCache = new Map<string, readonly CachedStrokeSpine[]>();

  public getDefinition(char: string): GlyphDefinition | null {
    return GLYPH_REGISTRY[char] ?? GLYPH_REGISTRY[char.toUpperCase()] ?? null;
  }

  public getKerning(leftChar: string, rightChar: string): number {
    const pair = `${leftChar.toUpperCase()}${rightChar.toUpperCase()}`;
    return KERNING_TABLE[pair] ?? 0;
  }

  private getCachedSpines(def: GlyphDefinition): readonly CachedStrokeSpine[] {
    const existing = this.spineCache.get(def.char);
    if (existing) return existing;
    const compiled = def.strokes.map((stroke) => buildCachedStrokeSpine(stroke));
    this.spineCache.set(def.char, compiled);
    return compiled;
  }

  /** Measures a text run width in CSS pixels using exact kerning and breath tracking. */
  public measureTextWidth(
    text: string,
    fontSizePx: number,
    letterSpacingEm = 0.04,
    breathValue = 0.5,
  ): number {
    const scale = fontSizePx / LUMAIA_METRICS.emSize;
    const breathTrackingEm = (clamp01(breathValue) - 0.5) * 0.024;
    const trackingUnits = (letterSpacingEm + breathTrackingEm) * LUMAIA_METRICS.emSize;

    const chars = Array.from(text);
    let cursor = 0;
    let prevChar = '';
    let visibleCount = 0;

    for (const ch of chars) {
      if (ch === ' ') {
        cursor += 38 + trackingUnits * 0.5;
        prevChar = ' ';
        continue;
      }
      const def = this.getDefinition(ch);
      if (!def) {
        cursor += 42;
        prevChar = ch;
        continue;
      }
      if (prevChar && prevChar !== ' ') {
        cursor += this.getKerning(prevChar, ch);
      }
      cursor += def.advanceWidth + trackingUnits;
      prevChar = ch;
      visibleCount++;
    }

    const netUnits = Math.max(0, cursor - (visibleCount > 0 ? trackingUnits : 0));
    return netUnits * scale;
  }

  /**
   * Generates batched 3D optical-relief geometry (ribbon strips + 8-segment spherical
   * Warm Droplet End-Caps + 16-segment LightBeadAccents) for one TextRunSpec into `mesh`.
   */
  public emitTextRunMesh(
    run: TextRunSpec,
    mesh: OpticalMeshBuilder,
    options: EmitRunOptions,
  ): void {
    const opacity = clamp01(run.opacity ?? 1.0);
    const unfurl = clamp01(run.unfurl ?? 1.0);
    if (opacity <= 0.002 || unfurl <= 0.002 || run.fontSizePx <= 1) return;

    const breathValue = clamp01(options.breathValue);
    const scale = run.fontSizePx / LUMAIA_METRICS.emSize;
    const baseTrackingEm = run.letterSpacingEm ?? 0.04;
    const breathTrackingEm = (breathValue - 0.5) * 0.024;
    const trackingUnits = (baseTrackingEm + breathTrackingEm) * LUMAIA_METRICS.emSize;

    const chars = Array.from(run.text);
    const layoutItems: Array<{ def: GlyphDefinition; localX: number }> = [];

    let cursorUnits = 0;
    let prevChar = '';
    for (const ch of chars) {
      if (ch === ' ') {
        cursorUnits += 38 + trackingUnits * 0.5;
        prevChar = ' ';
        continue;
      }
      const def = this.getDefinition(ch);
      if (!def) {
        cursorUnits += 42;
        prevChar = ch;
        continue;
      }
      if (prevChar && prevChar !== ' ') {
        cursorUnits += this.getKerning(prevChar, ch);
      }
      layoutItems.push({ def, localX: cursorUnits });
      cursorUnits += def.advanceWidth + trackingUnits;
      prevChar = ch;
    }

    if (layoutItems.length === 0) return;

    const netUnits = Math.max(0, cursorUnits - trackingUnits);
    const totalWidthPx = netUnits * scale;

    const align = run.align ?? 'left';
    let startX = run.x;
    if (align === 'center') startX = run.x - totalWidthPx * 0.5;
    else if (align === 'right') startX = run.x - totalWidthPx;

    const breathFloatPx = run.breathFloatPx ?? 2.2;
    const breathOffsetY = -(breathValue - 0.5) * 2.0 * breathFloatPx;
    const originTopY = run.y - LUMAIA_METRICS.baselineY * scale + breathOffsetY;

    const materialClass: OpticalMaterialClass = run.materialClass ?? 0.25;
    const defaultInk = oklchToLinearRgb(PALETTE.inkLapis, options.useDisplayP3);
    const colorStart = run.colorStartRgb ?? defaultInk;
    const colorEnd = run.colorEndRgb ?? colorStart;

    const fluidYieldScale = run.fluidYieldScale ?? 1.0;
    const maxFluidDispPx = run.fontSizePx * 0.14;
    const sampler = options.sampleFluidDisplacement;
    const aaPadPx = Math.max(0.8, options.aaPadPx);

    const clampFluidOffset = (wx: number, wy: number): readonly [number, number] => {
      if (!sampler || fluidYieldScale <= 0 || maxFluidDispPx <= 0) return [0, 0];
      const [rawX, rawY] = sampler(wx, wy);
      const sx = rawX * fluidYieldScale;
      const sy = rawY * fluidYieldScale;
      const mag = Math.hypot(sx, sy);
      if (mag <= 1e-5) return [0, 0];
      // Smooth asymptotic cap strictly <= 0.14 * fontSizePx so legibility is never broken
      const capped = maxFluidDispPx * Math.tanh(mag / maxFluidDispPx);
      if (capped > mesh.maxFluidDispPx) {
        mesh.maxFluidDispPx = capped;
      }
      const f = capped / mag;
      return [sx * f, sy * f];
    };

    for (let itemIdx = 0; itemIdx < layoutItems.length; itemIdx++) {
      const item = layoutItems[itemIdx]!;
      const glyphX = startX + item.localX * scale;
      const baseWidthUnits = item.def.isCJK
        ? LUMAIA_METRICS.cjkBaseWidth
        : LUMAIA_METRICS.latinBaseWidth;
      // Classical optical-size compensation: gently strengthens delicate small captions (< 46px)
      // so sub-texel strokes stay continuous and velvety in the 1024px RGBA16F atlas.
      const opticalSizeBoost = 1.0 + 0.42 * (1.0 - smoothstep(12, 46, run.fontSizePx));
      const baseWidthPx = baseWidthUnits * scale * opticalSizeBoost;
      const minOpticalHalfW = Math.max(0.85, aaPadPx * 0.72);
      const cachedSpines = this.getCachedSpines(item.def);

      // Slight horizontal color flow across the text run
      const runGradT = layoutItems.length > 1 ? itemIdx / (layoutItems.length - 1) : 0.5;
      const gR = lerp(colorStart[0], colorEnd[0], runGradT);
      const gG = lerp(colorStart[1], colorEnd[1], runGradT);
      const gB = lerp(colorStart[2], colorEnd[2], runGradT);

      for (const cached of cachedSpines) {
        const stroke = cached.stroke;
        const phaseStart = clamp01(stroke.phaseOrder) * 0.45;
        const localProgress = smoothstep(phaseStart, phaseStart + 0.55, unfurl);
        if (localProgress <= 0.002) continue;

        const sliced = sliceSpineByArcLength(cached, localProgress);
        if (sliced.length < 2) continue;

        // Smooth tip blossom when a stroke first emerges
        const birthScale = smoothstep(0.0, 0.09, localProgress);
        const weightScale = stroke.weightScale ?? 1.0;
        const taperStart = stroke.taperStart ?? 0.68;
        const taperEnd = stroke.taperEnd ?? 0.68;

        // Convert spine to world CSS pixels and apply smooth fluid-yielding displacement
        const worldPts: WorldSpinePoint[] = [];
        const isTinyDot = cached.totalArcLen < 3.2;

        const srcList = isTinyDot ? [sliced[0]!, sliced[sliced.length - 1]!] : sliced;
        for (const sp of srcList) {
          const baseX = glyphX + sp.x * scale;
          const baseY = originTopY + sp.y * scale;
          const [dx, dy] = clampFluidOffset(baseX, baseY);
          worldPts.push({
            x: baseX + dx,
            y: baseY + dy,
            tx: sp.tx,
            ty: sp.ty,
            nx: -sp.ty,
            ny: sp.tx,
            kappaPx: sp.kappa / Math.max(scale, 1e-4),
            s: sp.s,
          });
        }

        // Recompute smooth world-space tangents, normals & curvature after fluid yielding
        if (!isTinyDot && worldPts.length >= 2) {
          const count = worldPts.length;
          for (let i = 0; i < count; i++) {
            const pPrev = worldPts[Math.max(0, i - 1)]!;
            const pNext = worldPts[Math.min(count - 1, i + 1)]!;
            const dx = pNext.x - pPrev.x;
            const dy = pNext.y - pPrev.y;
            const len = Math.hypot(dx, dy);
            if (len > 1e-3) {
              const pt = worldPts[i]!;
              pt.tx = dx / len;
              pt.ty = dy / len;
              pt.nx = -pt.ty;
              pt.ny = pt.tx;
            }
          }

          // Recompute local curvature kappaPx from yielded world polyline for accurate concave clamping
          for (let i = 1; i < count - 1; i++) {
            const p0 = worldPts[i - 1]!;
            const p1 = worldPts[i]!;
            const p2 = worldPts[i + 1]!;
            const ax = p1.x - p0.x;
            const ay = p1.y - p0.y;
            const bx = p2.x - p1.x;
            const by = p2.y - p1.y;
            const la = Math.hypot(ax, ay);
            const lb = Math.hypot(bx, by);
            const lc = Math.hypot(p2.x - p0.x, p2.y - p0.y);
            const denom = la * lb * lc;
            if (denom > 1e-4) {
              const cross = ax * by - ay * bx;
              p1.kappaPx = clamp((2 * cross) / denom, -0.5, 0.5);
            }
          }
          if (count >= 3) {
            worldPts[0]!.kappaPx = worldPts[1]!.kappaPx;
            worldPts[count - 1]!.kappaPx = worldPts[count - 2]!.kappaPx;
          }
        }

        // Emit ribbon triangle strip with sub-pixel AA guard skirt + concave curvature clamping
        const leftIndices: number[] = [];
        const rightIndices: number[] = [];
        const halfWidths: number[] = [];

        for (const pt of worldPts) {
          const theta = Math.atan2(pt.ty, pt.tx);
          const widthPx =
            evaluateSunlitRibbonWidth(
              baseWidthPx,
              weightScale,
              theta,
              pt.s,
              taperStart,
              taperEnd,
              localProgress,
            ) * birthScale;
          const halfW = Math.max(minOpticalHalfW * birthScale, widthPx * 0.5);
          halfWidths.push(halfW);

          // Concave curvature radius anti-self-intersection clamp
          let rLeft = halfW;
          let rRight = halfW;
          const absK = Math.abs(pt.kappaPx);
          if (absK > 1e-3) {
            const safeInner = 0.76 / absK;
            if (pt.kappaPx > 0 && rRight > safeInner) {
              const excess = rRight - safeInner;
              rRight = Math.max(halfW * 0.35, safeInner);
              rLeft = halfW + excess * 0.22;
            } else if (pt.kappaPx < 0 && rLeft > safeInner) {
              const excess = rLeft - safeInner;
              rLeft = Math.max(halfW * 0.35, safeInner);
              rRight = halfW + excess * 0.22;
            }
          }

          // Subtle vertical sunlight luminance nuance along stroke
          const strokeShade = lerp(0.96, 1.04, clamp01((pt.y - originTopY) / Math.max(run.fontSizePx, 1)));
          const cr = clamp01(gR * strokeShade);
          const cg = clamp01(gG * strokeShade);
          const cb = clamp01(gB * strokeShade);

          const leftAcross = -(1.0 + aaPadPx / Math.max(rLeft, 0.5));
          const rightAcross = 1.0 + aaPadPx / Math.max(rRight, 0.5);

          const li = mesh.pushVertex(
            pt.x - pt.nx * (rLeft + aaPadPx),
            pt.y - pt.ny * (rLeft + aaPadPx),
            leftAcross,
            pt.nx,
            pt.ny,
            cr,
            cg,
            cb,
            materialClass,
            opacity,
            0.0,
          );
          const ri = mesh.pushVertex(
            pt.x + pt.nx * (rRight + aaPadPx),
            pt.y + pt.ny * (rRight + aaPadPx),
            rightAcross,
            pt.nx,
            pt.ny,
            cr,
            cg,
            cb,
            materialClass,
            opacity,
            0.0,
          );
          leftIndices.push(li);
          rightIndices.push(ri);
        }

        for (let i = 0; i < leftIndices.length - 1; i++) {
          const l0 = leftIndices[i]!;
          const r0 = rightIndices[i]!;
          const l1 = leftIndices[i + 1]!;
          const r1 = rightIndices[i + 1]!;
          mesh.pushTriangle(l0, r0, r1);
          mesh.pushTriangle(l0, r1, l1);
        }

        // Emit 8-segment semicircular Warm Droplet End-Caps at start (s=0) & live end (s=localProgress)
        const firstPt = worldPts[0]!;
        const lastPt = worldPts[worldPts.length - 1]!;
        const startHalfW = halfWidths[0] ?? 1.0;
        const endHalfW = halfWidths[halfWidths.length - 1] ?? 1.0;

        this.emitSemisphericalDropletCap(
          mesh,
          firstPt.x,
          firstPt.y,
          -firstPt.tx,
          -firstPt.ty,
          -firstPt.nx,
          -firstPt.ny,
          startHalfW,
          aaPadPx,
          [gR, gG, gB],
          materialClass,
          opacity,
        );
        this.emitSemisphericalDropletCap(
          mesh,
          lastPt.x,
          lastPt.y,
          lastPt.tx,
          lastPt.ty,
          lastPt.nx,
          lastPt.ny,
          endHalfW,
          aaPadPx,
          [gR, gG, gB],
          materialClass,
          opacity,
        );

        mesh.strokeCount++;
      }

      // Emit restrained luminous LightBeadAccents (materialClass = 1.0)
      if (run.showBeads !== false && item.def.beads && item.def.beads.length > 0) {
        const beadReveal = smoothstep(0.68, 0.98, unfurl);
        if (beadReveal > 0.01) {
          for (const bead of item.def.beads) {
            const bxBase = glyphX + bead.x * scale;
            const byBase = originTopY + bead.y * scale;
            const [dx, dy] = clampFluidOffset(bxBase, byBase);
            const radiusPx = Math.max(1.2, bead.radius * scale * beadReveal);
            const beadRgb = beadRoleToLinearRgb(bead.colorRole, options.useDisplayP3);
            this.emitSphericalDisc(
              mesh,
              bxBase + dx,
              byBase + dy,
              radiusPx,
              aaPadPx,
              beadRgb,
              1.0,
              opacity * beadReveal,
              LUMAIA_METRICS.beadSegments,
            );
            mesh.beadCount++;
          }
        }
      }
    }
  }

  /**
   * Emits an exact 8-segment semicircular Warm Droplet End-Cap whose interpolated
   * `aNormal2D` encodes the true Euclidean offset vector divided by radius — yielding a
   * mathematically perfect circular hemispherical dome with exact radial normals.
   */
  private emitSemisphericalDropletCap(
    mesh: OpticalMeshBuilder,
    cx: number,
    cy: number,
    outX: number,
    outY: number,
    latX: number,
    latY: number,
    radiusPx: number,
    aaPadPx: number,
    rgb: LinearRgb,
    materialClass: OpticalMaterialClass,
    opacity: number,
  ): void {
    const segs = LUMAIA_METRICS.capSegments;
    const halfStep = Math.PI / (2 * segs);
    const outerScale = (1.0 + aaPadPx / Math.max(radiusPx, 0.5)) / Math.cos(halfStep);

    const centerIdx = mesh.pushVertex(
      cx,
      cy,
      0.0,
      0.0,
      0.0,
      rgb[0],
      rgb[1],
      rgb[2],
      materialClass,
      opacity,
      1.0,
    );

    const rimIndices: number[] = [];
    for (let k = 0; k <= segs; k++) {
      const phi = (k / segs) * Math.PI;
      const cPhi = Math.cos(phi);
      const sPhi = Math.sin(phi);
      const ux = cPhi * latX + sPhi * outX;
      const uy = cPhi * latY + sPhi * outY;
      const radialX = ux * outerScale;
      const radialY = uy * outerScale;
      const idx = mesh.pushVertex(
        cx + radialX * radiusPx,
        cy + radialY * radiusPx,
        outerScale,
        radialX,
        radialY,
        rgb[0],
        rgb[1],
        rgb[2],
        materialClass,
        opacity,
        1.0,
      );
      rimIndices.push(idx);
    }

    for (let k = 0; k < segs; k++) {
      mesh.pushTriangle(centerIdx, rimIndices[k]!, rimIndices[k + 1]!);
    }
  }

  /** Emits a full spherical optical disc (used for LightBeadAccents). */
  private emitSphericalDisc(
    mesh: OpticalMeshBuilder,
    cx: number,
    cy: number,
    radiusPx: number,
    aaPadPx: number,
    rgb: LinearRgb,
    materialClass: OpticalMaterialClass,
    opacity: number,
    segments: number,
  ): void {
    const halfStep = Math.PI / segments;
    const outerScale = (1.0 + aaPadPx / Math.max(radiusPx, 0.5)) / Math.cos(halfStep);

    const centerIdx = mesh.pushVertex(
      cx,
      cy,
      0.0,
      0.0,
      0.0,
      rgb[0],
      rgb[1],
      rgb[2],
      materialClass,
      opacity,
      1.0,
    );

    const rimIndices: number[] = [];
    for (let k = 0; k < segments; k++) {
      const phi = (k / segments) * Math.PI * 2;
      const ux = Math.cos(phi);
      const uy = Math.sin(phi);
      const radialX = ux * outerScale;
      const radialY = uy * outerScale;
      const idx = mesh.pushVertex(
        cx + radialX * radiusPx,
        cy + radialY * radiusPx,
        outerScale,
        radialX,
        radialY,
        rgb[0],
        rgb[1],
        rgb[2],
        materialClass,
        opacity,
        1.0,
      );
      rimIndices.push(idx);
    }

    for (let k = 0; k < segments; k++) {
      mesh.pushTriangle(centerIdx, rimIndices[k]!, rimIndices[(k + 1) % segments]!);
    }
  }

  /**
   * Pure geometric 2D vector path stroke emitter for high-resolution archival print colophons.
   * Walks GLYPH_REGISTRY cubic Bezier curves directly via moveTo/bezierCurveTo (100% Zero-Font Law).
   */
  public drawVectorCalligraphy2D(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    yBaseline: number,
    fontSizePx: number,
    options: {
      readonly align?: 'left' | 'center' | 'right';
      readonly letterSpacingEm?: number;
      readonly strokeStyle: string;
      readonly beadStyle?: string;
      readonly strokeWidthScale?: number;
    },
  ): void {
    const scale = fontSizePx / LUMAIA_METRICS.emSize;
    const trackingUnits = (options.letterSpacingEm ?? 0.14) * LUMAIA_METRICS.emSize;
    const chars = Array.from(text);
    const items: Array<{ def: GlyphDefinition; localX: number }> = [];

    let cursorUnits = 0;
    let prevChar = '';
    for (const ch of chars) {
      if (ch === ' ') {
        cursorUnits += 38 + trackingUnits * 0.5;
        prevChar = ' ';
        continue;
      }
      const def = this.getDefinition(ch);
      if (!def) {
        cursorUnits += 42;
        prevChar = ch;
        continue;
      }
      if (prevChar && prevChar !== ' ') {
        cursorUnits += this.getKerning(prevChar, ch);
      }
      items.push({ def, localX: cursorUnits });
      cursorUnits += def.advanceWidth + trackingUnits;
      prevChar = ch;
    }

    if (items.length === 0) return;
    const netUnits = Math.max(0, cursorUnits - trackingUnits);
    const totalWidthPx = netUnits * scale;

    const align = options.align ?? 'left';
    let startX = x;
    if (align === 'center') startX = x - totalWidthPx * 0.5;
    else if (align === 'right') startX = x - totalWidthPx;

    const originTopY = yBaseline - LUMAIA_METRICS.baselineY * scale;
    const widthMul = options.strokeWidthScale ?? 0.62;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = options.strokeStyle;

    for (const item of items) {
      const gx = startX + item.localX * scale;
      const baseW = (item.def.isCJK ? LUMAIA_METRICS.cjkBaseWidth : LUMAIA_METRICS.latinBaseWidth) * scale * widthMul;

      for (const stroke of item.def.strokes) {
        ctx.lineWidth = Math.max(1.1, baseW * (stroke.weightScale ?? 1.0));
        ctx.beginPath();
        ctx.moveTo(gx + stroke.p0[0] * scale, originTopY + stroke.p0[1] * scale);
        ctx.bezierCurveTo(
          gx + stroke.c1[0] * scale,
          originTopY + stroke.c1[1] * scale,
          gx + stroke.c2[0] * scale,
          originTopY + stroke.c2[1] * scale,
          gx + stroke.p3[0] * scale,
          originTopY + stroke.p3[1] * scale,
        );
        ctx.stroke();
      }

      if (options.beadStyle && item.def.beads) {
        ctx.fillStyle = options.beadStyle;
        for (const bead of item.def.beads) {
          ctx.beginPath();
          ctx.arc(
            gx + bead.x * scale,
            originTopY + bead.y * scale,
            Math.max(1.0, bead.radius * scale * 0.68),
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }
}

export const lumaiaEngine = new LumaiaEngine();
