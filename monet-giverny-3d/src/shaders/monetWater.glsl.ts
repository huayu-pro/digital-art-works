import * as THREE from 'three';
import { GLSL_NOISE_AND_COLOR } from './common.glsl';

export interface MonetWaterUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uReflectionTex: THREE.IUniform<THREE.Texture>;
  uReflectionViewProj: THREE.IUniform<THREE.Matrix4>;
  uBrushAtlas: THREE.IUniform<THREE.Texture>;
  uLilyMaskTex: THREE.IUniform<THREE.Texture>;
  uPondBounds: THREE.IUniform<THREE.Vector4>;
  uWaterDeepColor: THREE.IUniform<THREE.Color>;
  uWaterShallowColor: THREE.IUniform<THREE.Color>;
  uSkyTopColor: THREE.IUniform<THREE.Color>;
  uSkyHorizonColor: THREE.IUniform<THREE.Color>;
  uSunGlowColor: THREE.IUniform<THREE.Color>;
  uShadowTint: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uFogNear: THREE.IUniform<number>;
  uFogDensity: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
attribute float aWaterDepth;
varying vec3 vWorldPos;
varying float vWaterDepth;

void main() {
  vWaterDepth = aWaterDepth;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uReflectionTex;
uniform mat4 uReflectionViewProj;
uniform sampler2D uBrushAtlas;
uniform sampler2D uLilyMaskTex;
uniform vec4 uPondBounds; // (minX, minZ, width, depth)
uniform vec3 uWaterDeepColor;
uniform vec3 uWaterShallowColor;
uniform vec3 uSkyTopColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSunGlowColor;
uniform vec3 uShadowTint;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogDensity;
uniform vec3 uSunDir;
uniform float uTime;

varying vec3 vWorldPos;
varying float vWaterDepth;

${GLSL_NOISE_AND_COLOR}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Project onto planar reflection texture
  vec4 reflClip = uReflectionViewProj * vec4(vWorldPos, 1.0);
  vec2 baseReflUV = reflClip.xy / max(reflClip.w, 0.0001) * 0.5 + 0.5;

  // Two-layer Monet brushstroke water distortion:
  // Layer 1: Low-frequency vertical ripple stretching (stretches bridge & willow reflections)
  float verticalWave = sin(vWorldPos.z * 2.1 + uTime * 0.85 + snoise(vec3(vWorldPos.xz * 0.35, uTime * 0.25)) * 2.2) * 0.009;
  float verticalStreak = snoise(vec3(vWorldPos.x * 0.9, vWorldPos.z * 0.22, uTime * 0.18)) * 0.016;

  // Layer 2: Horizontal anisotropic short brushstroke noise (4:1 aspect ratio)
  vec2 strokeGrid = vec2(vWorldPos.x * 0.55, vWorldPos.z * 2.15 + uTime * 0.06);
  float cellIdx = floor(mod(hash12(floor(strokeGrid)) * 4.0, 4.0)); // Water cells 0..3
  vec4 waterBrush = texture2D(uBrushAtlas, getBrushAtlasUV(fract(strokeGrid), cellIdx));
  float horizBrushRipple = (waterBrush.r - 0.84) * 0.022 + snoise(vec3(strokeGrid * 1.4, uTime * 0.3)) * 0.0055;

  vec2 distortedUV = clamp(
    baseReflUV + vec2(horizBrushRipple, verticalWave + verticalStreak),
    vec2(0.004),
    vec2(0.996)
  );

  vec3 reflSample = texture2D(uReflectionTex, distortedUV).rgb;
  // Blend slight vertical neighbor tap to emulate Monet's elongated vertical reflection brushwork
  vec3 reflTapUp = texture2D(uReflectionTex, clamp(distortedUV + vec2(0.0, 0.012), vec2(0.004), vec2(0.996))).rgb;
  vec3 reflTapDn = texture2D(uReflectionTex, clamp(distortedUV - vec2(0.0, 0.012), vec2(0.004), vec2(0.996))).rgb;
  vec3 reflectionColor = mix(reflSample, 0.5 * (reflTapUp + reflTapDn), 0.35);

  // Depth-based pond bed tint (shallow olive-ochre shore -> deep cobalt-emerald center)
  float depthNorm = clamp(vWaterDepth / 1.35, 0.0, 1.0);
  vec3 bedColor = mix(uWaterShallowColor, uWaterDeepColor, pow(depthNorm, 0.72));
  // Transverse Monet broken-color water dabs (mix cool cobalt, violet, and sunlit reflection patches)
  float dabN = snoise(vec3(vWorldPos.x * 0.45, vWorldPos.z * 1.65, 2.3));
  vec3 brokenWater = mix(bedColor, mix(uSkyHorizonColor, uShadowTint, 0.45), clamp(dabN * 0.35 + 0.25, 0.0, 0.55));
  bedColor = brokenWater * (0.86 + 0.28 * waterBrush.r);

  // Fresnel mix tuned for expressive Monet pond sky & tree reflections
  float ndotv = clamp(abs(V.y), 0.0, 1.0);
  float fresnel = 0.30 + 0.66 * pow(1.0 - ndotv, 2.0);
  vec3 waterColor = mix(bedColor, reflectionColor, fresnel);

  // Warm/cool cloud sheen across central water ripple channels
  float cloudGlint = smoothstep(0.15, 0.75, snoise(vec3(vWorldPos.x * 0.16, vWorldPos.z * 0.28, uTime * 0.03)));
  waterColor = mix(waterColor, mix(waterColor, uSunGlowColor * 0.92, 0.32), cloudGlint * 0.42 * fresnel);

  // Transverse sunlit oil-dab highlights across ripples
  vec3 rippleN = normalize(vec3(
    (waterBrush.r - 0.85) * 0.28,
    1.0,
    verticalWave * 10.0 + (waterBrush.r - 0.85) * 0.16
  ));
  vec3 H = normalize(L + V);
  float skySparkle = pow(max(dot(rippleN, H), 0.0), 16.0) * waterBrush.a * 0.28;
  waterColor += mix(uSkyHorizonColor, uSunGlowColor, 0.72) * skySparkle;

  // Water-lily contact shadow ring (8-15cm soft indigo-teal halo around lily pads)
  vec2 maskUv = vec2(
    (vWorldPos.x - uPondBounds.x) / uPondBounds.z,
    (vWorldPos.z - uPondBounds.y) / uPondBounds.w
  );
  if (maskUv.x > 0.0 && maskUv.x < 1.0 && maskUv.y > 0.0 && maskUv.y < 1.0) {
    // R channel: soft pad shadow halo, G channel: pad interior
    vec2 padMask = texture2D(uLilyMaskTex, maskUv).rg;
    float shadowRing = clamp(padMask.r * (1.0 - padMask.g * 0.65), 0.0, 1.0);
    vec3 lilyShadowTone = mix(uShadowTint, uWaterDeepColor, 0.45) * 0.78;
    waterColor = mix(waterColor, lilyShadowTone, shadowRing * 0.62);
  }

  vec3 finalColor = applyMonetFog(
    waterColor,
    vWorldPos,
    cameraPosition,
    uFogColor,
    uSunGlowColor,
    uSunDir,
    uFogNear,
    uFogDensity
  );

  gl_FragColor = vec4(finalColor, 1.0);
}
`;

export function createMonetWaterMaterial(params: {
  reflectionTex: THREE.Texture;
  brushAtlas: THREE.Texture;
  lilyMaskTex: THREE.Texture;
  pondBounds: THREE.Vector4;
  waterDeepColor: THREE.Color;
  waterShallowColor: THREE.Color;
  skyTopColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  sunGlowColor: THREE.Color;
  shadowTint: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogDensity: number;
  sunDir: THREE.Vector3;
}): THREE.ShaderMaterial {
  const uniforms: MonetWaterUniforms = {
    uReflectionTex: { value: params.reflectionTex },
    uReflectionViewProj: { value: new THREE.Matrix4() },
    uBrushAtlas: { value: params.brushAtlas },
    uLilyMaskTex: { value: params.lilyMaskTex },
    uPondBounds: { value: params.pondBounds.clone() },
    uWaterDeepColor: { value: params.waterDeepColor.clone() },
    uWaterShallowColor: { value: params.waterShallowColor.clone() },
    uSkyTopColor: { value: params.skyTopColor.clone() },
    uSkyHorizonColor: { value: params.skyHorizonColor.clone() },
    uSunGlowColor: { value: params.sunGlowColor.clone() },
    uShadowTint: { value: params.shadowTint.clone() },
    uFogColor: { value: params.fogColor.clone() },
    uFogNear: { value: params.fogNear },
    uFogDensity: { value: params.fogDensity },
    uSunDir: { value: params.sunDir.clone() },
    uTime: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}
