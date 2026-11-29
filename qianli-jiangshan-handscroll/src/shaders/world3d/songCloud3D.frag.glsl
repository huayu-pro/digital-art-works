precision highp float;

#include "../common/noise.glsl"

uniform vec3 uFogColor;
uniform vec3 uCloudColor;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uIsWaterfall;
uniform float uBaseOpacity;

in vec3 vWorldPos;
in vec3 vViewPos;
in vec2 vUv;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);

  if (uIsWaterfall > 0.5) {
    // Organic tapered Northern Song silk cascade ("飞瀑如练") — narrows cleanly at upper cliff lip, widens into spray below
    float topTaper = mix(0.46, 0.26, smoothstep(0.2, 1.0, vUv.y));
    float cx = abs(vUv.x - 0.5);
    float edgeFade = 1.0 - smoothstep(topTaper * 0.55, topTaper, cx);
    float topBotFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.76, 0.99, vUv.y));

    float scrollY = vUv.y * 5.6 + uTime * 1.45;
    float strand1 = smoothstep(0.24, 0.82, fbm3(vec2(vUv.x * 18.0, scrollY)));
    float strand2 = smoothstep(0.32, 0.86, snoise(vec2(vUv.x * 38.0, scrollY * 1.7 + 3.1)) * 0.5 + 0.5);
    float splash = smoothstep(0.28, 0.0, vUv.y) * (0.55 + 0.45 * fbm3(vec2(vUv.x * 9.0, uTime * 0.9)));

    float alpha = clamp((strand1 * 0.66 + strand2 * 0.44 + splash * 0.78) * edgeFade * topBotFade, 0.0, 0.92);
    if (alpha < 0.02) discard;

    vec3 silkFoam = mix(vec3(0.84, 0.80, 0.70), vec3(0.54, 0.66, 0.80), uNightLamp);
    vec3 shadowStreak = mix(vec3(0.36, 0.44, 0.42), vec3(0.18, 0.26, 0.36), uNightLamp);
    vec3 col = mix(shadowStreak, silkFoam, clamp(strand2 * 0.65 + splash * 0.55 + 0.24, 0.0, 1.0));
    outColor = vec4(col, alpha);
    outDepthNormal = vec4(linearDepth, 0.5, 0.5, 1.0);
    return;
  }

  // Volumetric 3D Song 祥云 (softly layered silk valley-mist ribbons drifting between peaks)
  float edgeX = smoothstep(0.0, 0.24, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
  float edgeY = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
  vec2 driftUv = vec2(vUv.x * 3.8 - uTime * 0.022, vUv.y * 1.85);
  float billow = fbm3(driftUv + vec2(fbm3(driftUv * 1.6) * 0.42, 0.0));
  float cloudShape = smoothstep(0.34, 0.74, billow) * edgeX * edgeY;

  float density = uBaseOpacity * (0.74 + uWeatherMoisture * 0.85);
  float alpha = clamp(cloudShape * density, 0.0, 0.80);
  if (alpha < 0.01) discard;

  vec3 col = mix(uFogColor * 0.96, uCloudColor, smoothstep(0.25, 0.82, vUv.y));
  outColor = vec4(col, alpha);
  outDepthNormal = vec4(linearDepth, 0.5, 0.75, 0.85);
}
