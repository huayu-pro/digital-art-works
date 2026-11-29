precision highp float;

#include "../common/noise.glsl"

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uPigmentState;
uniform float uIsFoliage; // 1.0 for pine/maple needle stipple, 0.0 for timber trunks / cranes

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vColor;
in vec2 vUv;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndotl = dot(N, L) * 0.55 + 0.45;
  float grazing = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.8);

  // Delicate Song dynasty "松针点 / 介字点" layered needle stipple brushwork
  float coarseCluster = snoise(vWorldPos.xz * 5.2 + vWorldPos.y * 4.4);
  float needleStipple = snoise(vWorldPos.xz * 15.5 + vWorldPos.y * 11.0);
  float fineTip = snoise(vWorldPos.xz * 28.0 - vWorldPos.y * 19.0);
  float dapple = smoothstep(-0.30, 0.65, coarseCluster * 0.42 + needleStipple * 0.38 + fineTip * 0.20);

  vec3 col = vColor;
  if (uIsFoliage > 0.5) {
    // Deep ink-shaded undersides & luminous emerald/cinnabar sunlit Song needle clusters
    float topMask = clamp(N.y * 0.55 + 0.45, 0.0, 1.0);
    col *= mix(0.46, 1.24, dapple * topMask);
  }

  vec3 sunWarm = mix(vec3(1.14, 1.04, 0.88), vec3(0.36, 0.48, 0.68), uNightLamp);
  vec3 shadowCool = mix(vec3(0.34, 0.38, 0.34), vec3(0.12, 0.17, 0.25), uNightLamp);
  vec3 lit = col * mix(shadowCool, sunWarm, clamp(ndotl, 0.0, 1.0));

  // Hand-drawn dark pine-soot ink outlines around delicate pine boughs
  vec3 pineInk = vec3(0.018, 0.020, 0.018);
  lit = mix(lit, pineInk, smoothstep(0.38, 0.88, grazing) * 0.66);

  // Pigment peel integration -> pure Song baimiao ink pine stipple
  if (uPigmentState < 0.99) {
    vec3 silkPaper = vec3(0.62, 0.52, 0.35);
    vec3 inkFoliage = mix(pineInk * 1.15, silkPaper * 0.78, dapple * 0.52 * ndotl);
    lit = mix(inkFoliage, lit, smoothstep(0.05, 0.65, uPigmentState));
  }

  // Distance fog seamlessly dissolving distant pines into antique Song silk
  float dist = length(vViewPos);
  float fog = 1.0 - exp(-pow(max(0.0, dist - 34.0) * (0.012 + uWeatherMoisture * 0.013), 1.35));
  vec3 finalCol = mix(lit, uFogColor, clamp(fog, 0.0, 0.90));

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), 1.0);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
