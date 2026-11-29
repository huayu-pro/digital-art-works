precision highp float;

#include "../common/noise.glsl"

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uBaseColor;
uniform vec3 uEmissiveColor;
uniform float uEmissiveStrength; // >0 for glowing paper lattice windows & boat lanterns
uniform float uTilePattern;      // >0 roof tile ribs, <0 stone masonry brushwork
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uPigmentState;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec2 vUv;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndotl = dot(N, L) * 0.55 + 0.45;
  float grazing = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.3);

  // Hand-drawn Jiehua (界画) brushwork texture
  float brushGrain = (snoise(vWorldPos.xz * 7.5 + vWorldPos.y * 5.0) - 0.5) * 0.10;
  vec3 col = uBaseColor * (1.0 + brushGrain);

  if (uTilePattern > 0.5) {
    // Fine Song glazed roof-tile ribs & eaves shadow
    float rib = sin(vUv.x * 64.0) * 0.5 + 0.5;
    float course = sin(vUv.y * 34.0) * 0.5 + 0.5;
    float tileShade = 0.78 + 0.22 * rib * (0.72 + 0.28 * course);
    col *= tileShade;
  } else if (uTilePattern < -0.5) {
    // Layered Northern Song mountain-stone retaining wall courses & moss tint
    float courseY = fract(vWorldPos.y * 2.6);
    float blockX = fract(vWorldPos.x * 1.4 + floor(vWorldPos.y * 2.6) * 0.5);
    float mortar = smoothstep(0.0, 0.09, courseY) * smoothstep(0.0, 0.07, blockX);
    float moss = smoothstep(0.35, 0.78, snoise(vWorldPos.xz * 1.8 + vWorldPos.y * 1.2));
    col = mix(col * 0.64, col * (0.94 + 0.14 * snoise(vWorldPos.xy * 3.5)), mortar);
    col = mix(col, vec3(0.09, 0.19, 0.11), moss * 0.24);
  }

  vec3 sunTint = mix(vec3(1.14, 1.04, 0.88), vec3(0.36, 0.48, 0.70), uNightLamp);
  vec3 shadowTint = mix(vec3(0.46, 0.43, 0.38), vec3(0.14, 0.19, 0.29), uNightLamp);
  vec3 lit = col * mix(shadowTint, sunTint, clamp(ndotl, 0.0, 1.0));

  // Song paper-lattice window muntin bars (格子窗棂) & warm nocturnal 2100K candlelight
  if (uEmissiveStrength > 0.1) {
    float gridX = abs(fract(vWorldPos.x * 4.2) - 0.5);
    float gridY = abs(fract(vWorldPos.y * 4.5) - 0.5);
    float isPaper = smoothstep(0.06, 0.12, gridX) * smoothstep(0.06, 0.12, gridY);
    vec3 woodFrame = vec3(0.12, 0.07, 0.04) * mix(1.0, 0.45, uNightLamp);
    // Subtle parchment cream by day; luminous 2100K warm candlelight at dusk & night
    float glow = uEmissiveStrength * (0.06 + 1.85 * uNightLamp);
    vec3 windowLit = mix(woodFrame, lit * 0.92 + uEmissiveColor * glow, isPaper);
    lit = windowLit;
  }

  // Crisp Song pine-soot ink outline on architectural edges
  vec3 pineInk = vec3(0.024, 0.022, 0.020);
  lit = mix(lit, pineInk, smoothstep(0.42, 0.90, grazing) * 0.65);

  // Pigment peel integration (architecture fades into crisp baimiao Jiehua ink drawing)
  if (uPigmentState < 0.99) {
    vec3 silkPaper = vec3(0.64, 0.54, 0.36);
    float edgeInk = clamp(smoothstep(0.30, 0.82, grazing) + (1.0 - ndotl) * 0.42, 0.0, 0.9);
    vec3 baimiao = mix(silkPaper * 0.92, pineInk, edgeInk);
    lit = mix(baimiao, lit, smoothstep(0.06, 0.68, uPigmentState));
  }

  // Distance fog matching Song silk sky
  float dist = length(vViewPos);
  float fog = 1.0 - exp(-pow(max(0.0, dist - 34.0) * (0.012 + uWeatherMoisture * 0.013), 1.35));
  vec3 finalCol = mix(lit, uFogColor, clamp(fog, 0.0, 0.88));

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), 1.0);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
