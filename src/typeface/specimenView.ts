/**
 * Museum-Grade Glyph & 3D Optical-Relief Specimen Inspection View (`/?specimen=1`).
 *
 * Modes:
 *   - `/?specimen=1`            : Full gallery specimen
 *       Upper half  : Complete A-Z, 0-9, and all 10 punctuation marks (. , — · ! ? / & : ')
 *                     with live continuous topological unfurl & 0.14 Hz breathing
 *       Lower-left  : Monumental showcase of the 6 Chinese hero glyphs (炽 明 游 / 野 浮 穹)
 *       Lower-right : Live GPU Optical Relief Inspector reading directly from uSceneOpticalB
 *                     (Top pane: 3D Surface Normal Map N; Bottom pane: Parabolic Thickness H)
 *   - `/?specimen=1&zoom=hanzi` : High-magnification 1440x900 closeup of 炽 明 游 野 浮 穹
 *                                 + live 3D Normal & Thickness panes on 穹 for forensic inspection.
 *
 * Strictly enforces the Absolute Zero-Font Law: every visible character, including inspector
 * headings, is rendered mathematically by LUMAIA 3.0 into GPU MRT buffers.
 */

import { PALETTE } from '../core/colorScore';
import { clamp, clamp01, smoothstep } from '../core/motionPhysics';
import type { FBO, GLCore, ShaderProgram } from '../gpu/glCore';
import { GLSL_COLOR_COMMON } from '../gpu/glslCommon';
import { oklchToLinearRgb } from './lumaiaEngine';
import type { TextRunSpec } from './types';

export type SpecimenVariant = 'full' | 'hanzi-zoom';

const SPECIMEN_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;
uniform sampler2D uDyeTex;
uniform sampler2D uWaveTex;

uniform vec2 uAtlasTexelSize;
uniform float uUseP3;
uniform float uBreath;
uniform float uAspect;

// Inspector panel screen-UV boxes (xMin, yMin, xMax, yMax in WebGL bottom-up UV)
uniform vec4 uNormalBox;
uniform vec4 uThickBox;
// Source glyph UV crop inside uSceneOpticalB (uMin, vMin, uMax, vMax)
uniform vec4 uInspectCrop;

${GLSL_COLOR_COMMON}

float boxBorderMask(vec2 uv, vec4 box, float thickness) {
  vec2 dMin = uv - box.xy;
  vec2 dMax = box.zw - uv;
  float inside = step(0.0, dMin.x) * step(0.0, dMin.y) * step(0.0, dMax.x) * step(0.0, dMax.y);
  float edgeDist = min(min(dMin.x, dMax.x) * uAspect, min(dMin.y, dMax.y));
  return inside * (1.0 - smoothstep(0.0, thickness, edgeDist));
}

bool insideBox(vec2 uv, vec4 box) {
  return uv.x >= box.x && uv.x <= box.z && uv.y >= box.y && uv.y <= box.w;
}

void main() {
  // 1. Warm incandescent alabaster milk-sun gallery ground: oklch(0.990 0.011 88)
  vec3 groundLab = vec3(0.991, 0.0005, 0.0115);
  vec2 warmShift = (vUv - vec2(0.32, 0.72)) * vec2(uAspect * 0.65, 1.0);
  float sunGlow = exp(-dot(warmShift, warmShift) * 1.45);
  groundLab += vec3(0.004 * sunGlow, 0.004 * sunGlow, 0.012 * sunGlow);

  // Softly couple ambient fluid dye & subtle optical wave refraction in the open air
  vec4 wave = texture(uWaveTex, vUv);
  vec2 refractedUv = clamp(vUv - wave.ba * 0.009, 0.001, 0.999);
  vec4 dye = texture(uDyeTex, refractedUv);
  vec3 lab = groundLab + dye.rgb * 0.24;

  vec3 bgLinear = oklabToLinearOutput(lab, uUseP3);

  // 2. Render full gallery LUMAIA 3.0 3D liquid-crystal relief + transmitted caustics
  vec3 linOut = shadeOpticalReliefWithCaustics(
    bgLinear,
    refractedUv,
    uSceneOpticalA,
    uSceneOpticalB,
    uAtlasTexelSize,
    uBreath,
    uUseP3
  );

  // Subtle sunlit gallery divider separating upper Latin/Numeral half from lower Hanzi half
  float dividerY = step(0.01, uNormalBox.w) * 0.518;
  if (dividerY > 0.1 && uNormalBox.x < 0.72) {
    float lineMask = (1.0 - smoothstep(0.0, 0.0016, abs(vUv.y - dividerY)))
      * smoothstep(0.04, 0.08, vUv.x) * smoothstep(0.96, 0.92, vUv.x);
    vec3 dividerCol = oklabToLinearOutput(vec3(0.885, 0.022, 0.055), uUseP3);
    linOut = mix(linOut, dividerCol, lineMask * 0.45);
  }

  // 3. Live Optical Relief Inspector — Top Pane: 3D Surface Normal Map (n_x, n_y, n_z)
  if (insideBox(vUv, uNormalBox)) {
    vec2 localUv = (vUv - uNormalBox.xy) / max(uNormalBox.zw - uNormalBox.xy, vec2(1e-4));
    vec2 cropUv = mix(uInspectCrop.xy, uInspectCrop.zw, localUv);
    vec4 b = texture(uSceneOpticalB, cropUv);
    float cov = clamp(b.a, 0.0, 1.0);

    vec3 paneBg = oklabToLinearOutput(vec3(0.978, -0.003, 0.008), uUseP3);
    // Delicate coordinate reticle lines (warm sunlit saffron-cerulean, zero gray)
    float gridX = 1.0 - smoothstep(0.0, 0.008, abs(localUv.x - 0.5));
    float gridY = 1.0 - smoothstep(0.0, 0.008, abs(localUv.y - 0.5));
    paneBg = mix(paneBg, oklabToLinearOutput(vec3(0.92, 0.01, 0.02), uUseP3), max(gridX, gridY) * 0.25);

    if (cov > 0.004) {
      vec2 nxy = clamp(b.gb / max(cov, 1e-4), vec2(-1.0), vec2(1.0));
      float nz = sqrt(max(0.04, 1.0 - dot(nxy, nxy)));
      // Luminous sunlit tangent-space normal map encoding: N in [-1..1] -> [0.18..0.98]
      vec3 normalVisSrgb = vec3(
        0.54 + 0.44 * nxy.x,
        0.54 + 0.44 * nxy.y,
        0.58 + 0.40 * nz
      );
      vec3 normalVisLin = pow(clamp(normalVisSrgb, 0.0, 1.0), vec3(2.2));
      paneBg = mix(paneBg, normalVisLin, cov);
    }

    float border = boxBorderMask(vUv, uNormalBox, 0.0024);
    vec3 frameCol = oklabToLinearOutput(vec3(0.76, -0.03, -0.08), uUseP3);
    linOut = mix(paneBg, frameCol, border * 0.55);
  }

  // 4. Live Optical Relief Inspector — Bottom Pane: Parabolic Thickness H & Elevation Contours
  if (insideBox(vUv, uThickBox)) {
    vec2 localUv = (vUv - uThickBox.xy) / max(uThickBox.zw - uThickBox.xy, vec2(1e-4));
    vec2 cropUv = mix(uInspectCrop.xy, uInspectCrop.zw, localUv);
    vec4 b = texture(uSceneOpticalB, cropUv);
    float cov = clamp(b.a, 0.0, 1.0);

    vec3 paneBg = oklabToLinearOutput(vec3(0.982, 0.002, 0.014), uUseP3);
    float gridX = 1.0 - smoothstep(0.0, 0.008, abs(localUv.x - 0.5));
    float gridY = 1.0 - smoothstep(0.0, 0.008, abs(localUv.y - 0.5));
    paneBg = mix(paneBg, oklabToLinearOutput(vec3(0.93, 0.015, 0.03), uUseP3), max(gridX, gridY) * 0.25);

    if (cov > 0.004) {
      float H = clamp(b.r / max(cov, 1e-4), 0.0, 1.0);
      // Warm museum elevation ramp: opal-mist rim -> saffron belly -> glowing persimmon-lapis crest
      vec3 rimLab = vec3(0.88, -0.055, -0.045);
      vec3 midLab = vec3(0.84, 0.055, 0.145);
      vec3 peakLab = vec3(0.64, 0.185, 0.115);
      vec3 hLab = H < 0.5
        ? mix(rimLab, midLab, H * 2.0)
        : mix(midLab, peakLab, (H - 0.5) * 2.0);

      // Subtle smooth elevation iso-contours at H = 0.25, 0.50, 0.75 to reveal dome symmetry
      float contour = smoothstep(0.86, 0.98, 0.5 + 0.5 * cos(H * 25.13274));
      hLab.x = min(0.985, hLab.x + contour * 0.055);
      vec3 hLin = oklabToLinearOutput(hLab, uUseP3);
      paneBg = mix(paneBg, hLin, cov);
    }

    float border = boxBorderMask(vUv, uThickBox, 0.0024);
    vec3 frameCol = oklabToLinearOutput(vec3(0.76, 0.06, 0.08), uUseP3);
    linOut = mix(paneBg, frameCol, border * 0.55);
  }

  vec3 encoded = linearToSrgbEncode(linOut);
  float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(encoded + dither, 0.0, 1.0), 1.0);
}
`;

export class SpecimenView {
  private readonly glCore: GLCore;
  private readonly compositeProg: ShaderProgram;
  private readonly variant: SpecimenVariant;

  private unfurlElapsedSec = 0;
  private unfurlOverride: number | null = null;
  private readonly unfurlDurationSec = 1.65;

  public constructor(glCore: GLCore, variant: SpecimenVariant = 'full') {
    this.glCore = glCore;
    this.variant = variant;
    this.compositeProg = glCore.createProgram(SPECIMEN_COMPOSITE_FRAG, 'specimen-composite');
  }

  public replayUnfurl(): void {
    this.unfurlOverride = null;
    this.unfurlElapsedSec = 0;
  }

  public setUnfurlOverride(value: number | null): void {
    this.unfurlOverride = value === null ? null : clamp01(value);
  }

  public getCurrentUnfurl(): number {
    if (this.unfurlOverride !== null) return this.unfurlOverride;
    return smoothstep(0, this.unfurlDurationSec, this.unfurlElapsedSec);
  }

  public step(dt: number, reducedMotion: boolean): void {
    if (reducedMotion) {
      this.unfurlElapsedSec = this.unfurlDurationSec;
      return;
    }
    if (this.unfurlOverride === null && this.unfurlElapsedSec < this.unfurlDurationSec) {
      this.unfurlElapsedSec = Math.min(this.unfurlDurationSec, this.unfurlElapsedSec + dt);
    }
  }

  /**
   * Builds the curated LUMAIA 3.0 gallery runs for either `full` or `hanzi-zoom` mode.
   * Every visible label is rendered through LUMAIA 3.0 itself (ZERO native DOM text).
   */
  public buildTextRuns(viewportW: number, viewportH: number): readonly TextRunSpec[] {
    const useP3 = this.glCore.useDisplayP3;
    const unfurl = this.getCurrentUnfurl();
    const inkPrimary = oklchToLinearRgb(PALETTE.inkLapis, useP3);
    const inkSecondary = oklchToLinearRgb({ l: 0.44, c: 0.142, h: 250 }, useP3);
    const captionInk = oklchToLinearRgb({ l: 0.52, c: 0.125, h: 248 }, useP3);
    const warmAccent = oklchToLinearRgb(PALETTE.persimmonGlow, useP3);

    if (this.variant === 'hanzi-zoom') {
      const hanziSize = clamp(Math.min(viewportW * 0.165, viewportH * 0.275), 120, 232);
      const colX = [viewportW * 0.155, viewportW * 0.375, viewportW * 0.595] as const;
      const row1Y = viewportH * 0.415;
      const row2Y = viewportH * 0.855;
      const labelSize = clamp(viewportH * 0.017, 12, 16);

      return [
        {
          id: 'spec-hz-header',
          text: 'LUMAIA 3.0 · HANZI OPTICAL RELIEF',
          x: viewportW * 0.048,
          y: viewportH * 0.068,
          fontSizePx: clamp(viewportH * 0.021, 14, 20),
          align: 'left',
          letterSpacingEm: 0.14,
          unfurl,
          colorStartRgb: captionInk,
          colorEndRgb: warmAccent,
          fluidYieldScale: 0.25,
          breathFloatPx: 0.8,
          srHidden: true,
        },
        // Top row: 炽 明 游
        {
          id: 'spec-hz-chi',
          text: '炽',
          x: colX[0],
          y: row1Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        {
          id: 'spec-hz-ming',
          text: '明',
          x: colX[1],
          y: row1Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        {
          id: 'spec-hz-you',
          text: '游',
          x: colX[2],
          y: row1Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        // Bottom row: 野 浮 穹
        {
          id: 'spec-hz-ye',
          text: '野',
          x: colX[0],
          y: row2Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        {
          id: 'spec-hz-fu',
          text: '浮',
          x: colX[1],
          y: row2Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        {
          id: 'spec-hz-qiong',
          text: '穹',
          x: colX[2],
          y: row2Y,
          fontSizePx: hanziSize,
          align: 'center',
          unfurl,
          colorStartRgb: inkPrimary,
          colorEndRgb: inkSecondary,
          fluidYieldScale: 0.9,
          breathFloatPx: 2.2,
        },
        // Inspector sub-captions rendered purely by LUMAIA 3.0
        {
          id: 'spec-hz-lbl-n',
          text: 'NORMAL N',
          x: viewportW * 0.735,
          y: viewportH * 0.118,
          fontSizePx: labelSize,
          align: 'left',
          letterSpacingEm: 0.14,
          unfurl: 1.0,
          colorStartRgb: captionInk,
          fluidYieldScale: 0.0,
          breathFloatPx: 0.0,
          srHidden: true,
        },
        {
          id: 'spec-hz-lbl-h',
          text: 'THICKNESS H',
          x: viewportW * 0.735,
          y: viewportH * 0.558,
          fontSizePx: labelSize,
          align: 'left',
          letterSpacingEm: 0.14,
          unfurl: 1.0,
          colorStartRgb: captionInk,
          fluidYieldScale: 0.0,
          breathFloatPx: 0.0,
          srHidden: true,
        },
      ];
    }

    // FULL SPECIMEN MODE (`/?specimen=1`)
    const latinSize = clamp(Math.min(viewportW * 0.041, viewportH * 0.066), 30, 58);
    const numSize = clamp(Math.min(viewportW * 0.036, viewportH * 0.058), 26, 51);
    const hanziSize = clamp(Math.min(viewportW * 0.114, viewportH * 0.184), 84, 164);
    const labelSize = clamp(viewportH * 0.0155, 11.5, 14.5);

    const hanziColX = [viewportW * 0.145, viewportW * 0.345, viewportW * 0.545] as const;
    const hanziRow1Y = viewportH * 0.695;
    const hanziRow2Y = viewportH * 0.910;

    return [
      // Gallery Title (pure LUMAIA 3.0)
      {
        id: 'spec-title',
        text: 'LUMAIA 3.0 — OPTICAL RELIEF SPECIMEN',
        x: viewportW * 0.055,
        y: viewportH * 0.072,
        fontSizePx: clamp(viewportH * 0.020, 14, 19),
        align: 'left',
        letterSpacingEm: 0.14,
        unfurl,
        colorStartRgb: captionInk,
        colorEndRgb: warmAccent,
        fluidYieldScale: 0.2,
        breathFloatPx: 0.8,
        srHidden: false,
      },
      // Upper half Row 1: A - M
      {
        id: 'spec-latin-1',
        text: 'ABCDEFGHIJKLM',
        x: viewportW * 0.50,
        y: viewportH * 0.192,
        fontSizePx: latinSize,
        align: 'center',
        letterSpacingEm: 0.56,
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 0.85,
        breathFloatPx: 1.8,
      },
      // Upper half Row 2: N - Z
      {
        id: 'spec-latin-2',
        text: 'NOPQRSTUVWXYZ',
        x: viewportW * 0.50,
        y: viewportH * 0.312,
        fontSizePx: latinSize,
        align: 'center',
        letterSpacingEm: 0.56,
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 0.85,
        breathFloatPx: 1.8,
      },
      // Upper half Row 3 Left: 0 - 9
      {
        id: 'spec-numerals',
        text: '0123456789',
        x: viewportW * 0.285,
        y: viewportH * 0.432,
        fontSizePx: numSize,
        align: 'center',
        letterSpacingEm: 0.42,
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 0.85,
        breathFloatPx: 1.6,
      },
      // Upper half Row 3 Right: 10 Punctuation marks (. , — · ! ? / & : ')
      {
        id: 'spec-punct',
        text: ".,—·!?/&:'",
        x: viewportW * 0.725,
        y: viewportH * 0.432,
        fontSizePx: numSize,
        align: 'center',
        letterSpacingEm: 0.44,
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 0.85,
        breathFloatPx: 1.6,
      },
      // Lower-left monumental Hanzi Row 1: 炽 明 游
      {
        id: 'spec-cjk-chi',
        text: '炽',
        x: hanziColX[0],
        y: hanziRow1Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      {
        id: 'spec-cjk-ming',
        text: '明',
        x: hanziColX[1],
        y: hanziRow1Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      {
        id: 'spec-cjk-you',
        text: '游',
        x: hanziColX[2],
        y: hanziRow1Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      // Lower-left monumental Hanzi Row 2: 野 浮 穹
      {
        id: 'spec-cjk-ye',
        text: '野',
        x: hanziColX[0],
        y: hanziRow2Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      {
        id: 'spec-cjk-fu',
        text: '浮',
        x: hanziColX[1],
        y: hanziRow2Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      {
        id: 'spec-cjk-qiong',
        text: '穹',
        x: hanziColX[2],
        y: hanziRow2Y,
        fontSizePx: hanziSize,
        align: 'center',
        unfurl,
        colorStartRgb: inkPrimary,
        colorEndRgb: inkSecondary,
        fluidYieldScale: 1.0,
        breathFloatPx: 2.2,
      },
      // Right Inspector labels (pure LUMAIA 3.0) — aligned with 1:1 aspect-matched panes
      {
        id: 'spec-lbl-normal',
        text: 'NORMAL N',
        x: viewportW * 0.735,
        y: viewportH * 0.532,
        fontSizePx: labelSize,
        align: 'left',
        letterSpacingEm: 0.14,
        unfurl: 1.0,
        colorStartRgb: captionInk,
        fluidYieldScale: 0.0,
        breathFloatPx: 0.0,
        srHidden: true,
      },
      {
        id: 'spec-lbl-thick',
        text: 'THICKNESS H',
        x: viewportW * 0.735,
        y: viewportH * 0.745,
        fontSizePx: labelSize,
        align: 'left',
        letterSpacingEm: 0.14,
        unfurl: 1.0,
        colorStartRgb: captionInk,
        fluidYieldScale: 0.0,
        breathFloatPx: 0.0,
        srHidden: true,
      },
    ];
  }

  public renderToScreen(params: {
    readonly sceneOpticalA: FBO;
    readonly sceneOpticalB: FBO;
    readonly dyeTex: FBO;
    readonly waveTex: FBO;
    readonly breathValue: number;
    readonly aspect: number;
  }): void {
    const useP3 = this.glCore.useDisplayP3 ? 1.0 : 0.0;
    const atlasTexelSize: readonly [number, number] = [
      1 / Math.max(1, params.sceneOpticalB.width),
      1 / Math.max(1, params.sceneOpticalB.height),
    ];

    // Inspector boxes in WebGL bottom-up UV (y=1 top, y=0 bottom)
    let normalBox: readonly [number, number, number, number];
    let thickBox: readonly [number, number, number, number];
    let inspectCrop: readonly [number, number, number, number];

    if (this.variant === 'hanzi-zoom') {
      // Exact aspect-matched right panes zooming cleanly onto 穹 (bottom-right Hanzi)
      const boxH = 0.365;
      const boxW = boxH / Math.max(0.5, params.aspect);
      const x0 = 0.735;
      normalBox = [x0, 0.495, x0 + boxW, 0.495 + boxH];
      thickBox = [x0, 0.055, x0 + boxW, 0.055 + boxH];
      // Square physical-pixel crop centered on 穹 (x=0.595, vCenter=0.258)
      const cropH = 0.285;
      const cropW = cropH / Math.max(0.5, params.aspect);
      inspectCrop = [0.595 - cropW * 0.5, 0.258 - cropH * 0.5, 0.595 + cropW * 0.5, 0.258 + cropH * 0.5];
    } else {
      // Exact 1:1 physical-pixel aspect-matched lower-right panes zooming cleanly onto 炽
      const boxH = 0.180;
      const boxW = (boxH * 1.08) / Math.max(0.5, params.aspect);
      const x0 = 0.735;
      normalBox = [x0, 0.275, x0 + boxW, 0.275 + boxH];
      thickBox = [x0, 0.062, x0 + boxW, 0.062 + boxH];
      // Exact aspect-matched crop centered on 炽 (x=0.145, vCenter=0.388)
      const cropH = 0.195;
      const cropW = (cropH * 1.08) / Math.max(0.5, params.aspect);
      inspectCrop = [0.145 - cropW * 0.5, 0.388 - cropH * 0.5, 0.145 + cropW * 0.5, 0.388 + cropH * 0.5];
    }

    this.glCore.blit(null, this.compositeProg, {
      uSceneOpticalA: params.sceneOpticalA,
      uSceneOpticalB: params.sceneOpticalB,
      uDyeTex: params.dyeTex,
      uWaveTex: params.waveTex,
      uAtlasTexelSize: atlasTexelSize,
      uUseP3: useP3,
      uBreath: params.breathValue,
      uAspect: params.aspect,
      uNormalBox: normalBox,
      uThickBox: thickBox,
      uInspectCrop: inspectCrop,
    });
  }

  public dispose(): void {
    this.compositeProg.dispose();
  }
}
