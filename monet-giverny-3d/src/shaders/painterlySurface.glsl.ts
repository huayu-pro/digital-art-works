import * as THREE from 'three';
import { GLSL_NOISE_AND_COLOR } from './common.glsl';

export interface PainterlySurfaceUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uBrushAtlas: THREE.IUniform<THREE.Texture>;
  uBrushBump: THREE.IUniform<THREE.Texture>;
  uBaseColor: THREE.IUniform<THREE.Color>;
  uSecondaryColor: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunIntensity: THREE.IUniform<number>;
  uShadowTint: THREE.IUniform<THREE.Color>;
  uHighlightTint: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uSunGlowColor: THREE.IUniform<THREE.Color>;
  uFogNear: THREE.IUniform<number>;
  uFogDensity: THREE.IUniform<number>;
  uBrushScale: THREE.IUniform<number>;
  uBrushCell: THREE.IUniform<number>;
  uRoughnessImpasto: THREE.IUniform<number>;
  uUseVertexColor: THREE.IUniform<number>;
  uReflectionPass: THREE.IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vVertColor;

void main() {
  vUv = uv;
  vVertColor = vec3(1.0);
  #ifdef USE_COLOR
    vVertColor *= color;
  #endif
  #ifdef USE_INSTANCING_COLOR
    vVertColor *= instanceColor;
  #endif

  vec4 localPos = vec4(position, 1.0);
  vec3 localNormal = normal;
  #ifdef USE_INSTANCING
    localPos = instanceMatrix * localPos;
    localNormal = mat3(instanceMatrix) * localNormal;
  #endif

  vec4 wp = modelMatrix * localPos;
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * localNormal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uBrushAtlas;
uniform sampler2D uBrushBump;
uniform vec3 uBaseColor;
uniform vec3 uSecondaryColor;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform vec3 uFogColor;
uniform vec3 uSunGlowColor;
uniform float uFogNear;
uniform float uFogDensity;
uniform float uBrushScale;
uniform float uBrushCell;
uniform float uRoughnessImpasto;
uniform float uUseVertexColor;
uniform float uReflectionPass;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec2 vUv;
varying vec3 vVertColor;

${GLSL_NOISE_AND_COLOR}

vec2 triplanarBrushSample(vec3 p, vec3 blend, float scale, float cell) {
  vec2 uvX = fract(p.zy * scale);
  vec2 uvY = fract(p.xz * scale);
  vec2 uvZ = fract(p.xy * scale);
  vec4 sx = texture2D(uBrushAtlas, getBrushAtlasUV(uvX, cell));
  vec4 sy = texture2D(uBrushAtlas, getBrushAtlasUV(uvY, cell));
  vec4 sz = texture2D(uBrushAtlas, getBrushAtlasUV(uvZ, cell));
  vec4 bx = texture2D(uBrushBump, getBrushAtlasUV(uvX, cell));
  vec4 by = texture2D(uBrushBump, getBrushAtlasUV(uvY, cell));
  vec4 bz = texture2D(uBrushBump, getBrushAtlasUV(uvZ, cell));

  float lum = sx.r * blend.x + sy.r * blend.y + sz.r * blend.z;
  float bump = bx.r * blend.x + by.r * blend.y + bz.r * blend.z;
  return vec2(lum, bump);
}

void main() {
  if (uReflectionPass > 0.5 && vWorldPos.y < -0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 blend = abs(N);
  blend = pow(blend, vec3(3.0));
  blend /= max(blend.x + blend.y + blend.z, 0.0001);

  // Domain-warped world coordinates break up rigid CAD planes into hand-painted strokes
  float nMacro = snoise(vWorldPos * 0.42);
  float nMicro = snoise(vWorldPos * 1.9 + vec3(4.2, 1.7, 9.1));
  vec3 warpedPos = vWorldPos + vec3(nMacro * 0.14, nMicro * 0.08, nMacro * 0.14);

  vec2 broad = triplanarBrushSample(warpedPos, blend, uBrushScale * 0.45, uBrushCell);
  vec2 fine = triplanarBrushSample(warpedPos + 1.37, blend, uBrushScale * 1.35, mod(uBrushCell + 1.0, 16.0));
  float strokeMix = mix(broad.x, fine.x, 0.48);
  float bumpHeight = mix(broad.y, fine.y, 0.55);

  vec3 baseAlb = uBaseColor * vVertColor;
  // Broken color dabs between base & secondary pigment
  float dabNoise = clamp(0.5 + nMacro * 0.42 + (strokeMix - 0.85) * 2.4, 0.0, 1.0);
  vec3 pigment = mix(baseAlb, mix(baseAlb, uSecondaryColor, 0.48), dabNoise);

  // Hand-painted hue/value micro-variation per stroke cell
  vec3 hsv = rgb2hsv(max(pigment, vec3(0.001)));
  hsv.x = fract(hsv.x + nMicro * 0.042);
  hsv.z = clamp(hsv.z * (0.84 + 0.34 * strokeMix + nMicro * 0.08), 0.06, 1.25);
  pigment = hsv2rgb(hsv);

  // Perturb normal via triplanar bump + brushstroke micro-facet jitter (no flat polygon shading)
  vec3 dPdx = dFdx(vWorldPos);
  vec3 dPdy = dFdy(vWorldPos);
  float dBdx = dFdx(bumpHeight + nMicro * 0.15);
  float dBdy = dFdy(bumpHeight + nMicro * 0.15);
  vec3 surfGrad = (dPdx * dBdx + dPdy * dBdy);
  vec3 N_painted = normalize(N - surfGrad * (0.45 * uRoughnessImpasto));

  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotl = dot(N_painted, L);
  float lit = pow(smoothstep(-0.45, 0.88, ndotl), 0.88);

  // Monet cool violet-blue shadow lift (never #000000, preserves material hue)
  vec3 shadowCol = mix(pigment * 0.40, pigment * (uShadowTint * 1.35) + uShadowTint * 0.07, 0.68);
  vec3 sunTintBoost = mix(vec3(1.0), uHighlightTint * 1.35, 0.45);
  vec3 litCol = pigment * sunTintBoost * (0.70 + 0.50 * uSunIntensity);
  vec3 shaded = mix(shadowCol, litCol, lit);

  // Subtle ambient bounce from sky/ground
  float hemi = N_painted.y * 0.5 + 0.5;
  shaded += pigment * mix(uShadowTint * 0.14, uHighlightTint * 0.10, hemi);

  // Palette-knife / wide-brush impasto specular ridge
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N_painted, H), 0.0), 16.0) * (0.04 + 0.12 * bumpHeight) * uRoughnessImpasto;
  shaded += uHighlightTint * spec * lit;

  vec3 finalColor = applyMonetFog(
    shaded,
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

export function createPainterlySurfaceMaterial(params: {
  brushAtlas: THREE.Texture;
  brushBump: THREE.Texture;
  baseColor: THREE.Color | string | number;
  secondaryColor?: THREE.Color | string | number;
  sunDir: THREE.Vector3;
  sunIntensity: number;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  fogColor: THREE.Color;
  sunGlowColor: THREE.Color;
  fogNear: number;
  fogDensity: number;
  brushScale?: number;
  brushCell?: number;
  roughnessImpasto?: number;
  useVertexColor?: boolean;
  side?: THREE.Side;
}): THREE.ShaderMaterial {
  const base = params.baseColor instanceof THREE.Color ? params.baseColor.clone() : new THREE.Color(params.baseColor);
  const secondary = params.secondaryColor
    ? (params.secondaryColor instanceof THREE.Color ? params.secondaryColor.clone() : new THREE.Color(params.secondaryColor))
    : base.clone().offsetHSL(0.03, -0.05, 0.06);

  const uniforms: PainterlySurfaceUniforms = {
    uBrushAtlas: { value: params.brushAtlas },
    uBrushBump: { value: params.brushBump },
    uBaseColor: { value: base },
    uSecondaryColor: { value: secondary },
    uSunDir: { value: params.sunDir.clone() },
    uSunIntensity: { value: params.sunIntensity },
    uShadowTint: { value: params.shadowTint.clone() },
    uHighlightTint: { value: params.highlightTint.clone() },
    uFogColor: { value: params.fogColor.clone() },
    uSunGlowColor: { value: params.sunGlowColor.clone() },
    uFogNear: { value: params.fogNear },
    uFogDensity: { value: params.fogDensity },
    uBrushScale: { value: params.brushScale ?? 0.55 },
    uBrushCell: { value: params.brushCell ?? 13 },
    uRoughnessImpasto: { value: params.roughnessImpasto ?? 0.85 },
    uUseVertexColor: { value: params.useVertexColor ? 1.0 : 0.0 },
    uReflectionPass: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: params.side ?? THREE.FrontSide,
    vertexColors: Boolean(params.useVertexColor),
    toneMapped: false,
  });
}
