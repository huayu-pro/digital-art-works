precision highp float;

#include "../common/noise.glsl"

uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uReflectionPass;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec2 vUv;
in float vType;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  if (uReflectionPass > 0.5 && vWorldPos.y < -0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal + vec3(0.0, 0.0, 1e-4));
  vec3 L = normalize(uSunDir);
  float ndotl = dot(N, L) * 0.35 + 0.65;

  // Authentic Palace Museum 《千里江山图》 waterfall palette:
  // Translucent warm aged-silk ivory-ochre body interlaced with razor-fine dark ink-olive parallel water filaments!
  vec3 silkWaterHi = mix(vec3(0.84, 0.77, 0.57), vec3(0.42, 0.55, 0.68), uNightLamp);
  vec3 silkWaterMid = mix(vec3(0.62, 0.56, 0.37), vec3(0.24, 0.34, 0.44), uNightLamp);
  vec3 inkGroove = mix(vec3(0.18, 0.17, 0.10), vec3(0.06, 0.10, 0.14), uNightLamp);
  vec3 foamCrest = mix(vec3(0.92, 0.87, 0.70), vec3(0.58, 0.70, 0.84), uNightLamp);

  vec3 waterCol;
  float alpha;

  if (vType < 0.5) {
    // 1) Multi-tiered arched Song silk cascade curtain (三叠飞瀑 · 细笔勾勒平行水线)
    // vUv.x = across ribbon [0..1], vUv.y = 0 at top lip -> 1 at lower basin impact
    float edgeMask = smoothstep(0.0, 0.13, vUv.x) * smoothstep(1.0, 0.87, vUv.x);
    float topSoft = smoothstep(0.0, 0.08, vUv.y);
    float botSoft = smoothstep(1.0, 0.84, vUv.y);

    // Gravity-accelerated downward silk stream coordinate
    float flowY = vUv.y * 5.2 - uTime * (1.28 + uWeatherMoisture * 0.35);
    float warp = snoise(vec2(vUv.x * 7.0, flowY * 0.65)) * 0.032;
    float uW = vUv.x + warp;

    // Razor-fine Song brushwork parallel water filaments (14–22 delicate vertical ink-and-silk threads)
    float strandPrimary = sin(uW * 54.0 + snoise(vec2(uW * 12.0, flowY * 0.8)) * 1.4);
    float strandFine = sin(uW * 116.0 - flowY * 0.9);
    float silkFilament = smoothstep(-0.35, 0.85, strandPrimary * 0.68 + strandFine * 0.32);

    // Fine dark pine-ink water-thread separator lines (细笔墨线勾水势)
    float inkLine = smoothstep(0.58, 0.94, -strandPrimary) * 0.68 + smoothstep(0.68, 0.96, -strandFine) * 0.32;

    // Animated rushing silk highlights tumbling downward
    float surge = snoise(vec2(uW * 16.0, flowY * 1.85)) * 0.5 + 0.5;
    float microSpray = snoise(vec2(uW * 38.0, flowY * 3.4)) * 0.5 + 0.5;

    // Bright curved lip crest where water arches over the cliff edge + misty froth at lower rock impact
    float lipFoam = exp(-pow((vUv.y - 0.05) / 0.085, 2.0)) * (0.65 + 0.35 * surge);
    float impactMist = smoothstep(0.68, 0.97, vUv.y) * (0.45 + 0.55 * microSpray);

    waterCol = mix(silkWaterMid, silkWaterHi, clamp(silkFilament * 0.72 + surge * 0.28, 0.0, 1.0));
    waterCol = mix(waterCol, inkGroove, clamp(inkLine * (1.0 - impactMist * 0.7) * 0.72, 0.0, 0.78));
    waterCol = mix(waterCol, foamCrest, clamp(lipFoam * 0.65 + impactMist * 0.58, 0.0, 0.88));
    waterCol *= ndotl;

    float strandAlpha = 0.58 + silkFilament * 0.32 + lipFoam * 0.22 + impactMist * 0.18;
    alpha = clamp(edgeMask * (0.35 + 0.65 * topSoft) * (0.28 + 0.72 * botSoft) * strandAlpha, 0.0, 0.92);
  } else {
    // 2) Plunge-pool concentric foam ripples & stepped creek rapids rings (瀑潭水花波纹 — zero white cubes!)
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) {
      discard;
    }
    float ang = atan(p.y, p.x);
    float ringWave = sin(r * 24.0 - uTime * 3.6 + snoise(vec2(cos(ang) * 2.5, sin(ang) * 2.5 + uTime * 0.4)) * 2.2);
    float ringLine = smoothstep(0.25, 0.88, ringWave);
    float coreFoam = exp(-r * r * 5.2);
    float radialFade = smoothstep(1.0, 0.22, r);
    float inkRipple = smoothstep(0.45, 0.92, -ringWave) * (1.0 - coreFoam) * 0.48;

    waterCol = mix(silkWaterMid, foamCrest, clamp(coreFoam * 0.82 + ringLine * 0.55, 0.0, 1.0));
    waterCol = mix(waterCol, inkGroove, inkRipple);
    waterCol *= ndotl;

    alpha = clamp(radialFade * (coreFoam * 0.72 + ringLine * 0.48 + 0.10), 0.0, 0.82);
  }

  if (alpha < 0.025) {
    discard;
  }

  // Atmospheric silk haze blending smoothly into the mountain valley
  float dist = length(vViewPos);
  float fog = 1.0 - exp(-pow(max(0.0, dist - 34.0) * (0.0115 + uWeatherMoisture * 0.012), 1.32));
  vec3 finalCol = mix(waterCol, uFogColor, clamp(fog, 0.0, 0.82));

  outColor = vec4(max(vec3(0.0), finalCol), alpha);
  outDepthNormal = vec4(0.0);
}
