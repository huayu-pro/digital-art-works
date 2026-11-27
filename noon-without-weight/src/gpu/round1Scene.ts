/**
 * Main Stage & Physics Diagnostic Compositor (Round 1 + Round 2 Unified WebGL2 Pipeline).
 *
 * Composites:
 *   - `/`              : Luminous milk-sun cosmos with Eulerian Oklab fluid veils,
 *                        2D isotropic optical wave refraction, JFA Euclidean glow,
 *                        and LUMAIA 3.0 3D liquid-crystal optical relief + transmitted caustics.
 *   - `/?debug=physics`: 4-Quadrant Physics Diagnostic View
 *       Top-Left     : Eulerian Velocity & Curl Vorticity map (uVelocityTex)
 *       Top-Right    : Oklab Chromatic Light Dye (uDyeTex)
 *       Bottom-Left  : 2D Isotropic Optical Wave Gradient & Refraction Field (uWaveTex)
 *       Bottom-Right : 9-Pass JFA Exact Euclidean Distance Contours (uSdfTex from LUMAIA 3.0!)
 */

import type { FBO, GLCore, ShaderProgram } from './glCore';
import { GLSL_COLOR_COMMON } from './glslCommon';

const STAGE_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocityTex;
uniform sampler2D uDyeTex;
uniform sampler2D uWaveTex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSceneOpticalB;
uniform sampler2D uSdfTex;

uniform vec2 uAtlasTexelSize;
uniform float uUseP3;
uniform float uBreath;
uniform float uAspect;
uniform float uTime;

${GLSL_COLOR_COMMON}

void main() {
  // Base warm incandescent alabaster milk-sun ground: oklch(0.990 0.011 88)
  vec3 groundLab = vec3(0.990, 0.0004, 0.0110);
  vec2 centerDelta = (vUv - vec2(0.56, 0.58)) * vec2(uAspect * 0.72, 1.0);
  float zenithLift = exp(-dot(centerDelta, centerDelta) * 1.85);
  groundLab.x = min(0.996, groundLab.x + 0.005 * zenithLift + 0.003 * uBreath);
  groundLab.z += 0.008 * zenithLift;

  // Sample 2D isotropic optical wave refraction gradient (du/dx, du/dy)
  vec4 wave = texture(uWaveTex, vUv);
  vec2 refractOffset = wave.ba * 0.019;
  vec2 refractedUv = clamp(vUv - refractOffset, 0.001, 0.999);

  // Sample Eulerian Oklab fluid chromatic veil
  vec4 dye = texture(uDyeTex, refractedUv);
  vec3 lab = groundLab + dye.rgb * 0.54;

  // Whisper-soft JFA warm sunlit halo radiating around live LUMAIA 3.0 optical glyphs
  vec4 sdf = texture(uSdfTex, refractedUv);
  float dist = sdf.r;
  float jfaGlow = exp(-dist * 16.0) * 0.085 * (0.85 + 0.15 * uBreath);
  lab = mix(lab, vec3(0.962, 0.024, 0.078), jfaGlow);

  // Subtle translucent dispersion tint along active wave crests
  float waveCrest = clamp(length(wave.ba) * 4.2, 0.0, 0.24);
  lab += vec3(0.005 * wave.r, -0.009 * waveCrest, -0.015 * waveCrest);

  vec3 bgLinear = oklabToLinearOutput(lab, uUseP3);

  // Composite LUMAIA 3.0 3D liquid-crystal optical relief & text-transmitted refractive caustics
  vec3 linOut = shadeOpticalReliefWithCaustics(
    bgLinear,
    refractedUv,
    uSceneOpticalA,
    uSceneOpticalB,
    uAtlasTexelSize,
    uBreath,
    uUseP3
  );

  vec3 encoded = linearToSrgbEncode(linOut);
  float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(encoded + dither, 0.0, 1.0), 1.0);
}
`;

const DEBUG_PHYSICS_QUAD_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uVelocityTex;
uniform sampler2D uDyeTex;
uniform sampler2D uWaveTex;
uniform sampler2D uSceneOpticalA;
uniform sampler2D uSdfTex;

uniform float uUseP3;
uniform float uAspect;

${GLSL_COLOR_COMMON}

void main() {
  bool isRight = vUv.x >= 0.5;
  bool isTop = vUv.y >= 0.5;
  vec2 qUv = fract(vUv * 2.0);

  float borderDist = min(abs(vUv.x - 0.5), abs(vUv.y - 0.5));
  float divider = 1.0 - smoothstep(0.0, 0.0022, borderDist);

  vec3 groundLab = vec3(0.988, 0.001, 0.012);
  vec3 lab = groundLab;

  if (!isRight && isTop) {
    // Q1 (Top-Left): Eulerian Velocity & Curl Vorticity
    vec4 vel = texture(uVelocityTex, qUv);
    float speed = length(vel.xy);
    float curl = vel.z;
    float angle = atan(vel.y, vel.x);

    vec3 flowLab = vec3(
      0.86 - 0.18 * clamp(speed * 0.45, 0.0, 1.0),
      0.16 * cos(angle) * clamp(speed * 0.65, 0.0, 1.0) + 0.06 * clamp(curl * 0.25, -1.0, 1.0),
      0.16 * sin(angle) * clamp(speed * 0.65, 0.0, 1.0) - 0.05 * clamp(curl * 0.25, -1.0, 1.0)
    );
    float activity = smoothstep(0.015, 0.42, speed + abs(curl) * 0.22);
    lab = mix(groundLab, flowLab, clamp(0.18 + 0.82 * activity, 0.0, 1.0));

    float curlRings = 0.5 + 0.5 * cos(curl * 3.5);
    lab.x -= 0.025 * curlRings * activity;
  } else if (isRight && isTop) {
    // Q2 (Top-Right): Oklab Chromatic Dye (uDyeTex)
    vec4 dye = texture(uDyeTex, qUv);
    vec3 dyedLab = groundLab + dye.rgb * 1.35;
    dyedLab.x = clamp(dyedLab.x, 0.55, 0.995);
    float density = clamp(dye.a, 0.0, 1.0);
    lab = mix(groundLab, dyedLab, smoothstep(0.0, 0.22, density + length(dye.rgb) * 3.2));
  } else if (!isRight && !isTop) {
    // Q3 (Bottom-Left): 2D Optical Wave Gradient & Height (uWaveTex)
    vec4 wave = texture(uWaveTex, qUv);
    float h = wave.r;
    vec2 grad = wave.ba;
    float gradMag = length(grad);

    vec3 crestLab = vec3(0.82, 0.14, 0.13);
    vec3 troughLab = vec3(0.76, -0.06, -0.16);
    vec3 waveLab = mix(troughLab, crestLab, clamp(h * 5.2 + 0.5, 0.0, 1.0));
    float vis = clamp(abs(h) * 7.5 + gradMag * 28.0, 0.0, 1.0);
    lab = mix(groundLab, waveLab, vis * 0.85);

    float slopeHighlight = clamp(gradMag * 24.0, 0.0, 0.35);
    lab.x = min(0.996, lab.x + slopeHighlight * 0.06);
    lab.y += clamp(grad.x * 1.1, -0.12, 0.12);
    lab.z += clamp(grad.y * 1.1, -0.12, 0.12);
  } else {
    // Q4 (Bottom-Right): 9-Pass JFA Exact Euclidean Distance Contours of LUMAIA 3.0 Glyphs
    vec4 sdf = texture(uSdfTex, qUv);
    float d = sdf.r;
    float inside = texture(uSceneOpticalA, qUv).a;

    float contourWave = 0.5 + 0.5 * cos(d * 110.0);
    float contourLine = smoothstep(0.82, 0.98, contourWave);
    float nearField = exp(-d * 4.2);

    vec3 fieldBase = mix(vec3(0.990, 0.002, 0.015), vec3(0.925, 0.032, 0.082), nearField * 0.55);
    vec3 contourInk = vec3(0.56, 0.02, -0.14);
    lab = mix(fieldBase, contourInk, contourLine * (0.28 + 0.46 * nearField));

    if (inside > 0.12) {
      lab = mix(lab, vec3(0.68, 0.14, 0.11), smoothstep(0.12, 0.5, inside));
    }
  }

  lab = mix(lab, vec3(0.76, 0.04, 0.08), divider * 0.55);

  vec3 linOut = oklabToLinearOutput(lab, uUseP3);
  vec3 encoded = linearToSrgbEncode(linOut);
  float dither = (interleavedGradientNoise(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = vec4(clamp(encoded + dither, 0.0, 1.0), 1.0);
}
`;

export class Round1Scene {
  private readonly glCore: GLCore;
  private aspect: number;

  private readonly compositeStageProg: ShaderProgram;
  private readonly debugQuadProg: ShaderProgram;

  public constructor(glCore: GLCore, aspect: number) {
    this.glCore = glCore;
    this.aspect = Math.max(0.4, aspect);
    this.compositeStageProg = glCore.createProgram(STAGE_COMPOSITE_FRAG, 'stage-composite');
    this.debugQuadProg = glCore.createProgram(DEBUG_PHYSICS_QUAD_FRAG, 'debug-physics-quad');
  }

  public resize(aspect: number): void {
    this.aspect = Math.max(0.4, aspect);
  }

  public renderToScreen(params: {
    readonly debugPhysics: boolean;
    readonly velocityTex: FBO;
    readonly dyeTex: FBO;
    readonly waveTex: FBO;
    readonly sceneOpticalA: FBO;
    readonly sceneOpticalB: FBO;
    readonly sdfTex: FBO;
    readonly breathValue: number;
    readonly time: number;
  }): void {
    const useP3 = this.glCore.useDisplayP3 ? 1.0 : 0.0;

    if (params.debugPhysics) {
      this.glCore.blit(null, this.debugQuadProg, {
        uVelocityTex: params.velocityTex,
        uDyeTex: params.dyeTex,
        uWaveTex: params.waveTex,
        uSceneOpticalA: params.sceneOpticalA,
        uSdfTex: params.sdfTex,
        uUseP3: useP3,
        uAspect: this.aspect,
      });
      return;
    }

    const atlasTexelSize: readonly [number, number] = [
      1 / Math.max(1, params.sceneOpticalB.width),
      1 / Math.max(1, params.sceneOpticalB.height),
    ];

    this.glCore.blit(null, this.compositeStageProg, {
      uVelocityTex: params.velocityTex,
      uDyeTex: params.dyeTex,
      uWaveTex: params.waveTex,
      uSceneOpticalA: params.sceneOpticalA,
      uSceneOpticalB: params.sceneOpticalB,
      uSdfTex: params.sdfTex,
      uAtlasTexelSize: atlasTexelSize,
      uUseP3: useP3,
      uBreath: params.breathValue,
      uAspect: this.aspect,
      uTime: params.time,
    });
  }

  public dispose(): void {
    this.compositeStageProg.dispose();
    this.debugQuadProg.dispose();
  }
}
