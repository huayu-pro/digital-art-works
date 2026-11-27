import * as THREE from 'three';
import { GLSL_NOISE_AND_COLOR } from './common.glsl';

export interface MonetSkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uBrushAtlas: THREE.IUniform<THREE.Texture>;
  uSkyTopColor: THREE.IUniform<THREE.Color>;
  uSkyHorizonColor: THREE.IUniform<THREE.Color>;
  uSunGlowColor: THREE.IUniform<THREE.Color>;
  uShadowTint: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
  uReflectionPass: THREE.IUniform<number>;
}

const VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uBrushAtlas;
uniform vec3 uSkyTopColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSunGlowColor;
uniform vec3 uShadowTint;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uReflectionPass;

varying vec3 vWorldDir;
varying vec3 vWorldPos;

${GLSL_NOISE_AND_COLOR}

void main() {
  vec3 dir = normalize(vWorldDir);
  if (uReflectionPass > 0.5 && dir.y < -0.05) {
    discard;
  }

  float elev = clamp(dir.y, 0.0, 1.0);
  vec3 skyGrad = mix(uSkyHorizonColor, uSkyTopColor, pow(elev, 0.62));

  // Sweeping Monet sky brushstrokes projected onto dome
  vec2 skyUv = vec2(atan(dir.z, dir.x) / 3.14159 * 2.5 + uTime * 0.004, elev * 3.2);
  float brushA = texture2D(uBrushAtlas, getBrushAtlasUV(fract(skyUv * 1.4), 12.0)).r;
  float brushB = texture2D(uBrushAtlas, getBrushAtlasUV(fract(skyUv * 2.3 + 0.35), 14.0)).r;

  float cloudFbm = snoise(vec3(dir.xz * 2.6 + vec2(uTime * 0.008, 0.0), dir.y * 1.8)) * 0.55
                 + snoise(vec3(dir.xz * 5.4 - vec2(uTime * 0.005, 0.0), dir.y * 3.2)) * 0.25;
  float cloudMask = smoothstep(0.08, 0.65, cloudFbm + (brushA - 0.85) * 0.8) * smoothstep(0.02, 0.22, elev);

  // Sun halo & warm cloud rims vs lavender-blue cloud undersides
  vec3 L = normalize(uSunDir);
  float sunCos = max(dot(dir, L), 0.0);
  float sunDisc = pow(sunCos, 64.0) * 0.45 + pow(sunCos, 6.0) * 0.32;
  vec3 cloudColor = mix(mix(uSkyTopColor, uShadowTint, 0.25), uSunGlowColor * 1.15, 0.62 + 0.38 * pow(sunCos, 2.0));

  vec3 col = mix(skyGrad, cloudColor, cloudMask * 0.68);
  col += uSunGlowColor * sunDisc;
  // Subtle dry-brush modulation across sky vault
  col *= (0.94 + 0.12 * mix(brushA, brushB, 0.5));

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createMonetSkyMaterial(params: {
  brushAtlas: THREE.Texture;
  skyTopColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  sunGlowColor: THREE.Color;
  shadowTint: THREE.Color;
  sunDir: THREE.Vector3;
}): THREE.ShaderMaterial {
  const uniforms: MonetSkyUniforms = {
    uBrushAtlas: { value: params.brushAtlas },
    uSkyTopColor: { value: params.skyTopColor.clone() },
    uSkyHorizonColor: { value: params.skyHorizonColor.clone() },
    uSunGlowColor: { value: params.sunGlowColor.clone() },
    uShadowTint: { value: params.shadowTint.clone() },
    uSunDir: { value: params.sunDir.clone() },
    uTime: { value: 0 },
    uReflectionPass: { value: 0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
  });
}
