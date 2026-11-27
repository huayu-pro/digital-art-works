/**
 * Physical Broad-Source Triple Penumbra + 《流曦体 / LUMAIA 3.0》 Typography
 * Transmissive Refractive Caustics (Aspect-Matched RGBA16F WebGL2 MRT Pass).
 *
 * Outputs two coupled HDR LINEAR textures (longest side = 1024px):
 *   - uPenumbraTex (Attachment 0):
 *       RGB = Physical 3-source broad-penumbra linear light transmittance
 *             (exact additive sum = pure sunlit noon white; single occlusion reveals
 *              Air-Cerulean / Apricot-Honey / Camellia-Coral; double overlaps produce
 *              true subtractive Opal-Mint / Periwinkle-Lapis / Persimmon-Coral — ZERO gray!)
 *       A   = Soft aggregate shadow density in [0, 1]
 *
 *   - uCausticTex (Attachment 1):
 *       RGB = Live 3-light Snell-refracted platinum-gold & mother-of-pearl caustic
 *             filaments converged through uSceneOpticalB's 3D relief normals (n_xy, H)
 *       A   = Scalar caustic focus intensity in [0, 1]
 */

import { clamp } from '../core/motionPhysics';
import type { FBO, GLCore, ShaderProgram } from './glCore';
import { GLSL_COLOR_COMMON } from './glslCommon';

const SPECTRAL_OPTICS_MRT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;

layout(location = 0) out vec4 outPenumbra;
layout(location = 1) out vec4 outCaustic;

uniform sampler2D uSdfTex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;

uniform vec2 uLightPosUv[3];
uniform vec3 uLightColors[3];
uniform vec2 uAutonomousLeadUv;
uniform vec2 uAtlasTexelSize;

uniform float uAspect;
uniform float uBreath;
uniform float uUseP3;

const float K_PENUMBRA = 3.2;

${GLSL_COLOR_COMMON}

// 16-step analytical broad-source soft penumbra sphere-trace along uSdfTex
float traceBroadPenumbra(vec2 originUv, vec2 dirIso, float tMax) {
  vec2 uvDir = vec2(dirIso.x / max(uAspect, 0.4), dirIso.y);
  float vis = 1.0;
  float t = 0.0042;
  float maxStep = tMax / 9.5;

  for (int i = 0; i < 16; i++) {
    if (t >= tMax || vis <= 0.025) {
      break;
    }
    vec2 pUv = originUv + uvDir * t;
    if (pUv.x < 0.0 || pUv.x > 1.0 || pUv.y < 0.0 || pUv.y > 1.0) {
      break;
    }

    float d = texture(uSdfTex, pUv).r;
    float localVis = smoothstep(0.0, 1.0, K_PENUMBRA * d / (t + 0.015));
    // Smooth floating 2.5D elevation dissolve envelope so penumbras feather like watercolor
    float elevFade = smoothstep(tMax, tMax * 0.22, t);
    vis = min(vis, mix(1.0, localVis, elevFade));

    t += clamp(d * 0.85, 0.0036, maxStep);
  }

  return vis;
}

// Evaluates convex liquid-crystal ray convergence (-div(refractOffset) = +div(n_xy))
// upwind along a live light source, producing living platinum-pearl caustic filaments.
void evaluateTransmissiveCaustic(
  vec2 originUv,
  vec2 dirIso,
  float reach,
  vec2 gradStep,
  out float coreFocus,
  out float warmShift,
  out float opalShift
) {
  vec2 uvDir = vec2(dirIso.x / max(uAspect, 0.4), dirIso.y);
  vec2 baseUv = clamp(originUv + uvDir * reach, vec2(0.001), vec2(0.999));

  vec4 c0 = texture(uSceneOpticalB, baseUv);
  float cov0 = clamp(c0.a, 0.0, 1.0);
  if (cov0 <= 0.015) {
    coreFocus = 0.0;
    warmShift = 0.0;
    opalShift = 0.0;
    return;
  }

  // Refine sampling point by one internal Snell dome bending step
  float h0 = clamp(c0.r / max(cov0, 1e-4), 0.0, 1.0);
  vec2 n0 = clamp(c0.gb / max(cov0, 1e-4), vec2(-1.0), vec2(1.0));
  vec2 focusUv = clamp(
    baseUv - vec2(n0.x / max(uAspect, 0.4), n0.y) * (0.0038 * h0),
    vec2(0.001),
    vec2(0.999)
  );

  vec4 cF = texture(uSceneOpticalB, focusUv);
  float hF = clamp(cF.r / max(cF.a, 1e-4), 0.0, 1.0) * smoothstep(0.08, 0.52, cF.a);

  // Suppress micro-speckle on radial pearl accent beads (matClass > 0.85) so Hanzi interiors stay pure
  vec4 optAF = texture(uSceneOpticalA, focusUv);
  float matClassF = clamp(optAF.a / max(cF.a, 1e-4), 0.0, 1.0);
  float beadSuppress = 1.0 - smoothstep(0.82, 0.94, matClassF) * 0.82;

  // Outward normal positive divergence equals inward Snell ray convergence
  vec2 nL = texture(uSceneOpticalB, clamp(focusUv - vec2(gradStep.x, 0.0), vec2(0.001), vec2(0.999))).gb;
  vec2 nR = texture(uSceneOpticalB, clamp(focusUv + vec2(gradStep.x, 0.0), vec2(0.001), vec2(0.999))).gb;
  vec2 nD = texture(uSceneOpticalB, clamp(focusUv - vec2(0.0, gradStep.y), vec2(0.001), vec2(0.999))).gb;
  vec2 nU = texture(uSceneOpticalB, clamp(focusUv + vec2(0.0, gradStep.y), vec2(0.001), vec2(0.999))).gb;

  float divN = (nR.x - nL.x) + (nU.y - nD.y);
  float conv = clamp(divN * 0.58, 0.0, 1.25);
  float thicknessMask = smoothstep(0.24, 0.72, hF) * beadSuppress;
  coreFocus = pow(conv, 1.48) * thicknessMask;

  // Delicate mother-of-pearl chromatic micro-split along the light propagation axis
  vec2 microDisp = uvDir * (gradStep.y * 1.25);
  float hWarm = texture(uSceneOpticalB, clamp(focusUv + microDisp, vec2(0.001), vec2(0.999))).r;
  float hOpal = texture(uSceneOpticalB, clamp(focusUv - microDisp, vec2(0.001), vec2(0.999))).r;
  warmShift = pow(conv, 1.38) * smoothstep(0.22, 0.70, hWarm) * beadSuppress;
  opalShift = pow(conv, 1.38) * smoothstep(0.22, 0.70, hOpal) * beadSuppress;
}

void main() {
  float portraitScale = mix(0.66, 1.0, smoothstep(0.45, 0.95, uAspect));
  float breathLift = 0.011 * uBreath * portraitScale;
  float tMaxA = 0.066 * portraitScale + breathLift;
  float tMaxB = 0.060 * portraitScale + breathLift * 0.85;
  float maxReach = max(tMaxA, tMaxB) + 0.015 * portraitScale;

  // Mathematically exact triangle-inequality early-out for wide open breathing space
  float dHere = texture(uSdfTex, vUv).r;
  float leadMag = length(uAutonomousLeadUv * vec2(uAspect, 1.0));
  if (dHere > maxReach * 1.42 + leadMag + 0.022) {
    outPenumbra = vec4(1.0, 1.0, 1.0, 0.0);
    outCaustic = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec2 scaleIso = vec2(max(uAspect, 0.4), 1.0);

  // 1. Compute directions toward all 3 broad-source suns
  vec2 toA = (uLightPosUv[0] - vUv) * scaleIso;
  vec2 toB = (uLightPosUv[1] - vUv) * scaleIso;
  vec2 toC = (uLightPosUv[2] - vUv) * scaleIso;

  float distC = length(toC);
  vec2 dirA = toA / max(length(toA), 1e-4);
  vec2 dirB = toB / max(length(toB), 1e-4);
  vec2 dirC = distC > 1e-4 ? (toC / distC) : normalize(vec2(0.25, 0.96));

  // Sun C floating shadow reach scales physically with horizontal offset from pointer prism
  float tMaxC = clamp(distC * 0.20 + 0.012, 0.014, 0.072) * portraitScale;

  // Surreal autonomous shadow slip on swift pointer sweeps (Sun C leads by ~0.18s)
  vec2 originC = clamp(vUv - uAutonomousLeadUv * 0.55, vec2(0.001), vec2(0.999));

  // 2. Analytical 16-step SDF soft-penumbra visibility per light source
  float visA = traceBroadPenumbra(vUv, dirA, tMaxA);
  float visB = traceBroadPenumbra(vUv, dirB, tMaxB);
  float visC = traceBroadPenumbra(originC, dirC, tMaxC);

  // Keep open-air interiors crisp and gently lift stroke interior to avoid self-darkening
  float selfCov = clamp(texture(uSceneOpticalB, vUv).a, 0.0, 1.0);
  float selfRelease = smoothstep(0.25, 0.85, selfCov);
  visA = mix(visA, 1.0, selfRelease * 0.78);
  visB = mix(visB, 1.0, selfRelease * 0.78);
  visC = mix(visC, 1.0, selfRelease * 0.78);

  // Physical trichromatic additive light summation (L_A + L_B + L_C === (1, 1, 1))
  // Single occlusion -> Air-Cerulean / Apricot-Honey / Camellia-Coral (ZERO gray/black!)
  float effA = mix(1.0, visA, 0.44);
  float effB = mix(1.0, visB, 0.38);
  float effC = mix(1.0, visC, 0.42);

  vec3 penumbraTrans = uLightColors[0] * effA + uLightColors[1] * effB + uLightColors[2] * effC;
  float shadowDensity = clamp(1.0 - (visA + visB + visC) / 3.0, 0.0, 1.0);
  outPenumbra = vec4(clamp(penumbraTrans, vec3(0.54), vec3(1.0)), shadowDensity);

  // 3. Live 3-source Typography Transmissive Liquid-Sunlight Caustics
  //    Portrait aspect calibration prevents doubled ghost outlines on narrow mobile captions.
  float aspectReachScale = mix(0.52, 1.0, smoothstep(0.45, 0.95, uAspect));
  vec2 gradStep = uAtlasTexelSize * mix(1.45, 1.85, smoothstep(0.45, 0.95, uAspect));
  float reachA = (0.0118 + 0.0020 * uBreath) * aspectReachScale;
  float reachB = (0.0102 + 0.0016 * uBreath) * aspectReachScale;
  float reachC = clamp(distC * 0.032 + 0.0050, 0.0058, 0.0148) * aspectReachScale;

  float focusA, warmA, opalA;
  float focusB, warmB, opalB;
  float focusC, warmC, opalC;

  evaluateTransmissiveCaustic(vUv, dirA, reachA, gradStep, focusA, warmA, opalA);
  evaluateTransmissiveCaustic(vUv, dirB, reachB, gradStep, focusB, warmB, opalB);
  evaluateTransmissiveCaustic(originC, dirC, reachC, gradStep, focusC, warmC, opalC);

  // Pointer prism Sun C illuminates nearby glyphs more intensely so moving pointer animates living light
  float ptrNear = exp(-distC * distC * 2.4);
  float wA = 0.72;
  float wB = 0.44;
  float wC = 0.48 + 0.62 * ptrNear;

  float totalFocus = clamp(focusA * wA + focusB * wB + focusC * wC, 0.0, 1.25);
  float totalWarm = clamp(warmA * wA + warmB * wB + warmC * wC, 0.0, 1.25);
  float totalOpal = clamp(opalA * wA + opalB * wB + opalC * wC, 0.0, 1.25);

  // Suppress caustic overlap directly on top of solid opaque stroke body so filaments bloom in backlit shadows
  float outsideMask = 1.0 - smoothstep(0.22, 0.68, selfCov);
  totalFocus *= outsideMask;
  totalWarm *= outsideMask;
  totalOpal *= outsideMask;

  // Curated pearl-platinum + honey-saffron + whisper-opal caustic spectrum (zero kitsch rainbow)
  vec3 platinumGold = oklabToLinearUnclamped(vec3(0.994, 0.016, 0.095), uUseP3) * 1.18;
  vec3 honeyApricot = oklabToLinearUnclamped(vec3(0.948, 0.078, 0.145), uUseP3);
  vec3 opalPearl = oklabToLinearUnclamped(vec3(0.942, -0.048, -0.056), uUseP3);

  vec3 causticRad =
    platinumGold * (totalFocus * 0.54) +
    honeyApricot * (max(0.0, totalWarm - totalFocus * 0.55) * 0.36) +
    opalPearl * (max(0.0, totalOpal - totalFocus * 0.55) * 0.30);

  outCaustic = vec4(max(causticRad, vec3(0.0)), clamp(totalFocus, 0.0, 1.0));
}
`;

export interface SpectralOpticsParams {
  readonly sdfTex: FBO;
  readonly sceneOpticalA: FBO;
  readonly sceneOpticalB: FBO;
  readonly lightPosUv: Float32Array;
  readonly lightColorsLinear: Float32Array;
  readonly autonomousLeadUv: readonly [number, number];
  readonly breathValue: number;
}

export class SpectralOptics {
  private readonly glCore: GLCore;
  private aspect: number;
  private texW: number;
  private texH: number;

  private penumbraFbo: FBO;
  private causticFbo: FBO;
  private mrtFbo: WebGLFramebuffer;

  private readonly opticsProg: ShaderProgram;

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = Math.max(0.4, aspect);
    const dims = this.computeDims(this.aspect);
    this.texW = dims.w;
    this.texH = dims.h;

    this.penumbraFbo = glCore.createFBO(this.texW, this.texH, 'RGBA16F', 'LINEAR');
    this.causticFbo = glCore.createFBO(this.texW, this.texH, 'RGBA16F', 'LINEAR');

    const { gl } = glCore;
    const mrtFbo = gl.createFramebuffer();
    if (!mrtFbo) {
      throw new Error('Failed to allocate MRT framebuffer for SpectralOptics.');
    }
    this.mrtFbo = mrtFbo;
    this.configureMrtFramebuffer();

    this.opticsProg = glCore.createProgram(SPECTRAL_OPTICS_MRT_FRAG, 'spectral-optics-mrt');
  }

  private computeDims(aspect: number): { w: number; h: number } {
    if (aspect >= 1) {
      return {
        w: 1024,
        h: clamp(Math.round(1024 / aspect), 320, 1024),
      };
    }
    return {
      w: clamp(Math.round(1024 * aspect), 320, 1024),
      h: 1024,
    };
  }

  private configureMrtFramebuffer(): void {
    const { gl } = this.glCore;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.penumbraFbo.texture,
      0,
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT1,
      gl.TEXTURE_2D,
      this.causticFbo.texture,
      0,
    );
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(
        `SpectralOptics MRT framebuffer incomplete (${this.texW}x${this.texH}, status=0x${status.toString(16)}).`,
      );
    }
  }

  public get uPenumbraTex(): FBO {
    return this.penumbraFbo;
  }

  public get uCausticTex(): FBO {
    return this.causticFbo;
  }

  public resize(aspect: number): void {
    const safeAspect = Math.max(0.4, aspect);
    this.aspect = safeAspect;
    const next = this.computeDims(safeAspect);
    if (next.w === this.texW && next.h === this.texH) return;

    this.texW = next.w;
    this.texH = next.h;
    this.penumbraFbo.dispose();
    this.causticFbo.dispose();
    this.penumbraFbo = this.glCore.createFBO(this.texW, this.texH, 'RGBA16F', 'LINEAR');
    this.causticFbo = this.glCore.createFBO(this.texW, this.texH, 'RGBA16F', 'LINEAR');
    this.configureMrtFramebuffer();
  }

  public compute(params: SpectralOpticsParams): void {
    const { gl } = this.glCore;
    const useP3 = this.glCore.useDisplayP3 ? 1.0 : 0.0;
    const atlasTexelSize: readonly [number, number] = [
      1 / Math.max(1, params.sceneOpticalB.width),
      1 / Math.max(1, params.sceneOpticalB.height),
    ];

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mrtFbo);
    gl.viewport(0, 0, this.texW, this.texH);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    gl.useProgram(this.opticsProg.program);
    gl.bindVertexArray(this.glCore.fullscreenVao);

    const setSampler = (name: string, fbo: FBO, unit: number): void => {
      const loc = this.opticsProg.uniforms.get(name);
      if (!loc) return;
      fbo.attach(unit);
      gl.uniform1i(loc, unit);
    };

    setSampler('uSdfTex', params.sdfTex, 0);
    setSampler('uSceneOpticalA', params.sceneOpticalA, 1);
    setSampler('uSceneOpticalB', params.sceneOpticalB, 2);

    const posLoc = this.opticsProg.uniforms.get('uLightPosUv');
    if (posLoc) gl.uniform2fv(posLoc, params.lightPosUv);

    const colLoc = this.opticsProg.uniforms.get('uLightColors');
    if (colLoc) gl.uniform3fv(colLoc, params.lightColorsLinear);

    const leadLoc = this.opticsProg.uniforms.get('uAutonomousLeadUv');
    if (leadLoc) gl.uniform2f(leadLoc, params.autonomousLeadUv[0], params.autonomousLeadUv[1]);

    const texelLoc = this.opticsProg.uniforms.get('uAtlasTexelSize');
    if (texelLoc) gl.uniform2f(texelLoc, atlasTexelSize[0], atlasTexelSize[1]);

    const aspectLoc = this.opticsProg.uniforms.get('uAspect');
    if (aspectLoc) gl.uniform1f(aspectLoc, this.aspect);

    const breathLoc = this.opticsProg.uniforms.get('uBreath');
    if (breathLoc) gl.uniform1f(breathLoc, params.breathValue);

    const p3Loc = this.opticsProg.uniforms.get('uUseP3');
    if (p3Loc) gl.uniform1f(p3Loc, useP3);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public dispose(): void {
    const { gl } = this.glCore;
    this.penumbraFbo.dispose();
    this.causticFbo.dispose();
    this.opticsProg.dispose();
    gl.deleteFramebuffer(this.mrtFbo);
  }
}
