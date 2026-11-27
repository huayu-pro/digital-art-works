/**
 * Unified Two-Pass HDR Physical Optical Compositor (`LuminousCompositor`) for Round 4.
 *
 * Pass 3A (`WORLD_RADIANCE_FRAG` -> `uWorldSceneTex`, aspect-matched 1280xH RGBA16F LINEAR):
 *   Evaluates the complete HDR Display-P3/sRGB physical light universe ONCE per pixel:
 *     - Continuous realm-interpolated alabaster milk-sun ground + Eulerian Oklab light fluid
 *     - 6-level noise-free Radiance Cascades Global Illumination (`uFinalGITex`)
 *     - Physical Olafur Eliasson broad-source triple-colored penumbras (`uPenumbraTex`)
 *     - Live 3-source typography transmissive liquid-sunlight caustics (`uCausticTex`)
 *     - LUMAIA 3.0 3D liquid-crystal glyph Snell refraction + self-emitting filaments/words
 *     - Realm 0 Non-Euclidean conformal crescent-arch topological portal (`w = 0.022` feather,
 *       pointer liquid surface tension, `1.045x` conformal UV, cerulean-saffron-opal inversion,
 *       and delicate `0.045`-contrast Cruz-Diez micro-grating)
 *     - Realm 3 3-word Rothko warm-light organic convex topological chamber
 *     - Realm 4 Turrell x Albers 4-veil breathing pure-color halo with physiological retinal
 *       38% chroma exhale retreat
 *
 * Pass 3B (`LENS_DISPERSION_FINAL_FRAG` -> full native DPR screen):
 *   Runs 6-wavelength CIE physical dispersion (`{650, 600, 550, 510, 475, 440} nm`, modulated
 *   by continuous realm `lensDispersion`) across blown-air lenses coupled with live 2D optical
 *   wave gradients (`uWaveTex.ba`), Realm 2's Golden-Pearl Einstein Ring Conjunction Caustic,
 *   5 wordless luminous phase micro-beads, Realm 4's 2 wordless bottom optical micro-seals,
 *   desktop 15px soft warm-gold optical halo cursor, High-Key Mother-of-Pearl Perceptual
 *   Tonemapper, and `+-0.5/255.0` triangular-PDF IGN micro-dithering.
 */

import { clamp, clamp01 } from '../core/motionPhysics';
import type { FBO, GLCore, ShaderProgram } from './glCore';
import { GLSL_COLOR_COMMON } from './glslCommon';

export const MAX_AIR_LENSES = 4;

export interface PortalState {
  /** Center X in WebGL UV [0, 1]. */
  xUv: number;
  /** Center Y in WebGL UV [0, 1] (bottom -> top). */
  yUv: number;
  /** Horizontal semi-axis in height-normalized isotropic units. */
  rx: number;
  /** Vertical semi-axis in height-normalized isotropic units. */
  ry: number;
}

const WORLD_RADIANCE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uDyeTex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;
uniform sampler2D uFinalGITex;
uniform sampler2D uPenumbraTex;
uniform sampler2D uCausticTex;

uniform vec2 uLightPosUv[3];
uniform vec3 uGroundLab;

uniform vec2 uPortalCenter;
uniform vec2 uPortalRadii;
uniform float uPortalOpacity;
uniform vec2 uPointerUv;

// Realm 3: 3-Word Rothko Warm-Light Topological Chamber
uniform vec2 uTriadVerts[3];
uniform float uTriadWeight;
uniform vec3 uTriadTintLab;

// Realm 4: Turrell x Albers Breathing Pure-Color Halo (weight, saturation, exhaleRetreat, breath)
uniform vec4 uStillnessHalo;
uniform vec3 uStillnessColorLab;

uniform float uAspect;
uniform float uBreath;
uniform float uTime;
uniform float uUseP3;
uniform float uOpticsReveal;
uniform float uIntroWarmVeil;

${GLSL_COLOR_COMMON}

// Exact signed distance to a 2D triangle in isotropic coordinates (Inigo Quilez)
float sdTriangle2D(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / max(dot(e0, e0), 1e-6), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / max(dot(e1, e1), 1e-6), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / max(dot(e2, e2), 1e-6), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(
    min(
      vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
      vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))
    ),
    vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x))
  );
  return -sqrt(d.x) * sign(d.y);
}

// Non-Euclidean organic crescent-arch / superellipse SDF with pointer liquid surface tension
float evalPortalSdf(vec2 uv) {
  vec2 scaleIso = vec2(max(uAspect, 0.4), 1.0);
  vec2 q = (uv - uPortalCenter) * scaleIso;

  float archTaper = 1.0 - 0.095 * smoothstep(-0.26, 0.34, q.y);
  float breatheWave = 0.012 * sin(q.y * 4.5 + uTime * 0.36) * (0.65 + 0.35 * uBreath);
  vec2 qArch = vec2(q.x + breatheWave, q.y);

  vec2 radii = vec2(uPortalRadii.x * archTaper, uPortalRadii.y);
  vec2 p = qArch / max(radii, vec2(0.05));
  float sp = pow(pow(abs(p.x), 2.6) + pow(abs(p.y), 2.6), 1.0 / 2.6);
  float rMin = min(radii.x, radii.y);
  float sdArch = (sp - 1.0) * rMin;

  // Organic crescent shoulder on upper-right flank
  vec2 crescentCenter =
    uPortalCenter + vec2(uPortalRadii.x * 1.12 / max(uAspect, 0.4), uPortalRadii.y * 0.62);
  float dCrescent = length((uv - crescentCenter) * scaleIso) - rMin * 0.46;
  float kCarve = 0.14;
  float hCarve = clamp(0.5 - 0.5 * (sdArch + dCrescent) / kCarve, 0.0, 1.0);
  float sdOrganic = mix(sdArch, -dCrescent, hCarve) + kCarve * hCarve * (1.0 - hCarve);

  // Liquid surface-tension attraction when pointer glides near the portal boundary
  vec2 ptrRel = (uPointerUv - uPortalCenter) * scaleIso;
  float ptrRimProx = abs(length(ptrRel / max(uPortalRadii, vec2(0.05))) - 1.0) * rMin;
  float tensionMask = exp(-ptrRimProx * ptrRimProx / 0.020);
  float dPtr = length((uv - uPointerUv) * scaleIso) - 0.044;
  float kSurf = 0.095;
  float hSurf = clamp(0.5 + 0.5 * (dPtr - sdOrganic) / kSurf, 0.0, 1.0);
  float sdTension = mix(dPtr, sdOrganic, hSurf) - kSurf * hSurf * (1.0 - hSurf);

  return mix(sdOrganic, sdTension, tensionMask * 0.72);
}

// Gentle conformal micro-curved UV transform inside the Non-Euclidean portal (1.045x magnification)
vec2 warpPortalUv(vec2 uv) {
  float safeAspect = max(uAspect, 0.4);
  vec2 rel = (uv - uPortalCenter) * vec2(safeAspect, 1.0);
  float r2 = dot(rel, rel);
  vec2 warpedRel =
    rel / (1.045 + 0.20 * r2) +
    vec2(0.010 * rel.y, -0.007 * rel.x) * (0.35 + r2);
  return clamp(
    uPortalCenter + vec2(warpedRel.x / safeAspect, warpedRel.y),
    vec2(0.001),
    vec2(0.999)
  );
}

void evaluateWorldAtUv(vec2 uv, out vec3 outLin, out float outGlyphCov) {
  float safeAspect = max(uAspect, 0.4);
  vec2 scaleIso = vec2(safeAspect, 1.0);

  // 1. Realm-calibrated warm incandescent alabaster ground
  vec3 groundLab = uGroundLab;
  vec2 sunLiftDelta = (uv - vec2(0.54, 0.60)) * vec2(safeAspect * 0.68, 1.0);
  float zenithLift = exp(-dot(sunLiftDelta, sunLiftDelta) * 1.65);
  groundLab.x = min(0.996, groundLab.x + 0.004 * zenithLift + 0.003 * uBreath);
  groundLab.z += 0.0065 * zenithLift;

  // 1B. Realm 4 Turrell x Albers 4-Veil Breathing Pure-Color Halo (centered at 50vw, 46vh -> UV 0.50, 0.54)
  if (uStillnessHalo.x > 0.004) {
    float w4 = uStillnessHalo.x;
    float sat = uStillnessHalo.y;
    float retreat = uStillnessHalo.z;
    float bVal = uStillnessHalo.w;

    vec2 haloRel = (uv - vec2(0.50, 0.54)) * scaleIso;
    float r = length(haloRel);

    // Broad mist-feathered Turrell Ganzfeld aperture + 4 subtle concentric breathing veils
    float coreVeil = exp(-pow(r / 0.215, 2.1)) * 0.42;
    float ringBand = exp(-pow((r - 0.145) / 0.072, 2.0)) * 0.62;
    float v0 = exp(-pow((r - (0.075 + 0.010 * bVal)) / 0.044, 2.0)) * 0.22;
    float v1 = exp(-pow((r - (0.130 + 0.014 * bVal)) / 0.048, 2.0)) * 0.24;
    float v2 = exp(-pow((r - (0.185 + 0.018 * bVal)) / 0.052, 2.0)) * 0.18;
    float v3 = exp(-pow((r - (0.242 + 0.020 * bVal)) / 0.058, 2.0)) * 0.10;
    float haloEnv = clamp((coreVeil + ringBand + (v0 + v1 + v2 + v3) * 0.45), 0.0, 1.0);

    // Effective chromaticity rises during 3.5s saturation build and drops 38% on 2.2s exhale retreat
    float chromaScale = (0.62 + 0.38 * sat) * (1.0 - retreat);
    vec3 targetLab = vec3(
      mix(groundLab.x, uStillnessColorLab.x, 0.64 + 0.36 * sat),
      mix(groundLab.y, uStillnessColorLab.y, chromaScale),
      mix(groundLab.z, uStillnessColorLab.z, chromaScale)
    );
    // Keep pure alabaster center aperture breathing gently inside the warm color ring
    float innerLuminance = exp(-pow(r / 0.086, 2.2)) * 0.42;
    targetLab.x = min(0.992, targetLab.x + 0.038 * innerLuminance);

    groundLab = mix(groundLab, targetLab, haloEnv * w4 * 0.94);
  }

  // 2. Eulerian Oklab soak-stain light-fluid veil
  vec4 dye = texture(uDyeTex, uv);
  vec3 bgLab = groundLab + dye.rgb * 0.48;
  vec3 bgLin = oklabToLinearUnclamped(bgLab, uUseP3);

  // 3. 6-level noise-free Radiance Cascades Global Illumination fusion
  vec3 giLin = texture(uFinalGITex, uv).rgb;
  vec3 giRatio = clamp(giLin / vec3(0.94), vec3(0.84), vec3(1.26));
  vec3 litBg = mix(bgLin, bgLin * giRatio, 0.64 * uOpticsReveal) +
    max(giLin - vec3(0.96), vec3(0.0)) * (0.40 * uOpticsReveal);

  // 4. Physical Olafur Eliasson broad-source triple-colored penumbra (ZERO gray/black!)
  vec4 penumbra = texture(uPenumbraTex, uv);
  litBg *= mix(vec3(1.0), penumbra.rgb, uOpticsReveal);

  // 5. Live 3-source typography transmissive liquid-sunlight platinum-pearl caustics
  vec4 caustic = texture(uCausticTex, uv);
  litBg += caustic.rgb * (0.85 * uOpticsReveal);

  // 6. LUMAIA 3.0 3D Liquid-Crystal Relief + Self-Emitting Filaments & Word Luminaires
  vec4 optA = texture(uSceneOpticalA, uv);
  vec4 optB = texture(uSceneOpticalB, uv);
  float cov = clamp(optB.a, 0.0, 1.0);
  outGlyphCov = cov;

  if (cov <= 0.002) {
    outLin = litBg;
    return;
  }

  float H = clamp(optB.r / max(cov, 1e-4), 0.0, 1.0);
  vec2 nxy = clamp(optB.gb / max(cov, 1e-4), vec2(-1.0), vec2(1.0));
  float nz = sqrt(max(0.08, 1.0 - dot(nxy, nxy)));
  vec3 N = normalize(vec3(nxy, nz));
  float matClass = clamp(optA.a / max(cov, 1e-4), 0.0, 1.0);

  // Snell background refraction through the crystal dome: delta = -eta * n_xy * H
  float eta = 0.026;
  vec2 refractBackUv = clamp(
    uv - vec2(nxy.x / safeAspect, nxy.y) * (eta * H),
    vec2(0.001),
    vec2(0.999)
  );
  vec4 dyeBehind = texture(uDyeTex, refractBackUv);
  vec3 giBehind = texture(uFinalGITex, refractBackUv).rgb;
  vec3 behindBgLin = oklabToLinearUnclamped(groundLab + dyeBehind.rgb * 0.72, uUseP3);
  vec3 refractedBackdrop = behindBgLin * clamp(giBehind / vec3(0.92), vec3(0.84), vec3(1.38));

  // Sculptural 3-light glossy dome illumination coupled to live Sun A, Sun B, Sun C
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 lDirA = normalize(vec3((uLightPosUv[0] - uv) * scaleIso, 0.72));
  vec3 lDirB = normalize(vec3((uLightPosUv[1] - uv) * scaleIso, 0.64));
  vec3 lDirC = normalize(vec3((uLightPosUv[2] - uv) * scaleIso, 0.48));

  float diff =
    0.58 +
    0.20 * max(0.0, dot(N, lDirA)) +
    0.11 * max(0.0, dot(N, lDirB)) +
    0.15 * max(0.0, dot(N, lDirC));

  float specA = pow(max(0.0, dot(N, normalize(lDirA + viewDir))), 18.0) * 0.24;
  float specB = pow(max(0.0, dot(N, normalize(lDirB + viewDir))), 16.0) * 0.12;
  float specC = pow(max(0.0, dot(N, normalize(lDirC + viewDir))), 22.0) * 0.22;
  float spec = (specA + specB + specC) * (0.38 + 0.62 * H);
  float fresnel = pow(1.0 - nz, 2.2) * 0.19;

  vec3 warmSheen = oklabToLinearUnclamped(vec3(0.990, 0.012, 0.044), uUseP3);
  vec3 opalRim = oklabToLinearUnclamped(vec3(0.935, -0.044, -0.032), uUseP3);
  vec3 baseCol = max(optA.rgb, vec3(0.0));

  vec3 surfaceCol;
  if (matClass > 0.88) {
    vec3 jewelCore = baseCol * (0.90 + 0.30 * diff + 0.26 * H);
    surfaceCol = jewelCore + warmSheen * (spec * 1.25 + 0.12 * H) + opalRim * fresnel * 0.65;
  } else if (matClass > 0.50) {
    // 0.75 = Self-emitting luminous wind filaments (Realm 1) & floating word luminaires (Realm 3)
    surfaceCol =
      mix(refractedBackdrop, baseCol * 1.08, 0.80) * (0.94 + 0.16 * H) +
      warmSheen * (spec * 0.85 + 0.10 * H);
  } else {
    float opticalDepth = 0.52 + 0.42 * pow(H, 0.68);
    vec3 crystalBody = mix(
      refractedBackdrop * mix(vec3(1.0), baseCol * 1.65 + vec3(0.08, 0.10, 0.16), 0.64),
      baseCol * 1.18 + giBehind * 0.085,
      opticalDepth
    );
    surfaceCol = crystalBody * diff + warmSheen * spec + opalRim * fresnel;
  }

  outLin = mix(litBg, surfaceCol, cov);
}

void main() {
  vec2 scaleIso = vec2(max(uAspect, 0.4), 1.0);
  float portalMask = 0.0;
  float dPortal = 1.0;

  if (uPortalOpacity > 0.004) {
    dPortal = evalPortalSdf(vUv);
    // Exact w = 0.022 soft feathering bandwidth (zero harsh knife-cut boundary)
    portalMask = (1.0 - smoothstep(-0.022, 0.022, dPortal)) * uPortalOpacity;
  }

  vec3 extLin = vec3(0.0);
  float extCov = 0.0;
  if (portalMask < 0.999) {
    evaluateWorldAtUv(vUv, extLin, extCov);
  }

  vec3 worldOut = extLin;

  // Realm 0 Non-Euclidean Conformal Crescent-Arch Topological Portal
  if (portalMask > 0.001) {
    vec2 pUv = warpPortalUv(vUv);
    vec3 inRawLin;
    float inCov;
    evaluateWorldAtUv(pUv, inRawLin, inCov);

    vec3 labIn = linearOutputToOklab(inRawLin, uUseP3);

    // High-key Oklab warm-cool counterpoint inversion:
    //   - Warm alabaster air -> luminous sunlit air-cerulean & opal mist (Y >= 0.88 preserved!)
    //   - Lapis crystal glyph -> sunlit honey-saffron & persimmon amber glass
    vec3 coolAirLab = vec3(
      clamp(labIn.x * 0.968 + 0.009, 0.952, 0.976),
      clamp(-0.020 - 0.30 * labIn.y, -0.09, 0.07),
      clamp(-0.056 - 0.28 * labIn.z, -0.12, 0.05)
    );
    vec3 warmGlyphLab = vec3(
      clamp(labIn.x + 0.145, 0.58, 0.91),
      clamp(-labIn.y * 0.55 + 0.122, 0.04, 0.20),
      clamp(-labIn.z * 0.78 + 0.068, 0.04, 0.19)
    );
    vec3 invertedLab = mix(coolAirLab, warmGlyphLab, smoothstep(0.06, 0.62, inCov));

    // Ethereal warm honey-saffron sunlit threshold aura hugging the inside rim of the portal
    float innerRim = exp(-dPortal * dPortal / 0.0016) * portalMask;
    invertedLab = mix(invertedLab, vec3(0.976, 0.020, 0.088), innerRim * 0.34);

    // Ultra-restrained Cruz-Diez dynamic retinal micro-grating (<= 0.045 perceptual contrast)
    vec2 gratingDir = vec2(0.848, 0.530);
    vec2 screenPx = vUv * scaleIso * 900.0;
    float parallaxShift = dot(uPointerUv - vec2(0.5), gratingDir) * 32.0;
    float cruzPhase = dot(screenPx, gratingDir) * 0.92 + parallaxShift;
    float phaseFw = max(fwidth(cruzPhase), 0.01);
    float cruzAa = exp(-0.16 * phaseFw * phaseFw);
    float gratingWave = sin(cruzPhase) * cruzAa;
    vec3 cruzShift = vec3(0.0042 * gratingWave, 0.0060 * gratingWave, 0.0135 * gratingWave);
    invertedLab += cruzShift * (0.72 + 0.28 * (1.0 - inCov));

    vec3 inLin = oklabToLinearUnclamped(invertedLab, uUseP3);
    worldOut = mix(extLin, inLin, portalMask);
  }

  // Realm 3: 3-Word Rothko Warm-Light Organic Topological Chamber
  if (uTriadWeight > 0.004) {
    vec2 pIso = vUv * scaleIso;
    vec2 aIso = uTriadVerts[0] * scaleIso;
    vec2 bIso = uTriadVerts[1] * scaleIso;
    vec2 cIso = uTriadVerts[2] * scaleIso;
    float sdTri = sdTriangle2D(pIso, aIso, bIso, cIso) - 0.072;
    float roomMask = (1.0 - smoothstep(-0.046, 0.046, sdTri)) * uTriadWeight;

    if (roomMask > 0.002) {
      vec3 roomLab = linearOutputToOklab(max(worldOut, vec3(0.0)), uUseP3);
      // Soft Rothko warm-gold-camellia parallel color veil around the floating words
      vec3 airShift = mix(roomLab, uTriadTintLab, 0.62 * (1.0 - smoothstep(0.08, 0.55, extCov)));
      float rimGlow = exp(-sdTri * sdTri / 0.0024) * uTriadWeight;
      airShift = mix(airShift, vec3(0.978, 0.032, 0.095), rimGlow * 0.36);
      vec3 roomLin = oklabToLinearUnclamped(airShift, uUseP3);
      worldOut = mix(worldOut, roomLin, roomMask);
    }
  }

  // 0-650ms First Light Awakening: pure luminous alabaster dawn veil (NEVER dark fade-in!)
  if (uIntroWarmVeil > 0.002) {
    vec3 dawnSunLin = oklabToLinearUnclamped(vec3(0.995, 0.003, 0.015), uUseP3);
    worldOut = mix(worldOut, dawnSunLin, uIntroWarmVeil * 0.68);
  }

  fragColor = vec4(max(worldOut, vec3(0.0)), 1.0);
}
`;

const LENS_DISPERSION_FINAL_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWorldSceneTex;
uniform sampler2D uWaveTex;

uniform vec4 uLenses[4];
uniform vec3 uLensTints[4];
uniform int uLensCount;
uniform float uDispersionScale;

// Realm 2 Concentric Einstein Ring Caustic boost: (centerU, centerV, ringRadiusIso, intensity)
uniform vec4 uEinsteinBoost;

// Wordless Phase Micro-Beads (u, v, radiusIso, emphasis)
uniform vec4 uPhaseBeads[5];
uniform vec3 uPhaseAccentLin;

// Realm 4 Symmetrical Wordless Bottom Micro-Seals (Left: print, Right: return)
uniform vec4 uSeals[2];
uniform float uSealsOpacity;

// Top-Left Minimalist Wordless Breathing Soundwave Circular Seal
uniform vec4 uAudioSeal;   // (u, v, radiusIso, hoverWeight)
uniform vec4 uAudioState;  // (enabledSmooth, breathValue, acousticEnergy, time)

// Desktop 15px Soft Warm-Gold Optical Halo Cursor: (u, v, radiusIso, visibility)
uniform vec4 uCursor;

uniform float uAspect;
uniform float uUseP3;

${GLSL_COLOR_COMMON}

// Calibrated unity-normalized 6-band CIE 1931 spectral linear weights (exact channel sums === 1.00)
const vec3 CIE_WEIGHTS[6] = vec3[6](
  vec3(0.48, 0.02, 0.00), // 650 nm
  vec3(0.42, 0.24, 0.00), // 600 nm
  vec3(0.10, 0.44, 0.02), // 550 nm
  vec3(0.00, 0.26, 0.16), // 510 nm
  vec3(0.00, 0.04, 0.44), // 475 nm
  vec3(0.00, 0.00, 0.38)  // 440 nm
);

void main() {
  float safeAspect = max(uAspect, 0.4);
  vec2 scaleIso = vec2(safeAspect, 1.0);

  // 1. Analytical super-Gaussian convex height, gradient, and 2D polar Laplacian across uLenses[4]
  vec2 lensGrad = vec2(0.0);
  float laplacianTotal = 0.0;
  float weightSum = 0.0;
  float weightSqSum = 0.0;
  float maxLensRim = 0.0;
  float maxLensHeight = 0.0;
  vec3 weightedTint = vec3(0.0);
  float tintWeightSum = 0.0;

  for (int i = 0; i < 4; i++) {
    if (i >= uLensCount) break;
    vec4 lens = uLenses[i];
    float R = lens.z;
    float H = lens.w;
    if (R <= 0.001 || H <= 0.001) continue;

    vec2 delta = (vUv - lens.xy) * scaleIso;
    float r = length(delta);
    float u = r / R;
    if (u > 2.35) continue;

    float u25 = pow(max(u, 1e-5), 2.5);
    float env = exp(-u25);
    float u15 = pow(max(u, 1e-5), 1.5);
    float u05 = sqrt(max(u, 1e-5));

    float dhdr = -2.5 * (H / R) * u15 * env;
    vec2 dir = r > 1e-5 ? (delta / r) : vec2(0.0);
    lensGrad += dhdr * dir;

    float lap = (6.25 * H / (R * R)) * u05 * (u25 - 1.0) * env;
    laplacianTotal += lap;

    float w = env * clamp(H, 0.0, 1.0);
    weightSum += w;
    weightSqSum += w * w;

    float rim = exp(-pow((u - 0.88) / 0.22, 2.0)) * H;
    maxLensRim = max(maxLensRim, rim);
    maxLensHeight = max(maxLensHeight, H * env);
    weightedTint += uLensTints[i] * (rim + 0.35 * w);
    tintWeightSum += (rim + 0.35 * w);
  }

  vec3 lensTintLin = tintWeightSum > 1e-4 ? (weightedTint / tintWeightSum) : vec3(1.0, 0.96, 0.88);

  // Dual-Lens Compound Einstein-Ring Caustic (natural overlap + Realm 2 concentric climax boost)
  float pairOverlap = clamp((weightSum * weightSum - weightSqSum) * 2.5, 0.0, 1.0);
  float einsteinFocus = max(0.0, -laplacianTotal) * 0.012;
  float einsteinRing = smoothstep(0.10, 0.85, einsteinFocus) * pairOverlap;

  // 2. Couple real-time 2D optical wave refraction gradient (uWaveTex.ba)
  vec4 wave = texture(uWaveTex, vUv);
  vec2 dTotal = lensGrad * 0.20 + 0.38 * wave.ba;
  vec2 baseUvShift = vec2(dTotal.x / safeAspect, dTotal.y) * 0.054;
  float dispMag = length(baseUvShift);

  // 3. 6-Wavelength CIE Cauchy Physical Dispersion modulated by continuous realm uDispersionScale
  float dispStep = 0.038 * clamp(uDispersionScale, 0.55, 1.55);
  vec3 radiantLin;
  if (dispMag > 0.00022) {
    vec3 accum = vec3(0.0);
    for (int k = 0; k < 6; k++) {
      float bandPos = float(k) / 5.0 - 0.5;
      float scaleK = 1.0 + dispStep * bandPos;
      float rimDispBoost = 1.0 + 0.68 * maxLensRim * bandPos * dispStep;
      vec2 sampleUv = clamp(vUv + baseUvShift * (scaleK * rimDispBoost), vec2(0.001), vec2(0.999));
      accum += texture(uWorldSceneTex, sampleUv).rgb * CIE_WEIGHTS[k];
    }
    radiantLin = accum;
  } else {
    radiantLin = texture(uWorldSceneTex, vUv).rgb;
  }

  // 4. Sculptural blown-air lens translucent watercolor glass meniscus + zenith specular crescent
  //    Uses chromatic optical transmission rather than additive-only white so orbs read effortlessly
  //    against bright sunlit alabaster while maintaining >= 70% luminous negative space.
  if (maxLensRim > 0.005 || maxLensHeight > 0.005) {
    vec3 pearlSheen = oklabToLinearUnclamped(vec3(0.994, 0.006, 0.028), uUseP3);
    vec3 opalEdge = oklabToLinearUnclamped(vec3(0.905, -0.042, -0.068), uUseP3);
    vec2 gradDir = length(lensGrad) > 1e-4 ? normalize(lensGrad) : vec2(0.0);
    float glint = pow(max(0.0, dot(-gradDir, normalize(vec2(0.55, 0.83)))), 2.8);
    float backOpal = pow(max(0.0, dot(gradDir, normalize(vec2(0.55, 0.83)))), 2.2);

    // Translucent colored glass interior & meniscus rim (Persimmon-Saffron / Camellia-Cerulean)
    vec3 glassRimCol = mix(lensTintLin * 1.06, opalEdge, backOpal * 0.46);
    float rimMix = clamp(maxLensRim * 0.44, 0.0, 0.45);
    float bodyMix = clamp(maxLensHeight * 0.165, 0.0, 0.18);
    radiantLin = mix(radiantLin, glassRimCol, rimMix);
    radiantLin = mix(radiantLin, mix(radiantLin, lensTintLin * 1.12, 0.58), bodyMix);
    radiantLin += pearlSheen * (maxLensRim * (0.060 + 0.185 * glint));
  }

  // 4B. Realm 2 Concentric Golden-Pearl Einstein Ring Caustic Climax
  if (einsteinRing > 0.005) {
    vec3 einsteinGold = oklabToLinearUnclamped(vec3(0.925, 0.065, 0.155), uUseP3);
    radiantLin = mix(radiantLin, einsteinGold * 1.12, einsteinRing * 0.48);
  }
  if (uEinsteinBoost.w > 0.005) {
    vec2 eDelta = (vUv - uEinsteinBoost.xy) * scaleIso;
    float dE = length(eDelta);
    float rCrit = max(0.06, uEinsteinBoost.z);
    float ang = atan(eDelta.y, eDelta.x);
    float silkRipple = 0.90 + 0.10 * cos(ang * 2.0 - 0.7);
    float intensity = uEinsteinBoost.w * silkRipple;

    // 1. Soft sunlit amber-camellia inner gravitational well (creates luminous contrast for the ring!)
    float innerDisk = 1.0 - smoothstep(rCrit * 0.72, rCrit * 1.02, dE);
    vec3 wellAmber = oklabToLinearUnclamped(vec3(0.915, 0.072, 0.078), uUseP3);
    radiantLin = mix(radiantLin, wellAmber, innerDisk * 0.52 * intensity);

    // 2. Sculpted outer & inner chromatic caustic halo flanking the critical Einstein radius
    float warmHalo = exp(-pow((dE - rCrit * 0.96) / 0.036, 2.0));
    float opalOuter = exp(-pow((dE - rCrit * 1.14) / 0.030, 2.0));
    float sharpCrest = exp(-pow((dE - rCrit) / 0.013, 2.0));

    vec3 vermilionHalo = oklabToLinearUnclamped(vec3(0.825, 0.155, 0.115), uUseP3);
    vec3 saffronRing = oklabToLinearUnclamped(vec3(0.925, 0.062, 0.168), uUseP3);
    vec3 opalArc = oklabToLinearUnclamped(vec3(0.865, -0.052, -0.095), uUseP3);
    vec3 platinumCrest = oklabToLinearUnclamped(vec3(0.996, 0.012, 0.078), uUseP3) * 1.48;

    radiantLin = mix(radiantLin, vermilionHalo, warmHalo * 0.56 * intensity);
    radiantLin = mix(radiantLin, opalArc, opalOuter * 0.42 * intensity);
    radiantLin = mix(radiantLin, saffronRing * 1.15, sharpCrest * 0.65 * intensity) + platinumCrest * (sharpCrest * 0.55 * intensity);
  }

  // 4C. Real-Time 2D Optical Wave Moire Interference Veil (thin-film cerulean-opal <-> honey-saffron crests)
  float waveSlope = clamp(length(wave.ba) * 6.4, 0.0, 0.55);
  float waveAmp = clamp(abs(wave.r) * 2.6, 0.0, 0.55);
  float moireVis = clamp(waveSlope + waveAmp * 0.55, 0.0, 0.62);
  if (moireVis > 0.012) {
    vec3 waveCerulean = oklabToLinearUnclamped(vec3(0.845, -0.048, -0.102), uUseP3);
    vec3 waveHoney = oklabToLinearUnclamped(vec3(0.915, 0.048, 0.124), uUseP3);
    vec3 waveCrestGlow = oklabToLinearUnclamped(vec3(0.992, 0.006, 0.032), uUseP3);
    float phaseBand = 0.5 + 0.5 * sin(wave.r * 14.0 + (wave.b - wave.a) * 18.0);
    vec3 thinFilm = mix(waveCerulean, waveHoney, phaseBand);
    float bandStrength = smoothstep(0.02, 0.42, moireVis);
    radiantLin = mix(radiantLin, thinFilm, bandStrength * 0.34) + waveCrestGlow * (waveSlope * 0.14);
  }

  // 5. Wordless Minimalist Phase Micro-Beads (5 luminous pearl beads on right edge / mobile bottom)
  vec3 quietLapisLin = oklabToLinearUnclamped(vec3(0.56, 0.02, -0.10), uUseP3);
  for (int i = 0; i < 5; i++) {
    vec4 b = uPhaseBeads[i];
    if (b.z <= 0.0005) continue;
    float dB = length((vUv - b.xy) * scaleIso);
    if (dB > b.z * 4.5) continue;

    float core = 1.0 - smoothstep(b.z * 0.55, b.z * 1.25, dB);
    float aura = exp(-pow(dB / (b.z * 2.1), 2.0)) * (0.18 + 0.38 * b.w);
    vec3 beadCol = mix(quietLapisLin, uPhaseAccentLin, 0.35 + 0.65 * b.w);
    float beadAlpha = core * (0.28 + 0.58 * b.w);
    radiantLin = mix(radiantLin, beadCol, beadAlpha) + uPhaseAccentLin * (aura * 0.16);
  }

  // 6. Realm 4 Symmetrical Wordless Bottom Micro-Seals (Left: print export, Right: return to Realm 0)
  if (uSealsOpacity > 0.005) {
    vec3 sealInk = oklabToLinearUnclamped(vec3(0.52, 0.02, -0.095), uUseP3);
    vec3 sealWarm = oklabToLinearUnclamped(vec3(0.84, 0.095, 0.088), uUseP3);

    for (int s = 0; s < 2; s++) {
      vec4 seal = uSeals[s];
      vec2 rel = (vUv - seal.xy) * scaleIso;
      float d = length(rel);
      float R = seal.z;
      if (d > R * 2.6) continue;

      float hover = seal.w;
      float outerRing = exp(-pow((d - R) / (R * 0.14), 2.0));
      float innerMark = 0.0;
      if (s == 0) {
        // Left seal: minimalist concentric archival aperture ring + centered pearl dot
        float innerRing = exp(-pow((d - R * 0.48) / (R * 0.12), 2.0)) * 0.72;
        float dotCore = exp(-pow(d / (R * 0.18), 2.0)) * 0.85;
        innerMark = max(innerRing, dotCore);
      } else {
        // Right seal: serene rising crescent-arc return emblem (pure optical curve, zero sharp arrow)
        float arcBand = exp(-pow((d - R * 0.48) / (R * 0.13), 2.0));
        float upperHalf = smoothstep(-0.001, R * 0.25, rel.y);
        float crownDot = exp(-pow(length(rel - vec2(0.0, R * 0.48)) / (R * 0.16), 2.0)) * 0.85;
        innerMark = max(arcBand * upperHalf * 0.85, crownDot);
      }

      float haloBloom = exp(-pow(d / (R * 1.45), 2.0)) * (0.08 + 0.18 * hover);
      vec3 col = mix(sealInk, sealWarm, 0.25 + 0.55 * hover);
      float mask = clamp((outerRing * 0.68 + innerMark * 0.62) * (0.58 + 0.42 * hover), 0.0, 0.92) * uSealsOpacity;
      radiantLin = mix(radiantLin, col, mask) + sealWarm * (haloBloom * uSealsOpacity * 0.32);
    }
  }

  // 6B. Top-Left Minimalist Wordless Breathing Soundwave Circular Seal (default muted, click or 'M')
  if (uAudioSeal.z > 0.001) {
    vec2 aRel = (vUv - uAudioSeal.xy) * scaleIso;
    float dA = length(aRel);
    float R = uAudioSeal.z;
    if (dA < R * 3.4) {
      float hover = uAudioSeal.w;
      float audioOn = uAudioState.x;
      float breath = uAudioState.y;
      float energy = uAudioState.z;
      float tNow = uAudioState.w;

      vec3 quietInk = oklabToLinearUnclamped(vec3(0.55, 0.015, -0.088), uUseP3);
      vec3 warmGold = oklabToLinearUnclamped(vec3(0.80, 0.115, 0.118), uUseP3);
      vec3 saffronAura = oklabToLinearUnclamped(vec3(0.955, 0.048, 0.115), uUseP3);

      // Gentle breathing outer circular seal rim + pearl center core
      float breathR = R * (1.0 + 0.07 * (breath - 0.5) * (0.35 + 0.65 * audioOn));
      float outerRing = exp(-pow((dA - breathR) / (R * 0.13), 2.0));
      float centerDot = exp(-pow(dA / (R * (0.17 + 0.06 * audioOn)), 2.0));

      // Three delicate concentric breathing acoustic wave arcs radiating rightward/around when active
      float ang = atan(aRel.y, aRel.x);
      float arcSector = smoothstep(-0.25, 0.55, cos(ang));
      float waveArcs = 0.0;
      if (audioOn > 0.01) {
        for (int k = 0; k < 3; k++) {
          float fk = float(k);
          float phase = fract(tNow * 0.24 - fk * 0.333 + breath * 0.18);
          float rArc = R * (0.46 + 0.96 * phase + 0.10 * energy);
          float fadeArc = sin(3.14159265 * phase) * (0.72 + 0.28 * energy);
          float band = exp(-pow((dA - rArc) / (R * 0.11), 2.0)) * fadeArc;
          waveArcs = max(waveArcs, band * mix(0.45, 1.0, arcSector));
        }
        waveArcs *= audioOn;
      } else {
        // Serene quiescent inner sound-arc whisper even while muted so seal reads immediately
        float restArc = exp(-pow((dA - R * 0.52) / (R * 0.11), 2.0)) * arcSector * 0.42;
        waveArcs = restArc;
      }

      float haloBloom = exp(-pow(dA / (R * 1.65), 2.0)) * (0.06 + 0.18 * hover + 0.22 * audioOn);
      vec3 sealCol = mix(quietInk, warmGold, clamp(0.18 + 0.52 * hover + 0.62 * audioOn, 0.0, 1.0));
      float sealMask = clamp(
        (outerRing * (0.50 + 0.30 * audioOn) + centerDot * 0.65 + waveArcs * 0.72) *
          (0.62 + 0.38 * max(hover, audioOn)),
        0.0,
        0.90
      );
      radiantLin = mix(radiantLin, sealCol, sealMask) + saffronAura * (haloBloom * 0.34);
    }
  }

  // 7. Desktop 15px Soft Warm-Gold Optical Halo Cursor (zero crosshair, zero sharp center dot)
  if (uCursor.w > 0.005) {
    float dC = length((vUv - uCursor.xy) * scaleIso);
    float rC = max(0.004, uCursor.z);
    if (dC < rC * 3.0) {
      float ring = exp(-pow((dC - rC) / (rC * 0.34), 2.0));
      float softGlow = exp(-pow(dC / (rC * 1.55), 2.0)) * 0.14;
      vec3 goldHalo = oklabToLinearUnclamped(vec3(0.76, 0.115, 0.125), uUseP3);
      vec3 warmHighlight = oklabToLinearUnclamped(vec3(0.985, 0.024, 0.082), uUseP3);
      radiantLin = mix(radiantLin, goldHalo, ring * 0.54 * uCursor.w) + warmHighlight * (softGlow * uCursor.w);
    }
  }

  // 8. High-Key Mother-of-Pearl Perceptual Tonemapper -> sRGB/P3 encode -> +-0.5/255 Triangular IGN Dither
  vec3 mappedLin = highKeyMotherOfPearlTonemap(radiantLin, uUseP3);
  vec3 encoded = linearToSrgbEncode(mappedLin);
  float dither = triangularIgnDither(gl_FragCoord.xy);
  fragColor = vec4(clamp(encoded + dither, 0.0, 1.0), 1.0);
}
`;

const GI_DEBUG_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uFinalGITex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;
uniform float uUseP3;

${GLSL_COLOR_COMMON}

void main() {
  vec3 giLin = texture(uFinalGITex, vUv).rgb;
  vec3 giLab = linearOutputToOklab(max(giLin, vec3(0.0)), uUseP3);

  vec3 visLab = vec3(
    clamp(giLab.x, 0.72, 0.992),
    clamp(giLab.y * 1.68, -0.26, 0.26),
    clamp(giLab.z * 1.68, -0.26, 0.26)
  );
  vec3 visLin = oklabToLinearUnclamped(visLab, uUseP3);

  vec4 optA = texture(uSceneOpticalA, vUv);
  vec4 optB = texture(uSceneOpticalB, vUv);
  float cov = clamp(optB.a, 0.0, 1.0);
  if (cov > 0.004) {
    float H = clamp(optB.r / max(cov, 1e-4), 0.0, 1.0);
    float matClass = clamp(optA.a / max(cov, 1e-4), 0.0, 1.0);
    if (matClass >= 0.50) {
      visLin = mix(visLin, max(optA.rgb, vec3(0.1)) * 1.18, cov * 0.72);
    } else {
      float rim = smoothstep(0.0, 0.45, 1.0 - H);
      vec3 contourTint = mix(visLin * 0.88, max(optA.rgb, vec3(0.15)) * 1.25, 0.24 + 0.16 * rim);
      visLin = mix(visLin, contourTint, cov * 0.48);
    }
  }

  vec3 mappedLin = highKeyMotherOfPearlTonemap(visLin, uUseP3);
  vec3 encoded = linearToSrgbEncode(mappedLin);
  float dither = triangularIgnDither(gl_FragCoord.xy);
  fragColor = vec4(clamp(encoded + dither, 0.0, 1.0), 1.0);
}
`;

export interface LuminousRenderParams {
  readonly debugGi: boolean;
  readonly dyeTex: FBO;
  readonly waveTex: FBO;
  readonly sceneOpticalA: FBO;
  readonly sceneOpticalB: FBO;
  readonly finalGITex: FBO;
  readonly penumbraTex: FBO;
  readonly causticTex: FBO;
  readonly lightPosUv: Float32Array;
  readonly pointerUv: readonly [number, number];
  readonly breathValue: number;
  readonly time: number;
  readonly groundLab: readonly [number, number, number];
  readonly portalOpacity: number;
  readonly portalScale?: number;
  readonly opticsReveal?: number;
  readonly introWarmVeil?: number;
  readonly lensUniforms: Float32Array;
  readonly lensTints: Float32Array;
  readonly lensCount: number;
  readonly dispersionScale: number;
  readonly einsteinBoost: readonly [number, number, number, number];
  readonly triadVertsUv: Float32Array;
  readonly triadWeight: number;
  readonly triadTintLab: readonly [number, number, number];
  readonly stillnessHalo: readonly [number, number, number, number];
  readonly stillnessColorLab: readonly [number, number, number];
  readonly phaseBeadsUniform: Float32Array;
  readonly phaseAccentRgb: readonly [number, number, number];
  readonly sealsUniform: Float32Array;
  readonly sealsOpacity: number;
  readonly audioSealGeom?: readonly [number, number, number, number];
  readonly audioSealState?: readonly [number, number, number, number];
  readonly cursorUniform: readonly [number, number, number, number];
}

export class LuminousCompositor {
  private readonly glCore: GLCore;
  private aspect: number;
  private worldW: number;
  private worldH: number;

  private worldSceneFbo: FBO;
  private readonly worldProg: ShaderProgram;
  private readonly lensFinalProg: ShaderProgram;
  private readonly debugGiProg: ShaderProgram;

  private portal: PortalState = {
    xUv: 0.65,
    yUv: 0.52,
    rx: 0.305,
    ry: 0.315,
  };
  private portalLockedOverride = false;

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = Math.max(0.4, aspect);
    const dims = this.computeWorldDims(this.aspect);
    this.worldW = dims.w;
    this.worldH = dims.h;

    this.worldSceneFbo = glCore.createFBO(this.worldW, this.worldH, 'RGBA16F', 'LINEAR');
    this.worldProg = glCore.createProgram(WORLD_RADIANCE_FRAG, 'luminous-world-hdr');
    this.lensFinalProg = glCore.createProgram(LENS_DISPERSION_FINAL_FRAG, 'luminous-lens-dispersion');
    this.debugGiProg = glCore.createProgram(GI_DEBUG_FRAG, 'radiance-cascades-debug-gi');

    this.syncDefaultPortal();
  }

  private computeWorldDims(aspect: number): { w: number; h: number } {
    const maxSide = 1280;
    if (aspect >= 1) {
      return {
        w: maxSide,
        h: clamp(Math.round(maxSide / aspect), 400, maxSide),
      };
    }
    return {
      w: clamp(Math.round(maxSide * aspect), 400, maxSide),
      h: maxSide,
    };
  }

  private syncDefaultPortal(): void {
    if (this.portalLockedOverride) return;
    const isMobile = this.aspect < 0.85;
    // Realm 0 crescent-arch portal anchored so `明` straddles cleanly while title/verse stay pure
    this.portal = isMobile
      ? { xUv: 0.74, yUv: 0.77, rx: 0.148, ry: 0.158 }
      : { xUv: 0.668, yUv: 0.535, rx: 0.295, ry: 0.305 };
  }

  public resize(aspect: number): void {
    const prevMobile = this.aspect < 0.85;
    this.aspect = Math.max(0.4, aspect);
    const nextMobile = this.aspect < 0.85;

    const nextDims = this.computeWorldDims(this.aspect);
    if (nextDims.w !== this.worldW || nextDims.h !== this.worldH) {
      this.worldW = nextDims.w;
      this.worldH = nextDims.h;
      this.worldSceneFbo.dispose();
      this.worldSceneFbo = this.glCore.createFBO(this.worldW, this.worldH, 'RGBA16F', 'LINEAR');
    }

    if (prevMobile !== nextMobile) {
      this.syncDefaultPortal();
    }
  }

  public setPortalState(xNorm: number, yNorm: number, rx?: number, ry?: number): void {
    this.portalLockedOverride = true;
    this.portal = {
      xUv: clamp01(xNorm),
      yUv: clamp01(1 - yNorm),
      rx: rx !== undefined ? clamp(rx, 0.08, 0.65) : this.portal.rx,
      ry: ry !== undefined ? clamp(ry, 0.08, 0.65) : this.portal.ry,
    };
  }

  public getPortalDiagnostics(): {
    readonly portalCenterUv: readonly [number, number];
    readonly portalRadii: readonly [number, number];
  } {
    return {
      portalCenterUv: [this.portal.xUv, this.portal.yUv],
      portalRadii: [this.portal.rx, this.portal.ry],
    };
  }

  public renderToScreen(params: LuminousRenderParams): void {
    const useP3 = this.glCore.useDisplayP3 ? 1.0 : 0.0;

    if (params.debugGi) {
      this.glCore.blit(null, this.debugGiProg, {
        uFinalGITex: params.finalGITex,
        uSceneOpticalA: params.sceneOpticalA,
        uSceneOpticalB: params.sceneOpticalB,
        uUseP3: useP3,
      });
      return;
    }

    // Pass 3A: Render full HDR optical universe ONCE into uWorldSceneTex
    const pScale = clamp(params.portalScale ?? 1.0, 0.08, 1.15);
    this.glCore.blit(this.worldSceneFbo, this.worldProg, {
      uDyeTex: params.dyeTex,
      uSceneOpticalA: params.sceneOpticalA,
      uSceneOpticalB: params.sceneOpticalB,
      uFinalGITex: params.finalGITex,
      uPenumbraTex: params.penumbraTex,
      uCausticTex: params.causticTex,
      uLightPosUv: params.lightPosUv,
      uGroundLab: params.groundLab,
      uPortalCenter: [this.portal.xUv, this.portal.yUv],
      uPortalRadii: [this.portal.rx * pScale, this.portal.ry * pScale],
      uPortalOpacity: clamp01(params.portalOpacity),
      uPointerUv: params.pointerUv,
      uTriadVerts: params.triadVertsUv,
      uTriadWeight: clamp01(params.triadWeight),
      uTriadTintLab: params.triadTintLab,
      uStillnessHalo: params.stillnessHalo,
      uStillnessColorLab: params.stillnessColorLab,
      uAspect: this.aspect,
      uBreath: params.breathValue,
      uTime: params.time,
      uUseP3: useP3,
      uOpticsReveal: clamp01(params.opticsReveal ?? 1.0),
      uIntroWarmVeil: clamp01(params.introWarmVeil ?? 0.0),
    });

    // Pass 3B: Full-DPR 6-Wavelength CIE Cauchy lenses + optical waves + Einstein Ring
    //          + wordless phase micro-beads + Realm 4 micro-seals + audio seal + 15px soft gold cursor
    this.glCore.blit(null, this.lensFinalProg, {
      uWorldSceneTex: this.worldSceneFbo,
      uWaveTex: params.waveTex,
      uLenses: params.lensUniforms,
      uLensTints: params.lensTints,
      uLensCount: params.lensCount,
      uDispersionScale: params.dispersionScale,
      uEinsteinBoost: params.einsteinBoost,
      uPhaseBeads: params.phaseBeadsUniform,
      uPhaseAccentLin: params.phaseAccentRgb,
      uSeals: params.sealsUniform,
      uSealsOpacity: clamp01(params.sealsOpacity),
      uAudioSeal: params.audioSealGeom ?? [0.042, 0.938, 0.0, 0.0],
      uAudioState: params.audioSealState ?? [0.0, params.breathValue, 0.0, params.time],
      uCursor: params.cursorUniform,
      uAspect: this.aspect,
      uUseP3: useP3,
    });
  }

  public dispose(): void {
    this.worldSceneFbo.dispose();
    this.worldProg.dispose();
    this.lensFinalProg.dispose();
    this.debugGiProg.dispose();
  }
}
