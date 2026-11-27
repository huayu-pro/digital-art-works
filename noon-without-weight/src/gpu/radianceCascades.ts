/**
 * Real-Time 6-Level Noise-Free 2D Radiance Cascades Global Illumination (`C0`..`C5`).
 *
 * Strictly deterministic, single-frame, zero-Monte-Carlo, zero-TAA spectral GI:
 *   - All 6 cascades (`uCascade[0..5]`) live in compact 512x512 RGBA16F NEAREST probe atlases:
 *       C0: 256x256 probes x   4 dirs ( 2x 2 block), interval [   0,    4] px
 *       C1: 128x128 probes x  16 dirs ( 4x 4 block), interval [   4,   20] px
 *       C2:  64x 64 probes x  64 dirs ( 8x 8 block), interval [  20,   84] px
 *       C3:  32x 32 probes x 256 dirs (16x16 block), interval [  84,  340] px
 *       C4:  16x 16 probes x1024 dirs (32x32 block), interval [ 340, 1364] px
 *       C5:   8x  8 probes x4096 dirs (64x64 block), interval [1364, 3200] px
 *   - Top-down SDF sphere tracing + volumetric Eulerian light-fluid emission (`uDyeTex`)
 *     + classic Bilinear Fix angular-average spatial merge (`C5 -> C0`).
 *   - Resolves `C0` into `uFinalGITex` (256x256 RGBA16F LINEAR) for silky noise-free full-screen GI.
 */

import type { FBO, GLCore, ShaderProgram } from './glCore';
import { GLSL_COLOR_COMMON } from './glslCommon';

const FULL_CASCADE_ATLAS_SIZE = 512;
const FULL_FINAL_GI_SIZE = 256;
const HALF_CASCADE_ATLAS_SIZE = 256;
const HALF_FINAL_GI_SIZE = 128;
export const RADIANCE_CASCADE_LEVELS = 6;
export type GiQualityTier = 'full' | 'half';

interface CascadeLevelConfig {
  readonly index: number;
  readonly probeSide: number;
  readonly angleSide: number;
  readonly tStartPx: number;
  readonly tEndPx: number;
  readonly maxSteps: number;
}

const FULL_CASCADE_CONFIGS: readonly CascadeLevelConfig[] = [
  { index: 0, probeSide: 256, angleSide: 2, tStartPx: 0.0, tEndPx: 4.0, maxSteps: 6 },
  { index: 1, probeSide: 128, angleSide: 4, tStartPx: 4.0, tEndPx: 20.0, maxSteps: 7 },
  { index: 2, probeSide: 64, angleSide: 8, tStartPx: 20.0, tEndPx: 84.0, maxSteps: 8 },
  { index: 3, probeSide: 32, angleSide: 16, tStartPx: 84.0, tEndPx: 340.0, maxSteps: 8 },
  { index: 4, probeSide: 16, angleSide: 32, tStartPx: 340.0, tEndPx: 1364.0, maxSteps: 8 },
  { index: 5, probeSide: 8, angleSide: 64, tStartPx: 1364.0, tEndPx: 3200.0, maxSteps: 5 },
] as const;

const HALF_CASCADE_CONFIGS: readonly CascadeLevelConfig[] = [
  { index: 0, probeSide: 128, angleSide: 2, tStartPx: 0.0, tEndPx: 4.0, maxSteps: 5 },
  { index: 1, probeSide: 64, angleSide: 4, tStartPx: 4.0, tEndPx: 20.0, maxSteps: 6 },
  { index: 2, probeSide: 32, angleSide: 8, tStartPx: 20.0, tEndPx: 84.0, maxSteps: 6 },
  { index: 3, probeSide: 16, angleSide: 16, tStartPx: 84.0, tEndPx: 340.0, maxSteps: 6 },
  { index: 4, probeSide: 8, angleSide: 32, tStartPx: 340.0, tEndPx: 1600.0, maxSteps: 5 },
] as const;

const RADIANCE_CASCADE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSdfTex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;
uniform sampler2D uDyeTex;
uniform sampler2D uUpperCascade;

uniform int uCascadeIndex;
uniform int uTopCascadeIndex;
uniform int uAtlasSize;
uniform int uProbeSide;
uniform int uAngleSide;
uniform int uMaxSteps;

uniform vec2 uIntervalPx;
uniform vec2 uLightPosUv[3];
uniform vec3 uPoolColorsLab[3];
uniform float uRefPx;
uniform float uAspect;
uniform float uBreath;
uniform float uTime;
uniform float uUseP3;
uniform float uAmbientPoolStrength;
uniform float uGiRadianceBoost;

const float TWO_PI = 6.28318530718;

${GLSL_COLOR_COMMON}

// Warm sunlit zenith ambient ether sky closure (zero dark borders anywhere)
vec3 evaluateSkyRadiance(vec2 rayDir, float breath, float useP3) {
  vec2 sunADir = normalize(vec2(0.58, 0.81));
  vec2 sunBDir = normalize(vec2(-0.72, 0.69));

  float zenithWarm = 0.5 + 0.5 * dot(rayDir, sunADir);
  float camelliaGlow = 0.5 + 0.5 * dot(rayDir, sunBDir);
  float opalMist = 0.5 + 0.5 * (-rayDir.y);

  // Subtle anisotropic Mediterranean high-noon ambient sky in Oklab
  vec3 lab = vec3(0.976 + 0.009 * zenithWarm + 0.004 * breath, 0.001, 0.011);
  lab += vec3(0.005, 0.006, 0.022) * pow(zenithWarm, 2.2);
  lab += vec3(0.002, 0.011, 0.008) * pow(camelliaGlow, 2.4);
  lab += vec3(-0.004, -0.008, -0.012) * pow(opalMist, 2.2);

  return oklabToLinearUnclamped(lab, useP3);
}

// Subtle floating volumetric Frankenthaler / Turrell sunlit color clouds in the GI ether
void sampleAmbientEtherPool(vec2 pUv, float time, float breath, float strength, float useP3, out vec3 emitLin, out float sigma) {
  emitLin = vec3(0.0);
  sigma = 0.0;
  if (strength <= 0.001) return;

  vec2 driftA = vec2(0.78 + 0.03 * sin(time * 0.19), 0.76 + 0.025 * cos(time * 0.15));
  vec2 driftB = vec2(0.24 + 0.03 * cos(time * 0.17), 0.24 + 0.025 * sin(time * 0.21));
  vec2 driftC = vec2(0.66 + 0.02 * sin(time * 0.14), 0.55 + 0.02 * cos(time * 0.16));

  vec2 dA = (pUv - driftA) * vec2(uAspect, 1.0);
  vec2 dB = (pUv - driftB) * vec2(uAspect, 1.0);
  vec2 dC = (pUv - driftC) * vec2(uAspect, 1.0);

  float wA = exp(-dot(dA, dA) * 7.2) * (0.90 + 0.16 * breath);
  float wB = exp(-dot(dB, dB) * 8.4) * (0.88 + 0.14 * breath);
  float wC = exp(-dot(dC, dC) * 9.5);

  float wSum = wA + wB + wC;
  if (wSum <= 0.004) return;

  vec3 colA = oklabToLinearUnclamped(uPoolColorsLab[0], useP3) * (1.10 * uGiRadianceBoost);
  vec3 colB = oklabToLinearUnclamped(uPoolColorsLab[1], useP3) * (1.06 * uGiRadianceBoost);
  vec3 colC = oklabToLinearUnclamped(uPoolColorsLab[2], useP3) * (1.04 * uGiRadianceBoost);

  emitLin = (colA * wA + colB * wB + colC * wC) / wSum;
  sigma = wSum * 0.40 * strength;
}

// Bilinear Fix helper: averages the 4 angular sub-rays inside one spatial neighbor probe of C_{n+1}
vec3 sampleUpperProbeAverage(ivec2 upperProbe, int baseRayIdx, int upperAngleSide) {
  ivec2 blockOrigin = upperProbe * upperAngleSide;
  vec3 sum = vec3(0.0);
  int subBase = baseRayIdx * 4;
  for (int k = 0; k < 4; k++) {
    int subIdx = subBase + k;
    ivec2 subAngle = ivec2(subIdx % upperAngleSide, subIdx / upperAngleSide);
    sum += texelFetch(uUpperCascade, blockOrigin + subAngle, 0).rgb;
  }
  return sum * 0.25;
}

void main() {
  ivec2 texel = ivec2(gl_FragCoord.xy);
  ivec2 probeCoord = texel / uAngleSide;
  ivec2 angleCoord = texel - probeCoord * uAngleSide;

  int rayIdx = angleCoord.y * uAngleSide + angleCoord.x;
  int totalDirs = uAngleSide * uAngleSide;

  vec2 probeUv = (vec2(probeCoord) + 0.5) / float(uProbeSide);
  float theta = (float(rayIdx) + 0.5) * TWO_PI / float(totalDirs);
  vec2 rayDir = vec2(cos(theta), sin(theta));
  // Isotropic Euclidean step in aspect-corrected SDF units -> UV step
  vec2 uvDir = vec2(rayDir.x / max(uAspect, 0.4), rayDir.y);

  float tStart = uIntervalPx.x / max(uRefPx, 128.0);
  float tEnd = uIntervalPx.y / max(uRefPx, 128.0);
  float span = max(tEnd - tStart, 1e-4);

  vec3 localRad = vec3(0.0);
  float transmittance = 1.0;

  float t = tStart;
  float minStep = max(span / float(uMaxSteps) * 0.35, 0.0022);
  float maxStep = span / 3.2;
  float hitEps = 0.0024;
  bool exitedBounds = false;

  for (int stepIdx = 0; stepIdx < 8; stepIdx++) {
    if (stepIdx >= uMaxSteps || t >= tEnd || transmittance <= 0.005) {
      break;
    }

    vec2 pUv = probeUv + uvDir * t;
    if (pUv.x < 0.0 || pUv.x > 1.0 || pUv.y < 0.0 || pUv.y > 1.0) {
      // Exited open sunlit canvas -> seamlessly receive warm zenith ambient sky radiance
      localRad += transmittance * evaluateSkyRadiance(rayDir, uBreath, uUseP3);
      transmittance = 0.0;
      exitedBounds = true;
      break;
    }

    float d = texture(uSdfTex, pUv).r;
    float remaining = tEnd - t;

    if (d < hitEps) {
      vec4 optA = texture(uSceneOpticalA, pUv);
      vec4 optB = texture(uSceneOpticalB, pUv);
      float cov = clamp(optB.a, 0.0, 1.0);

      if (cov > 0.04) {
        float matClass = clamp(optA.a / max(cov, 1e-4), 0.0, 1.0);
        if (matClass >= 0.50) {
          // Self-emitting GI word/filament (0.75) or luminous pearl accent bead (1.00)
          float boost = (matClass > 0.88 ? 2.15 : 1.62) * uGiRadianceBoost;
          vec3 emitLin = max(optA.rgb, vec3(0.0)) * boost * (0.94 + 0.12 * uBreath);
          float alpha = clamp(cov * (matClass > 0.88 ? 0.78 : 0.64), 0.0, 0.84);
          localRad += transmittance * alpha * emitLin;
          transmittance *= (1.0 - alpha);
        } else {
          // 0.25 Translucent refractive crystal glyph: softly transmits warm colored light, NEVER black!
          vec3 warmGlow = oklabToLinearUnclamped(vec3(0.915, 0.024, 0.068), uUseP3);
          vec3 crystalTint = mix(max(optA.rgb, vec3(0.08)) * 1.38 + vec3(0.14, 0.18, 0.26), warmGlow, 0.46);
          float scatterAlpha = clamp(cov * 0.20, 0.0, 0.22);
          localRad += transmittance * scatterAlpha * crystalTint;
          transmittance *= (1.0 - scatterAlpha);
        }
      }

      // Advance cleanly out of surface contact without stalling
      float advance = min(remaining, max(0.0055, minStep));
      t += advance;
    } else {
      // Sphere-trace jump capped by volumetric sampling stride so soft fluid dye is never skipped
      float ds = min(remaining, clamp(d * 0.90, minStep, maxStep));
      vec2 midUv = clamp(probeUv + uvDir * (t + 0.5 * ds), vec2(0.001), vec2(0.999));

      // Volumetric Eulerian Oklab light-fluid soft radiance accumulation
      vec4 dye = texture(uDyeTex, midUv);
      float dyeEnergy = clamp(dye.a + length(dye.rgb) * 2.8, 0.0, 1.8);
      if (dyeEnergy > 0.003) {
        vec3 dyeLab = vec3(
          clamp(0.905 + dye.r * 0.62, 0.64, 0.992),
          clamp(dye.g * 1.48, -0.32, 0.32),
          clamp(dye.b * 1.48, -0.32, 0.32)
        );
        vec3 dyeEmit = oklabToLinearUnclamped(dyeLab, uUseP3) * 1.18;
        float sigmaDye = min(dyeEnergy, 1.6) * 2.35;
        float stepT = exp(-sigmaDye * ds);
        localRad += transmittance * (1.0 - stepT) * dyeEmit;
        transmittance *= stepT;
      }

      // Subtle floating sunlit ambient color pools
      vec3 poolEmit;
      float poolSigma;
      sampleAmbientEtherPool(midUv, uTime, uBreath, uAmbientPoolStrength, uUseP3, poolEmit, poolSigma);
      if (poolSigma > 0.001) {
        float poolT = exp(-poolSigma * ds);
        localRad += transmittance * (1.0 - poolT) * poolEmit;
        transmittance *= poolT;
      }

      // Soft warm radiance from live Sun C (pointer opal-prism) in open air
      vec2 dSunC = (midUv - uLightPosUv[2]) * vec2(uAspect, 1.0);
      float sunCW = exp(-dot(dSunC, dSunC) * 42.0);
      if (sunCW > 0.01) {
        vec3 sunCEmit = oklabToLinearUnclamped(vec3(0.985, 0.016, 0.068), uUseP3) * 1.25;
        float sunT = exp(-sunCW * 1.35 * ds);
        localRad += transmittance * (1.0 - sunT) * sunCEmit;
        transmittance *= sunT;
      }

      t += ds;
    }
  }

  // Top-down cascade merge (C_top -> C0) with exact Bilinear Fix
  if (!exitedBounds && transmittance > 0.001) {
    if (uCascadeIndex < uTopCascadeIndex) {
      int upperAngleSide = uAngleSide * 2;
      int upperProbeSide = uAtlasSize / upperAngleSide;

      // Exact continuous parent probe center coordinate
      vec2 upperPos = 0.5 * vec2(probeCoord) - 0.25;
      vec2 upperFloor = floor(upperPos);
      vec2 w = clamp(upperPos - upperFloor, 0.0, 1.0);

      ivec2 p0 = clamp(ivec2(upperFloor), ivec2(0), ivec2(upperProbeSide - 1));
      ivec2 p1 = clamp(p0 + ivec2(1), ivec2(0), ivec2(upperProbeSide - 1));

      vec3 m00 = sampleUpperProbeAverage(p0, rayIdx, upperAngleSide);
      vec3 m10 = sampleUpperProbeAverage(ivec2(p1.x, p0.y), rayIdx, upperAngleSide);
      vec3 m01 = sampleUpperProbeAverage(ivec2(p0.x, p1.y), rayIdx, upperAngleSide);
      vec3 m11 = sampleUpperProbeAverage(p1, rayIdx, upperAngleSide);

      vec3 mergedUpper = mix(mix(m00, m10, w.x), mix(m01, m11, w.x), w.y);
      localRad += transmittance * mergedUpper;
    } else {
      // C5 far-field warm zenith ambient ether sky closure
      localRad += transmittance * evaluateSkyRadiance(rayDir, uBreath, uUseP3);
      transmittance = 0.0;
    }
  }

  fragColor = vec4(max(localRad, vec3(0.0)), clamp(1.0 - transmittance, 0.0, 1.0));
}
`;

const GI_RESOLVE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCascade0;
uniform int uMaxProbeCoord;

void main() {
  ivec2 probe = clamp(ivec2(gl_FragCoord.xy), ivec2(0), ivec2(uMaxProbeCoord));
  ivec2 origin = probe * 2;

  vec3 r0 = texelFetch(uCascade0, origin + ivec2(0, 0), 0).rgb;
  vec3 r1 = texelFetch(uCascade0, origin + ivec2(1, 0), 0).rgb;
  vec3 r2 = texelFetch(uCascade0, origin + ivec2(0, 1), 0).rgb;
  vec3 r3 = texelFetch(uCascade0, origin + ivec2(1, 1), 0).rgb;

  vec3 irradiance = (r0 + r1 + r2 + r3) * 0.25;
  fragColor = vec4(max(irradiance, vec3(0.0)), 1.0);
}
`;

export interface RadianceCascadesParams {
  readonly sdfTex: FBO;
  readonly sceneOpticalA: FBO;
  readonly sceneOpticalB: FBO;
  readonly dyeTex: FBO;
  readonly lightPosUv: Float32Array;
  readonly aspect: number;
  readonly breathValue: number;
  readonly time: number;
  readonly ambientPoolStrength?: number;
  readonly giRadianceBoost?: number;
  readonly poolColorsLab?: Float32Array;
}

const DEFAULT_POOL_COLORS_LAB = new Float32Array([
  0.955, 0.028, 0.112,
  0.935, 0.075, 0.088,
  0.948, -0.036, -0.055,
]);

export class RadianceCascades {
  private readonly glCore: GLCore;
  private qualityTier: GiQualityTier;
  private atlasSize: number;
  private finalSize: number;
  private configs: readonly CascadeLevelConfig[];
  private cascades: FBO[] = [];
  private finalGI: FBO;

  private readonly cascadeProg: ShaderProgram;
  private readonly resolveProg: ShaderProgram;

  public constructor(glCore: GLCore, initialTier: GiQualityTier = 'full') {
    this.glCore = glCore;
    this.qualityTier = glCore.fallbackRgba8 ? 'half' : initialTier;
    this.atlasSize =
      this.qualityTier === 'half' ? HALF_CASCADE_ATLAS_SIZE : FULL_CASCADE_ATLAS_SIZE;
    this.finalSize =
      this.qualityTier === 'half' ? HALF_FINAL_GI_SIZE : FULL_FINAL_GI_SIZE;
    this.configs =
      this.qualityTier === 'half' ? HALF_CASCADE_CONFIGS : FULL_CASCADE_CONFIGS;

    this.cascades = this.allocateCascades(this.configs.length, this.atlasSize);
    this.finalGI = glCore.createFBO(this.finalSize, this.finalSize, 'RGBA16F', 'LINEAR');

    this.cascadeProg = glCore.createProgram(RADIANCE_CASCADE_FRAG, 'radiance-cascades-trace-merge');
    this.resolveProg = glCore.createProgram(GI_RESOLVE_FRAG, 'radiance-cascades-resolve');
  }

  private allocateCascades(levelCount: number, size: number): FBO[] {
    const fbos: FBO[] = [];
    for (let i = 0; i < levelCount; i++) {
      fbos.push(this.glCore.createFBO(size, size, 'RGBA16F', 'NEAREST'));
    }
    return fbos;
  }

  public getQualityTier(): GiQualityTier {
    return this.qualityTier;
  }

  public getActiveLevelCount(): number {
    return this.configs.length;
  }

  /**
   * Dynamically scales Radiance Cascades resolution (`full` 512x512 <-> `half` 256x256)
   * with strict zero-leak FBO disposal for smooth 60fps on lower-tier mobile GPUs.
   */
  public setQualityTier(tier: GiQualityTier): void {
    const targetTier: GiQualityTier = this.glCore.fallbackRgba8 ? 'half' : tier;
    if (targetTier === this.qualityTier) return;

    for (const fbo of this.cascades) {
      fbo.dispose();
    }
    this.finalGI.dispose();

    this.qualityTier = targetTier;
    this.atlasSize =
      targetTier === 'half' ? HALF_CASCADE_ATLAS_SIZE : FULL_CASCADE_ATLAS_SIZE;
    this.finalSize = targetTier === 'half' ? HALF_FINAL_GI_SIZE : FULL_FINAL_GI_SIZE;
    this.configs = targetTier === 'half' ? HALF_CASCADE_CONFIGS : FULL_CASCADE_CONFIGS;

    this.cascades = this.allocateCascades(this.configs.length, this.atlasSize);
    this.finalGI = this.glCore.createFBO(this.finalSize, this.finalSize, 'RGBA16F', 'LINEAR');
  }

  public get uFinalGITex(): FBO {
    return this.finalGI;
  }

  public getCascadeFbo(level: number): FBO {
    const idx = Math.max(0, Math.min(this.cascades.length - 1, Math.round(level)));
    return this.cascades[idx]!;
  }

  /**
   * Computes all active Radiance Cascades top-down and resolves uFinalGITex.
   */
  public compute(params: RadianceCascadesParams): void {
    const useP3 = this.glCore.useDisplayP3 ? 1.0 : 0.0;
    const safeAspect = Math.max(0.4, params.aspect);
    const poolStrength = params.ambientPoolStrength ?? 0.36;
    const giBoost = params.giRadianceBoost ?? 1.0;
    const poolColors = params.poolColorsLab ?? DEFAULT_POOL_COLORS_LAB;
    const topIdx = this.configs.length - 1;

    // Top-down trace & Bilinear-Fix merge: C_top -> ... -> C0
    for (let level = topIdx; level >= 0; level--) {
      const cfg = this.configs[level]!;
      const target = this.cascades[level]!;
      // For top cascade, bind C0 as dummy placeholder (never sampled because uCascadeIndex == uTopCascadeIndex)
      const upper = level < topIdx ? this.cascades[level + 1]! : this.cascades[0]!;

      this.glCore.blit(target, this.cascadeProg, {
        uSdfTex: params.sdfTex,
        uSceneOpticalA: params.sceneOpticalA,
        uSceneOpticalB: params.sceneOpticalB,
        uDyeTex: params.dyeTex,
        uUpperCascade: upper,
        uCascadeIndex: cfg.index,
        uTopCascadeIndex: topIdx,
        uAtlasSize: this.atlasSize,
        uProbeSide: cfg.probeSide,
        uAngleSide: cfg.angleSide,
        uMaxSteps: cfg.maxSteps,
        uIntervalPx: [cfg.tStartPx, cfg.tEndPx],
        uLightPosUv: params.lightPosUv,
        uPoolColorsLab: poolColors,
        uRefPx: this.atlasSize,
        uAspect: safeAspect,
        uBreath: params.breathValue,
        uTime: params.time,
        uUseP3: useP3,
        uAmbientPoolStrength: poolStrength,
        uGiRadianceBoost: giBoost,
      });
    }

    // Resolve C0's 4 rays per probe into silky LINEAR irradiance map uFinalGITex
    this.glCore.blit(this.finalGI, this.resolveProg, {
      uCascade0: this.cascades[0]!,
      uMaxProbeCoord: this.finalSize - 1,
    });
  }

  public dispose(): void {
    for (const fbo of this.cascades) {
      fbo.dispose();
    }
    this.finalGI.dispose();
    this.cascadeProg.dispose();
    this.resolveProg.dispose();
  }
}
