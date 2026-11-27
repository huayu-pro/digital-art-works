import * as THREE from 'three';
import { GLSL_NOISE_AND_COLOR } from './common.glsl';

export interface PainterlySplatUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uBrushAtlas: THREE.IUniform<THREE.Texture>;
  uBrushBump: THREE.IUniform<THREE.Texture>;
  uTime: THREE.IUniform<number>;
  uWindSpeed: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunIntensity: THREE.IUniform<number>;
  uShadowTint: THREE.IUniform<THREE.Color>;
  uHighlightTint: THREE.IUniform<THREE.Color>;
  uFogColor: THREE.IUniform<THREE.Color>;
  uSunGlowColor: THREE.IUniform<THREE.Color>;
  uFogNear: THREE.IUniform<number>;
  uFogDensity: THREE.IUniform<number>;
  uImpastoStrength: THREE.IUniform<number>;
  uReflectionPass: THREE.IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
attribute vec3 aClusterNormal;
attribute float aBrushIndex;
attribute float aStrokeSeed;
attribute vec2 aSplatScale;
attribute float aSwayWeight;
attribute float aOrientationMode;

uniform float uTime;
uniform float uWindSpeed;

varying vec2 vLocalUv;
varying vec2 vAtlasUv;
varying vec3 vClusterNormal;
varying vec3 vWorldPos;
varying vec3 vBaseColor;
varying float vStrokeSeed;
varying float vMode;

${GLSL_NOISE_AND_COLOR}

void main() {
  vLocalUv = uv;
  vAtlasUv = getBrushAtlasUV(uv, aBrushIndex);
  vStrokeSeed = aStrokeSeed;
  vMode = aOrientationMode;

  #ifdef USE_INSTANCING_COLOR
    vBaseColor = instanceColor;
  #else
    vBaseColor = vec3(0.45, 0.58, 0.42);
  #endif

  // Extract instance world center and local basis vectors
  mat4 worldInstanceMat = modelMatrix * instanceMatrix;
  vec3 centerWorld = (worldInstanceMat * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 instRight = normalize(vec3(worldInstanceMat[0].xyz));
  vec3 instUp = normalize(vec3(worldInstanceMat[1].xyz));

  // Cluster normal transformed to world space
  vClusterNormal = normalize(mat3(worldInstanceMat) * aClusterNormal);

  // View basis in world space
  vec3 toCam = normalize(cameraPosition - centerWorld);
  vec3 worldUp = vec3(0.0, 1.0, 0.0);
  vec3 camRight = normalize(cross(worldUp, toCam));
  if (length(camRight) < 0.001) camRight = vec3(1.0, 0.0, 0.0);
  vec3 camUp = normalize(cross(toCam, camRight));

  vec3 basisRight;
  vec3 basisUp;

  if (aOrientationMode > 1.5) {
    // Mode 2: Horizontal lily pads & petals lying flat with subtle camera tilt
    basisRight = instRight;
    basisUp = mix(instUp, camUp, 0.14);
  } else if (aOrientationMode > 0.5) {
    // Mode 1: Vertical willow curtains / irises / reeds (cylindrical yaw billboard)
    basisUp = instUp;
    vec3 horizRight = cross(basisUp, toCam);
    if (length(horizRight) < 0.001) horizRight = instRight;
    basisRight = normalize(horizRight);
  } else {
    // Mode 0: Half-billboard foliage, blossoms, rose arches (prevents 360-deg edge-on cards)
    float angleJitter = (aStrokeSeed - 0.5) * 0.9;
    float c = cos(angleJitter);
    float s = sin(angleJitter);
    vec3 rotCamRight = camRight * c + camUp * s;
    vec3 rotCamUp = -camRight * s + camUp * c;
    basisRight = normalize(mix(instRight, rotCamRight, 0.68));
    basisUp = normalize(mix(instUp, rotCamUp, 0.62));
    // Re-orthogonalize gently
    vec3 nTemp = normalize(cross(basisRight, basisUp));
    basisUp = normalize(cross(nTemp, basisRight));
  }

  // Simplex noise breeze sway
  float breezePhase = uTime * (0.65 * uWindSpeed + 0.01);
  float n1 = snoise(vec3(centerWorld.xz * 0.16, breezePhase + aStrokeSeed * 3.1));
  float n2 = snoise(vec3(centerWorld.xz * 0.31 + 11.7, breezePhase * 1.3));
  float tipFactor = clamp(uv.y, 0.0, 1.0);
  if (aOrientationMode > 0.5 && aOrientationMode < 1.5) {
    // Willow curtains hang down: bottom edge (uv.y = 0) sways most
    tipFactor = 1.0 - tipFactor;
  }
  vec3 windOffset = vec3(
    (n1 * 0.14 + sin(breezePhase * 1.7 + aStrokeSeed * 6.28) * 0.05) * aSwayWeight * tipFactor,
    n2 * 0.03 * aSwayWeight * tipFactor,
    (n2 * 0.12 + cos(breezePhase * 1.3 + aStrokeSeed * 4.1) * 0.04) * aSwayWeight * tipFactor
  );

  vec3 localPos = position;
  vec3 worldPos = centerWorld
    + basisRight * (localPos.x * aSplatScale.x)
    + basisUp * (localPos.y * aSplatScale.y)
    + windOffset;

  vWorldPos = worldPos;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uBrushAtlas;
uniform sampler2D uBrushBump;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform vec3 uFogColor;
uniform vec3 uSunGlowColor;
uniform float uFogNear;
uniform float uFogDensity;
uniform float uImpastoStrength;
uniform float uReflectionPass;

varying vec2 vLocalUv;
varying vec2 vAtlasUv;
varying vec3 vClusterNormal;
varying vec3 vWorldPos;
varying vec3 vBaseColor;
varying float vStrokeSeed;
varying float vMode;

${GLSL_NOISE_AND_COLOR}

void main() {
  if (uReflectionPass > 0.5 && vWorldPos.y < -0.02) {
    discard;
  }

  vec4 atlasSample = texture2D(uBrushAtlas, vAtlasUv);
  if (atlasSample.a < 0.22) {
    discard;
  }

  // Impressionist Broken Color: +/-6% hue & +/-8% value jitter in HSV
  vec3 hsv = rgb2hsv(max(vBaseColor, vec3(0.001)));
  float hJitter = (fract(vStrokeSeed * 17.317) - 0.5) * 0.12;
  float vJitter = (fract(vStrokeSeed * 43.913) - 0.5) * 0.16;
  float sJitter = (fract(vStrokeSeed * 29.531) - 0.5) * 0.10;
  hsv.x = fract(hsv.x + hJitter);
  hsv.y = clamp(hsv.y * (1.0 + sJitter), 0.04, 0.88);
  hsv.z = clamp(hsv.z * (1.0 + vJitter), 0.08, 1.25);
  vec3 brokenBase = hsv2rgb(hsv);

  // Subtle bristle grain variation from atlas RGB (convert around neutral 0.85)
  vec3 bristleTone = mix(vec3(1.0), atlasSample.rgb / 0.86, 0.65);
  vec3 pigment = brokenBase * bristleTone;

  // Non-linear NdotL interpolation between Monet cool shadows and warm highlights
  vec3 N = normalize(vClusterNormal);
  vec3 L = normalize(uSunDir);
  float ndotl = dot(N, L);
  float lit = pow(smoothstep(-0.62, 0.85, ndotl), 0.90);

  // Shadow pigment: rich cobalt/violet/green tint (never black, preserves local chroma)
  vec3 shadowPigment = mix(pigment * 0.42, pigment * (uShadowTint * 1.35) + uShadowTint * 0.08, 0.68);
  // Highlight pigment: multiplicative warm sunlight lift (avoids milky chalky darks)
  vec3 sunTintBoost = mix(vec3(1.0), uHighlightTint * 1.38, 0.48);
  vec3 highlightPigment = pigment * sunTintBoost * (0.72 + 0.55 * uSunIntensity);
  vec3 litColor = mix(shadowPigment, highlightPigment, lit);

  // Translucent backlit petal/leaf rim glow
  vec3 V = normalize(cameraPosition - vWorldPos);
  float backLight = pow(max(dot(V, -L), 0.0), 3.0) * (1.0 - step(1.5, vMode)) * 0.16;
  litColor += pigment * uSunGlowColor * backLight;

  // Impasto Specular from single monet_brush_bump.png sample + screen-space derivatives
  float h0 = texture2D(uBrushBump, vAtlasUv).r;
  float dhdx = dFdx(h0);
  float dhdy = dFdy(h0);
  vec3 bumpNormal = normalize(N - vec3(dhdx * 5.0, dhdy * 5.0, 0.0));
  vec3 H = normalize(L + V);
  float impastoSpec = pow(max(dot(bumpNormal, H), 0.0), 18.0) * (0.08 + 0.18 * h0) * uImpastoStrength;
  litColor += uHighlightTint * impastoSpec * (0.35 + 0.65 * lit);

  // Impressionist height + distance atmospheric fog
  vec3 finalColor = applyMonetFog(
    litColor,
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

export function createPainterlySplatMaterial(params: {
  brushAtlas: THREE.Texture;
  brushBump: THREE.Texture;
  sunDir: THREE.Vector3;
  sunIntensity: number;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  fogColor: THREE.Color;
  sunGlowColor: THREE.Color;
  fogNear: number;
  fogDensity: number;
}): THREE.ShaderMaterial {
  const uniforms: PainterlySplatUniforms = {
    uBrushAtlas: { value: params.brushAtlas },
    uBrushBump: { value: params.brushBump },
    uTime: { value: 0 },
    uWindSpeed: { value: 1.0 },
    uSunDir: { value: params.sunDir.clone() },
    uSunIntensity: { value: params.sunIntensity },
    uShadowTint: { value: params.shadowTint.clone() },
    uHighlightTint: { value: params.highlightTint.clone() },
    uFogColor: { value: params.fogColor.clone() },
    uSunGlowColor: { value: params.sunGlowColor.clone() },
    uFogNear: { value: params.fogNear },
    uFogDensity: { value: params.fogDensity },
    uImpastoStrength: { value: 1.0 },
    uReflectionPass: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
  });
}
