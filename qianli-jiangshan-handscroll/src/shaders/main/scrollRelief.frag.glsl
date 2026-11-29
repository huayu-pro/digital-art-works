precision highp float;

#include "../common/oklab.glsl"
#include "../common/noise.glsl"
#include "../water/waterComposite.frag.glsl"

uniform sampler2D uAlbedoTex;
uniform sampler2D uDepthTex;
uniform sampler2D uMaskTex;
uniform sampler2D uFlowTex;
uniform sampler2D uWaveHeight;
uniform sampler2D uFluidVel;
uniform vec3 uSunDir;
uniform vec2 uWindDelayZ3;
uniform float uTime;
uniform float uWeatherMoisture;
uniform float uNightLamp;
uniform float uPomSteps; // 8.0 on GPU, 3.0 on software WebGL
uniform vec4 uWaterfalls[2]; // xy = (u,v), z = radius
uniform vec4 uBoats[5];      // xy = (u,v), z = radius

in vec2 vUv;
in vec2 vScrollUV;
in float vReliefHeight;
in float vCurlShade;
in vec3 vViewPos;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec2 baseUV = vScrollUV;
  vec4 baseMask = texture(uMaskTex, baseUV);

  // Tangent-space 8-step Parallax Occlusion Mapping + 3-step binary refinement
  // Strictly attenuate POM to 0.2x on Jiehua architecture/bridges (mask.a) & 0.0 on water (mask.r)
  float waterLock = 1.0 - smoothstep(0.15, 0.42, baseMask.r);
  float pomScale = mix(0.0036, 0.0008, smoothstep(0.3, 0.7, baseMask.a)) * waterLock;

  vec3 viewDir = normalize(-vViewPos);
  vec2 parallaxDir = (viewDir.xy / max(viewDir.z, 0.35)) * vec2(0.10, 1.0) * pomScale;

  int steps = int(max(2.0, uPomSteps));
  float layerStep = 1.0 / float(steps);
  float currLayer = 0.0;
  vec2 deltaUV = parallaxDir * layerStep;
  vec2 currUV = baseUV;
  float currDepth = 1.0 - texture(uDepthTex, currUV).r;

  for (int i = 0; i < 8; i++) {
    if (i >= steps) break;
    if (currLayer >= currDepth) break;
    currUV -= deltaUV;
    currDepth = 1.0 - texture(uDepthTex, clamp(currUV, vec2(0.001), vec2(0.999))).r;
    currLayer += layerStep;
  }

  // 3-step binary refinement eliminates stepping artifacts
  vec2 stepHalf = deltaUV * 0.5;
  float layerHalf = layerStep * 0.5;
  for (int b = 0; b < 3; b++) {
    float sampledD = 1.0 - texture(uDepthTex, clamp(currUV, vec2(0.001), vec2(0.999))).r;
    float dirSign = currLayer > sampledD ? 1.0 : -1.0;
    currUV += stepHalf * dirSign;
    currLayer -= layerHalf * dirSign;
    stepHalf *= 0.5;
    layerHalf *= 0.5;
  }

  vec2 uv = clamp(currUV, vec2(0.001), vec2(0.999));
  vec4 mask = texture(uMaskTex, uv);

  // 100% In-Situ Life on original pixels:
  // 1) Original foliage gentle wind sway (strictly <= 1.2px equivalent, zero mountain/bridge distortion)
  float rigidShield = (1.0 - mask.r) * (1.0 - mask.a);
  float foliageSway = mask.g * rigidShield * 0.00024 * (0.45 + length(uWindDelayZ3) * 1.8)
    * sin(uTime * 1.65 + uv.x * 240.0 + uv.y * 42.0);
  vec2 lifeUV = vec2(clamp(uv.x + foliageSway, 0.001, 0.999), uv.y);

  // 2) Original cliff waterfall vertical dual-phase pixel flow strictly inside authentic waterfall anchors
  float wfMask = 0.0;
  for (int w = 0; w < 2; w++) {
    vec2 d = (lifeUV - uWaterfalls[w].xy) * vec2(2.6, 0.68);
    float r = max(uWaterfalls[w].z, 0.005);
    wfMask = max(wfMask, exp(-dot(d, d) / (r * r)));
  }
  float wfPhase0 = fract(uTime * 0.42);
  float wfPhase1 = fract(uTime * 0.42 + 0.5);
  float wfBlend = abs(2.0 * wfPhase0 - 1.0);
  vec3 wfCol0 = srgbToLinear(texture(uAlbedoTex, clamp(lifeUV + vec2(0.0, wfPhase0 * 0.022), vec2(0.001), vec2(0.999))).rgb);
  vec3 wfCol1 = srgbToLinear(texture(uAlbedoTex, clamp(lifeUV + vec2(0.0, wfPhase1 * 0.022), vec2(0.001), vec2(0.999))).rgb);
  vec3 wfLinear = mix(wfCol0, wfCol1, wfBlend);

  // 3) Original lone river boats gentle vertical buoyancy bobbing (0.5 - 1.0px) synchronized to wave height
  float boatBob = 0.0;
  float localWave = texture(uWaveHeight, vUv).r;
  for (int b = 0; b < 5; b++) {
    vec2 d = (lifeUV - uBoats[b].xy) * vec2(2.8, 1.1);
    float r = max(uBoats[b].z, 0.005);
    float bm = exp(-dot(d, d) / (r * r));
    boatBob += bm * (sin(uTime * 1.4 + float(b) * 1.7) * 0.0011 + localWave * 0.0022);
  }
  vec2 sampledUV = vec2(lifeUV.x, clamp(lifeUV.y - boatBob, 0.001, 0.999));

  vec3 albedoLinear = srgbToLinear(texture(uAlbedoTex, sampledUV).rgb);
  albedoLinear = mix(albedoLinear, wfLinear, clamp(wfMask * 0.72, 0.0, 0.72));

  // Reconstruct 3D mountain relief normal & valley concave AO (capped <= 11% after Song calibration)
  vec2 eps = vec2(0.0005, 0.0038);
  float dC = texture(uDepthTex, sampledUV).r;
  float dL = texture(uDepthTex, clamp(sampledUV - vec2(eps.x, 0.0), vec2(0.001), vec2(0.999))).r;
  float dR = texture(uDepthTex, clamp(sampledUV + vec2(eps.x, 0.0), vec2(0.001), vec2(0.999))).r;
  float dD = texture(uDepthTex, clamp(sampledUV - vec2(0.0, eps.y), vec2(0.001), vec2(0.999))).r;
  float dU = texture(uDepthTex, clamp(sampledUV + vec2(0.0, eps.y), vec2(0.001), vec2(0.999))).r;

  vec3 reliefNormal = normalize(vec3((dL - dR) * 2.1 * waterLock, (dD - dU) * 1.8 * waterLock, 1.0));
  float avgNeighbors = 0.25 * (dL + dR + dD + dU);
  float concavity = clamp((avgNeighbors - dC) * 4.5, 0.0, 1.0);
  float valleyAO = 1.0 - concavity * 0.11 * waterLock;

  // Subtle Northern Song yin-yang slope shading along sun direction
  float ndl = dot(reliefNormal, normalize(uSunDir));
  float slopeLight = mix(0.93, 1.07, clamp(ndl * 0.5 + 0.5, 0.0, 1.0));
  albedoLinear *= slopeLight * valleyAO * vCurlShade;

  // Apply physically accurate river water optical composite (Dual-Phase flow, inverted peak reflection, caustics)
  albedoLinear = evaluateRiverWaterOptical(
    uAlbedoTex,
    uMaskTex,
    uFlowTex,
    uWaveHeight,
    uFluidVel,
    sampledUV,
    vUv,
    albedoLinear,
    uSunDir,
    uTime,
    uWeatherMoisture,
    uNightLamp
  );

  // Subtle top/bottom feathering into boundless Song silk
  float topFeather = 1.0 - smoothstep(0.955, 0.996, vUv.y);
  float botFeather = smoothstep(0.004, 0.036, vUv.y);
  float scrollAlpha = topFeather * botFeather;

  outColor = vec4(albedoLinear, scrollAlpha);
  // MRT slot 1: R = linear depth (0..1), GBA = relief normal encoded [0..1]
  float linearDepth = clamp((-vViewPos.z) / 10.0, 0.0, 1.0);
  outDepthNormal = vec4(linearDepth, reliefNormal * 0.5 + 0.5);
}
