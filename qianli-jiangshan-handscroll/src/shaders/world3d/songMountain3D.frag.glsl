precision highp float;

#include "../common/noise.glsl"

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uSkyTint;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uPigmentState; // 0=ink bone, 0.33=ochre, 0.66=malachite, 1.0=full azurite mineral
uniform float uLayerDepthFade; // 0=foreground/mid, 1=far misty horizon range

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

  float h = max(0.0, vWorldPos.y);
  float slope = clamp(1.0 - N.y, 0.0, 1.0);
  float ndotl = dot(N, L);
  float wrapDiff = clamp(ndotl * 0.58 + 0.42, 0.0, 1.0);
  float grazing = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.0);

  // Domain-warped Northern Song "披麻皴 / 斧劈皴" (hemp-fiber & angular axe-cut brushwork)
  vec2 brushCoord = vec2(vWorldPos.x * 0.68 + vWorldPos.z * 0.38, vWorldPos.y * 0.32);
  float warp = fbm3(brushCoord * 0.58) * 1.65;
  float strata = fbm3(vec2(brushCoord.x * 1.15 - warp * 0.45, brushCoord.y * 1.85 + warp * 0.65));
  float hempCun = fbm3(vec2(brushCoord.x * 3.1 + warp, brushCoord.y * 1.25 - warp * 0.3));
  float fineCun = snoise(vec2(brushCoord.x * 9.2 + warp * 2.1, brushCoord.y * 3.4));
  float axeFacet = abs(snoise(vec2(vWorldPos.x * 0.48 + strata * 1.2, vWorldPos.y * 0.72)));
  float mineralGrain = snoise(vWorldPos.xz * 4.8 + vWorldPos.y * 2.4) * 0.5 + 0.5;

  // Authentic Wang Ximeng 5-layer linear-space Palace Museum mineral pigment palette
  vec3 silkPaper = vec3(0.66, 0.56, 0.38);
  vec3 pineInk = vec3(0.020, 0.022, 0.020);
  vec3 shoreSand = vec3(0.45, 0.37, 0.24);
  vec3 burntOchre = vec3(0.36, 0.22, 0.098);       // 温润赭石底色
  vec3 malachiteWarm = vec3(0.068, 0.355, 0.175);  // 明艳三绿/二绿
  vec3 malachiteDeep = vec3(0.018, 0.235, 0.130);  // 沉厚头绿石绿
  vec3 azuriteMid = vec3(0.016, 0.148, 0.385);     // 宝石二青
  vec3 azuriteDeep = vec3(0.011, 0.078, 0.295);    // 深邃头青石青

  // Organic height, ridge-crest & slope stratification faithful to Wang Ximeng's 青绿叠染
  float hNorm = clamp((h + (hempCun - 0.5) * 2.6 + (strata - 0.5) * 1.8) / 15.5, 0.0, 1.0);
  float shoreMask = 1.0 - smoothstep(0.05, 1.15, h);
  float ochreMask = smoothstep(0.10, 0.62, 1.0 - hNorm) * (0.48 + 0.52 * wrapDiff);
  float malachiteMask = smoothstep(0.07, 0.32, hNorm) * (1.0 - smoothstep(0.68, 0.96, hNorm) * 0.38);
  float azuriteMask = smoothstep(0.34, 0.74, hNorm + slope * 0.24 + (axeFacet - 0.32) * 0.32);

  // Layer pigments from bottom up: Shore Sand -> Warm Ochre -> Jewel Malachite -> Deep Mineral Azurite
  vec3 baseCol = mix(burntOchre, shoreSand, shoreMask * 0.82);
  vec3 malaTone = mix(malachiteDeep, malachiteWarm, clamp(wrapDiff * 0.68 + fineCun * 0.26 + 0.08, 0.0, 1.0));
  baseCol = mix(baseCol, malaTone, clamp(malachiteMask * 0.94, 0.0, 0.95));

  vec3 azurTone = mix(azuriteDeep, azuriteMid, clamp(wrapDiff * 0.62 + mineralGrain * 0.38, 0.0, 1.0));
  baseCol = mix(baseCol, azurTone, clamp(azuriteMask * 0.88, 0.0, 0.92));

  // Warm ochre sunlit foothills peeking softly along lower shelves
  baseCol = mix(baseCol, burntOchre * 1.06, clamp(ochreMask * (1.0 - slope * 0.65) * 0.36, 0.0, 0.42));

  // Crisp hand-drawn Song 披麻皴 / 斧劈皴 brushwork strokes & ink-bone silhouette contours
  float cunStroke = smoothstep(0.54, 0.84, hempCun) * (0.30 + 0.70 * slope) * 0.44;
  float axeCrease = smoothstep(0.24, 0.03, axeFacet) * slope * 0.38;
  float fineHatch = smoothstep(0.38, 0.86, fineCun) * slope * 0.22;
  float ridgeRimInk = smoothstep(0.32, 0.86, grazing) * (0.50 + 0.50 * smoothstep(1.0, 5.5, h));
  float creviceInk = smoothstep(0.42, 0.08, wrapDiff) * 0.34;
  float totalInk = clamp(cunStroke + axeCrease + fineHatch + ridgeRimInk * 0.78 + creviceInk, 0.0, 0.88);

  // Far horizon peaks stay poetic ink-celadon without harsh foreground hatching
  totalInk *= mix(1.0, 0.34, uLayerDepthFade);

  // Directional Song lighting: warm amber sunlight vs cool celadon mountain shadows (and silver moonlight at night)
  vec3 sunWarm = mix(vec3(1.18, 1.07, 0.90), vec3(0.42, 0.54, 0.76), uNightLamp);
  vec3 shadowCool = mix(vec3(0.46, 0.52, 0.50), vec3(0.14, 0.21, 0.33), uNightLamp);
  vec3 shade = mix(shadowCool, sunWarm, smoothstep(0.10, 0.88, wrapDiff));
  vec3 painted = baseCol * shade;

  // Blend crisp pine-soot ink contours and hemp-fiber brushwork
  painted = mix(painted, pineInk, totalInk * 0.72);

  // Crystalline mineral azurite/malachite micro-sparkle on sunlit upper crags
  float glint = pow(max(0.0, dot(reflect(-L, N), V)), 22.0) * smoothstep(0.52, 0.90, mineralGrain) * (azuriteMask + malachiteMask * 0.4);
  painted += vec3(0.22, 0.44, 0.52) * glint * 0.26 * (1.0 - uNightLamp * 0.65);

  // Native 3D Pigment Peel ("墨骨 -> 赭石 -> 石绿 -> 满青")
  if (uPigmentState < 0.99) {
    vec3 inkBone = mix(silkPaper * (0.88 + 0.12 * wrapDiff), pineInk, clamp(totalInk * 1.02 + slope * 0.24, 0.0, 0.94));
    vec3 ochreOnly = mix(inkBone, burntOchre * shade, clamp((1.0 - shoreMask) * 0.65 * (0.5 + 0.5 * hempCun), 0.0, 0.75));
    vec3 malaOnly = mix(ochreOnly, malaTone * shade, clamp(malachiteMask * 0.84, 0.0, 0.86));
    malaOnly = mix(malaOnly, pineInk, totalInk * 0.68);
    vec3 peeled = inkBone;
    peeled = mix(peeled, ochreOnly, smoothstep(0.0, 0.33, uPigmentState));
    peeled = mix(peeled, malaOnly, smoothstep(0.33, 0.66, uPigmentState));
    peeled = mix(peeled, painted, smoothstep(0.66, 1.0, uPigmentState));
    painted = peeled;
  }

  // Wet-silk darkening in rain mode
  float rainWet = smoothstep(0.35, 0.95, uWeatherMoisture);
  painted = mix(painted, painted * 0.82, rainWet * 0.46);

  // Subtle woven Northern Song silk grain
  float silkWeave = (sin(gl_FragCoord.x * 1.4) * 0.008 + sin(gl_FragCoord.y * 1.4) * 0.006);
  painted += silkWeave * (1.0 - uNightLamp * 0.6);

  // Carefully calibrated Song aerial perspective: keep Main Range vivid jewel青绿 while Far Horizon dissolves into poetic mist
  float dist = length(vViewPos);
  float fogStart = mix(38.0, 22.0, uLayerDepthFade);
  float fogRate = mix(0.0115, 0.0195, uLayerDepthFade) + uWeatherMoisture * 0.013;
  float distFog = 1.0 - exp(-pow(max(0.0, dist - fogStart) * fogRate, 1.35));

  // Luminous silk valley-foot mist gently separating mountain bases from the river & far ranges
  float valleyMist = smoothstep(4.2, 0.15, h) * smoothstep(-6.0, -25.0, vWorldPos.z) * (0.26 + uWeatherMoisture * 0.36);
  float totalFog = clamp(distFog * mix(0.74, 0.92, uLayerDepthFade) + valleyMist, 0.0, 0.92);

  vec3 fogTarget = mix(uFogColor, uSkyTint, clamp(h / 22.0, 0.0, 0.55));
  vec3 finalCol = mix(painted, fogTarget, totalFog);

  if (vWorldPos.y < -0.35) {
    discard;
  }

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), 1.0);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
