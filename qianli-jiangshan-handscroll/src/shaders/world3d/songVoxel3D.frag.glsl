precision highp float;

#include "../common/noise.glsl"

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uSkyTint;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uPigmentState; // 0=baimiao ink bone, 0.33=ochre, 0.66=malachite, 1.0=full mineral qinglv
uniform float uLayerDepthFade; // 0=main voxel world, 1=far misty voxel horizon
uniform float uReflectionPass; // 1.0 when rendering mirrored river planar reflection

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vColor;
in vec2 vFaceUv;
in float vAo;
in vec2 vMeta; // x = matType, y = emissive

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  if (uReflectionPass > 0.5 && vWorldPos.y < -0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float matType = vMeta.x;
  float emissive = vMeta.y;
  float h = max(0.0, vWorldPos.y);

  // Authentic Palace Museum 《千里江山图》 directional silk lighting
  // Warm golden sunlit top slopes vs velvety antique celadon-ink cliff shadows
  float isTerrain = 1.0 - step(0.15, matType);
  float gentleSandbar = isTerrain * smoothstep(1.65, 0.35, h);
  float ndotl = dot(N, L);
  float topBoost = smoothstep(0.5, 0.95, N.y) * 0.14;
  float sideShade = abs(N.x) * 0.09 + abs(N.z) * 0.035;
  float rawDiffuse = clamp(ndotl * 0.50 + 0.50 + topBoost - sideShade, 0.0, 1.15);
  float sandbarDiffuse = clamp(L.y * 0.50 + 0.50 + 0.11, 0.0, 1.12);
  // Gently harmonize vertical micro-step shading on flat shoreline sandbars to eliminate horizontal corduroy stripes
  float diffuse = mix(rawDiffuse, sandbarDiffuse, gentleSandbar * 0.78);

  // Ultra-fine 6x6 GPU Nano-Voxel Subdivision on terrain & foliage faces (silk-fine mineral crystal grain!)
  float isNatural = 1.0 - step(0.42, matType);
  float subDiv = mix(1.0, 6.0, isNatural * (1.0 - uLayerDepthFade));
  vec2 subUv = fract(vFaceUv * subDiv);
  vec2 subCell = floor(vFaceUv * subDiv);

  // Deterministic mineral crystal grain per ultra-nano cube
  vec3 nanoCoord = floor(vWorldPos * 42.0 + N * 0.25) + vec3(subCell, 0.0);
  float nanoHash = fract(sin(dot(nanoCoord, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  float nanoStepShade = 1.0 + (nanoHash - 0.5) * 0.13 * isNatural * (1.0 - uLayerDepthFade * 0.55);

  // Screen-space fwidth anti-aliased nano-bevel (razor crisp up close, velvety silk afar with zero moire)
  vec2 uvRate = fwidth(vFaceUv * subDiv);
  float faceFootprint = max(uvRate.x, uvRate.y);
  float bevelFade = 1.0 - smoothstep(0.16, 0.50, faceFootprint);
  vec2 edgeDist = min(subUv, 1.0 - subUv);
  float minEdge = min(edgeDist.x, edgeDist.y);
  float bevelDark = 1.0 - (1.0 - smoothstep(0.0, 0.09, minEdge)) * mix(0.11, 0.03, uLayerDepthFade) * bevelFade;
  float topRim = smoothstep(0.84, 0.99, subUv.y) * step(0.5, abs(N.x) + abs(N.z)) * 0.065 * bevelFade;

  // Authentic Wang Ximeng directional 披麻皴 (long flowing diagonal hemp-fiber ink strokes) & 斧劈皴 rock facets!
  float cliffMask = (1.0 - smoothstep(0.28, 0.84, N.y)) * isTerrain * (1.0 - uLayerDepthFade) * (1.0 - gentleSandbar * 0.88);
  float warp = snoise(vec2(vWorldPos.x * 0.36, vWorldPos.z * 0.36 + vWorldPos.y * 0.12)) * 2.1;
  // Sweeping diagonal strokes flowing downward along mountain flanks (authentic Northern Song 披麻皴 rhythm)
  float diagCoord = vWorldPos.x * 2.4 + vWorldPos.z * 1.45 - vWorldPos.y * 0.85 + warp;
  float pimaBroad = snoise(vec2(diagCoord * 1.05, vWorldPos.y * 0.36 + warp * 0.55));
  float pimaFine = snoise(vec2(diagCoord * 3.1 - vWorldPos.z * 2.2, vWorldPos.y * 0.92 + warp * 1.15));
  float pimaVein = smoothstep(0.52, 0.84, abs(pimaBroad)) * 0.24 + smoothstep(0.46, 0.84, abs(pimaFine)) * 0.18;
  float pimaShade = 1.0 - pimaVein * cliffMask;

  // Delicate crushed-mineral pigment texture integrated with aged Song silk warmth
  float silkUnderglow = (snoise(vWorldPos.xz * 4.5 + vWorldPos.y * 3.2) - 0.5) * 0.06;
  vec3 baseCol = vColor * (1.0 + silkUnderglow) * nanoStepShade * pimaShade;

  // Authentic Wang Ximeng 苔点 (crisp dark pine-ink horizontal moss-dots clustered along ridge shoulders)
  if (isTerrain > 0.5 && uLayerDepthFade < 0.5 && h > 1.5) {
    float mossZone = smoothstep(0.32, 0.72, snoise(vWorldPos.xz * 0.46 + vec2(7.3, -4.1)));
    // Elongated horizontal ink-dot clusters matching Song 胡椒点 / 横苔点
    float mossCluster = smoothstep(0.56, 0.82, snoise(vec2(vWorldPos.x * 2.8, vWorldPos.z * 4.6 + vWorldPos.y * 3.2)));
    float ridgeBias = smoothstep(0.15, 0.85, N.y) * smoothstep(1.4, 4.8, h);
    float mossDot = mossZone * mossCluster * smoothstep(0.42, 0.92, nanoHash) * (0.42 + 0.58 * ridgeBias);
    vec3 mossCol = vec3(0.012, 0.036, 0.024);
    baseCol = mix(baseCol, mossCol, mossDot * 0.66);
  }

  // Palace Museum aged-silk daylight — rich chiaroscuro separates overlapping mountain blades dramatically!
  vec3 sunWarm = mix(vec3(1.18, 1.10, 0.95), vec3(0.38, 0.50, 0.72), uNightLamp);
  vec3 shadowCool = mix(vec3(0.30, 0.26, 0.19), vec3(0.12, 0.18, 0.29), uNightLamp);
  vec3 lighting = mix(shadowCool, sunWarm, smoothstep(0.05, 0.90, diffuse));

  // Soften artificial horizontal terrace contour-ring AO on gentle terrain & grassy coves while keeping cliffs & arch razor-crisp
  float gentleTopTerrain = isTerrain * smoothstep(0.75, 0.95, N.y) * smoothstep(5.5, 0.8, h);
  float refinedAo = mix(vAo, mix(vAo, 1.0, 0.54), gentleTopTerrain);
  refinedAo = mix(refinedAo, mix(vAo, 1.0, 0.80), gentleSandbar);
  float aoCurve = pow(clamp(refinedAo, 0.36, 1.0), 1.18);
  vec3 lit = baseCol * lighting * aoCurve * bevelDark + baseCol * topRim * aoCurve * (1.0 - gentleSandbar * 0.85);

  // Authentic pine-soot ink contour (墨骨勾勒) inside deep crevices, steep rock fractures & silhouette ridge blades
  vec3 pineInk = vec3(0.018, 0.015, 0.010);
  float creviceSuppress = max(gentleTopTerrain * 0.84, gentleSandbar * 0.95);
  float underHangShadow = smoothstep(-0.12, -0.72, N.y) * isTerrain * 0.42;
  float grazingInk = pow(1.0 - abs(dot(N, V)), 2.8) * cliffMask * 0.34;
  float strokeInk = smoothstep(0.58, 0.86, abs(pimaBroad)) * cliffMask * 0.24;
  float creviceInk = clamp(
    smoothstep(0.72, 0.44, refinedAo) * 0.54 * (1.0 - uLayerDepthFade * 0.65) * (1.0 - creviceSuppress)
      + underHangShadow + grazingInk + strokeInk,
    0.0,
    0.76
  );
  lit = mix(lit, pineInk, creviceInk);

  // Subtle mineral azurite/malachite crystal sheen on sunlit upper crags (石青石绿矿物微晶光泽)
  if (matType < 0.15 && h > 2.2) {
    float glint = pow(max(0.0, dot(reflect(-L, N), V)), 18.0) * smoothstep(0.68, 0.96, nanoHash);
    lit += vec3(0.16, 0.32, 0.54) * glint * 0.24 * (1.0 - uNightLamp * 0.65);
  }

  // Gentle antique-silk patina harmonizing all mineral pigments onto the 900-year-old silk scroll without muddying cobalt
  vec3 antiqueSilkTone = mix(vec3(0.48, 0.35, 0.145), vec3(0.10, 0.16, 0.24), uNightLamp);
  lit = mix(lit, lit * vec3(1.01, 0.97, 0.91) + antiqueSilkTone * 0.025, 0.22 * (1.0 - uNightLamp * 0.6));

  // Native 3D Voxel Pigment Peel ("满青 -> 墨骨 -> 赭底 -> 石绿")
  if (uPigmentState < 0.99) {
    vec3 silkPaper = vec3(0.58, 0.46, 0.27);
    float edgeLine = (1.0 - smoothstep(0.0, 0.095, minEdge)) * 0.42 * bevelFade
      + (1.0 - aoCurve) * 0.94
      + (1.0 - abs(dot(N, V))) * 0.18;
    vec3 baimiao = mix(silkPaper * (0.86 + 0.14 * diffuse), pineInk, clamp(edgeLine, 0.0, 0.92));
    vec3 ochreTint = mix(baimiao, vec3(0.32, 0.18, 0.07) * lighting * aoCurve, clamp((1.0 - matType) * 0.68, 0.0, 0.75));
    float luma = dot(vColor, vec3(0.299, 0.587, 0.114));
    vec3 malaStage = mix(ochreTint, vec3(0.045, 0.19, 0.12) * (0.68 + luma * 1.35) * lighting * aoCurve, smoothstep(2.0, 8.5, h) * 0.82);

    vec3 peeled = baimiao;
    peeled = mix(peeled, ochreTint, smoothstep(0.0, 0.33, uPigmentState));
    peeled = mix(peeled, malaStage, smoothstep(0.33, 0.66, uPigmentState));
    peeled = mix(peeled, lit, smoothstep(0.66, 1.0, uPigmentState));
    lit = peeled;
  }

  // Authentic Song architecture windows: shaded warm cedar-lattice screens in daylight, blooming into 2100K amber candle-paper at dusk/night
  if (emissive > 0.05) {
    float isLanternCore = step(0.93, emissive);
    vec3 lanternWarm = vec3(0.98, 0.65, 0.22);
    float dayGlow = isLanternCore * 0.16;
    float nightGlow = emissive * (2.35 * smoothstep(0.08, 0.85, uNightLamp));
    lit = lit * mix(0.88, 1.0, uNightLamp) + lanternWarm * (dayGlow + nightGlow);
  }

  // Wet-silk darkening in rain mode
  float rainWet = smoothstep(0.35, 0.95, uWeatherMoisture);
  lit = mix(lit, lit * 0.84, rainWet * 0.42);

  // Authentic woven Song silk warp/weft grain
  float silkWeave = (sin(gl_FragCoord.x * 1.45) * 0.007 + sin(gl_FragCoord.y * 1.45) * 0.005);
  lit += silkWeave * (1.0 - uNightLamp * 0.6);

  // Authentic 《千里江山图》 aerial perspective & luminous golden-silk mountain-waist mist (山坳留白金雾 — orig-4!)
  float dist = length(vViewPos);
  float fogStart = mix(36.0, 22.0, uLayerDepthFade);
  float fogRate = mix(0.0115, 0.0165, uLayerDepthFade) + uWeatherMoisture * 0.012;
  float distFog = 1.0 - exp(-pow(max(0.0, dist - fogStart) * fogRate, 1.32));

  // Soft billowing golden-silk valley mist cradling the mid-mountain saddles between foreground & rear monumental peaks
  float mistWave = snoise(vec2(vWorldPos.x * 0.055 + uTime * 0.012, vWorldPos.z * 0.08)) * 0.5 + 0.5;
  float waistMist =
    smoothstep(9.2, 1.4, h) *
    smoothstep(0.1, 2.2, h) *
    smoothstep(-10.5, -21.5, vWorldPos.z) *
    (0.34 + mistWave * 0.28 + uWeatherMoisture * 0.28) *
    (1.0 - uLayerDepthFade);
  // Far horizon mountains dissolve gently at their feet into glowing golden silk while keeping crisp pale-azurite crests!
  float farFootMist = uLayerDepthFade * smoothstep(7.5, 0.5, h) * 0.78;
  float totalFog = clamp(distFog * mix(0.72, 0.76, uLayerDepthFade) + waistMist + farFootMist, 0.0, 0.92);

  vec3 warmWaistSilk = mix(uFogColor * vec3(1.10, 1.03, 0.92), uSkyTint, clamp(h / 26.0, 0.0, 0.42));
  vec3 fogTarget = mix(uFogColor, warmWaistSilk, clamp(waistMist * 1.6 + farFootMist, 0.0, 1.0));
  vec3 finalCol = mix(lit, fogTarget, totalFog);

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), 1.0);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
