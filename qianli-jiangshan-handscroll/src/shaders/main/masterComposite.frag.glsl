precision highp float;

#include "../common/oklab.glsl"
#include "../common/noise.glsl"
#include "../common/kubelkaMunk.glsl"
#include "../common/silkSSS.glsl"
#include "../common/blueNoise.glsl"

uniform sampler2D uSceneTex;      // HDR linear Six-Plane rendered scene
uniform sampler2D uDepthNormalTex;// MRT slot 1: R = linear depth, GBA = relief normal
uniform sampler2D uMaskTex;       // Original painting 4-channel semantic mask
uniform sampler2D uDepthTex;      // Original painting continuous depth
uniform sampler2D uTensorTex;     // 2x2 Structure Tensor (RG=tangent, B=coherence, A=gradMag)
uniform sampler2D uLicInkTex;     // Flow-Aligned LIC + directional DoG ink bone
uniform sampler2D uMistField;     // BFECC fluid mist field
uniform sampler2D uInkField;      // BFECC fluid ink field (brush reveal + calligraphy smoke)

uniform vec2 uScrollUvWindow;
uniform vec2 uResolution;
uniform float uTime;
uniform float uTimeOfDay;
uniform vec3 uSunDir;
uniform vec3 uOklabShift;         // (deltaL, deltaA, deltaB)
uniform float uCloudContrast;
uniform float uTyndallStrength;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uPigmentState;      // 0=ink bone, 0.33=ochre, 0.66=malachite, 1.0=full mineral
uniform float uWashWaveFront;     // 0..1 fluid wash-front sweep across scroll
uniform float uBrushPeelActive;   // 1.0 when "见骨" brush wash-away corridor is active
uniform float uEntropy;           // 0..1 viewer kinetic entropy (Three Realms of Seeing Mountains)
uniform float uStillnessFactor;   // 0..1 Wuwei stillness clarity boost
uniform float uDiveFactor;        // 0..1 Mustard-Seed micro-dive depth
uniform vec4 uMountainPulse;      // xy = scrollUV, z = age (0..2.8s), w = active (0..1)
uniform vec4 uHearths[5];         // xy = (u,v), z = radius
uniform float uIs3DWorld;         // 1.0 when rendering genuine Three.js 3D world, 0.0 for custom 2D scroll

in vec2 vUv;
out vec4 fragColor;

// Midtone-faithful Northern Song archival tone curve (preserves deep ink-bone & rich mineral azurite/malachite without lifting shadows)
vec3 songFilmicToneMap(vec3 x) {
  vec3 a = max(vec3(0.0), x);
  // Linear 1:1 through shadows & midtones, gentle museum highlight shoulder above 0.78
  vec3 shoulder = (a * (1.0 + 0.12 * a)) / (1.0 + 0.18 * a);
  return clamp(mix(a, shoulder, smoothstep(0.45, 1.35, a)), 0.0, 1.0);
}

void main() {
  vec2 scrollUV = vec2(mix(uScrollUvWindow.x, uScrollUvWindow.y, vUv.x), vUv.y);
  vec3 sceneLin = texture(uSceneTex, vUv).rgb;
  vec4 depthNormal = texture(uDepthNormalTex, vUv);
  vec4 tensor = texture(uTensorTex, vUv);
  vec4 licInk = texture(uLicInkTex, vUv);

  float fluidMist = texture(uMistField, vUv).r;
  float fluidInk = texture(uInkField, vUv).r;
  float rainWet = smoothstep(0.38, 0.95, uWeatherMoisture);

  vec3 litLin = sceneLin;

  if (uIs3DWorld > 0.5) {
    // Native Three.js 3D Hand-Painted World Path: preserve authentic 3D lighting, reflections & circadian sky
    // Layer interactive "见骨" brush ink-bone corridor using Flow-Aligned LIC over 3D scene
    vec3 silkPaperLin = mix(vec3(0.658, 0.552, 0.361), vec3(0.14, 0.19, 0.26), uNightLamp);
    vec3 inkSootLin = vec3(0.032, 0.030, 0.026);
    vec3 inkBoneLin = mix(inkSootLin, silkPaperLin, licInk.r);
    float brushPeel = clamp(fluidInk * 1.45 * uBrushPeelActive, 0.0, 1.0);
    litLin = mix(litLin, inkBoneLin, brushPeel);

    // Click-mountain ink-vein brushwork pulse along Structure Tensor tangent
    if (uMountainPulse.w > 0.01) {
      vec2 dp = (scrollUV - uMountainPulse.xy) * vec2(8.0, 1.0);
      float dist = length(dp);
      float ringPos = uMountainPulse.z * 0.16;
      float ringEnv = exp(-pow((dist - ringPos) / 0.045, 2.0)) * (1.0 - smoothstep(1.8, 2.8, uMountainPulse.z));
      float strokeAlign = tensor.b * (0.45 + 0.55 * abs(dot(tensor.rg, normalize(dp + vec2(1e-5, 0.0)))));
      float vein = ringEnv * strokeAlign * uMountainPulse.w * 0.34;
      litLin = mixKubelkaMunk(litLin, vec3(0.08, 0.17, 0.20), vein);
    }

    // Subtle BFECC interactive mist & brushed calligraphy ink smoke
    vec3 mistTone = mix(vec3(0.72, 0.65, 0.50), vec3(0.20, 0.27, 0.36), uNightLamp);
    float clampedMist = tanh(fluidMist * 0.58) * 0.28;
    litLin = mix(litLin, mistTone, clampedMist);

    float clampedInk = tanh(fluidInk * 0.72) * 0.24 * (1.0 - uBrushPeelActive * 0.65);
    litLin = mixKubelkaMunk(litLin, vec3(0.06, 0.06, 0.055), clampedInk);
  } else {
    // Custom 2D local-scroll remounting path (Round 3 "换卷")
    vec4 mask = texture(uMaskTex, scrollUV);
    float origDepth = texture(uDepthTex, scrollUV).r;

    vec3 labBase = linearToOklab(sceneLin);
    vec3 lchBase = oklabToOklch(labBase);
    vec3 silkPaperLin = vec3(0.658, 0.552, 0.361);
    vec3 inkSootLin = vec3(0.055, 0.052, 0.047);
    vec3 inkBoneLin = mix(inkSootLin, silkPaperLin, licInk.r);
    vec3 ochreStage = mixKubelkaMunk(inkBoneLin, vec3(0.56, 0.39, 0.21), clamp((1.0 - licInk.r) * 0.72 + (1.0 - mask.r) * 0.22, 0.0, 0.82));
    vec3 malachiteLch = vec3(lchBase.x, lchBase.y * 0.68, mix(lchBase.z, 2.35, 0.45 * mask.b));
    vec3 malachiteStage = mix(ochreStage, oklabToLinear(oklchToOklab(malachiteLch)), smoothstep(0.1, 0.85, mask.g + mask.b));

    float brushPeel = clamp(fluidInk * 1.45 * uBrushPeelActive, 0.0, 1.0);
    float entropyRetreat = uEntropy * 0.16 * (1.0 - uStillnessFactor);
    float effPigment = clamp(uPigmentState * (1.0 - brushPeel) - entropyRetreat, 0.0, 1.0);

    vec3 peeledLin = inkBoneLin;
    peeledLin = mix(peeledLin, ochreStage, smoothstep(0.0, 0.33, effPigment));
    peeledLin = mix(peeledLin, malachiteStage, smoothstep(0.33, 0.66, effPigment));
    peeledLin = mix(peeledLin, sceneLin, smoothstep(0.66, 1.0, effPigment));

    vec3 surfNormal = normalize(depthNormal.gba * 2.0 - 1.0);
    vec3 silkMicroN = computeSilkMicroNormal(scrollUV, 1.0 + uDiveFactor * 1.4);
    vec3 finalNormal = normalize(vec3(surfNormal.xy + silkMicroN.xy * 0.32, surfNormal.z));
    vec3 viewDir = vec3(0.0, 0.12, 0.99);
    peeledLin *= (1.0 + dot(finalNormal, normalize(uSunDir)) * 0.04);
    peeledLin += computeSilkSSS(uSunDir, viewDir, mask, uWeatherMoisture) * (1.0 - uNightLamp * 0.85);
    peeledLin += computeMineralMicroGlint(scrollUV, finalNormal, uSunDir, viewDir, mask.b, uWeatherMoisture) * (1.0 - uNightLamp * 0.72);

    vec3 lab = linearToOklab(peeledLin);
    lab.x = clamp(lab.x + uOklabShift.x + uStillnessFactor * 0.016 * mask.b, 0.06, 0.96);
    lab.y += uOklabShift.y;
    lab.z += uOklabShift.z;
    float farFactor = smoothstep(0.46, 0.18, origDepth) * (0.28 + uWeatherMoisture * 0.45);
    vec3 mistShiftLab = vec3(mix(0.76, 0.38, uNightLamp), -0.008, mix(0.012, -0.035, uNightLamp));
    lab = mix(lab, mistShiftLab, clamp(farFactor * 0.28, 0.0, 0.32));
    litLin = oklabToLinear(lab);

    litLin = mix(litLin, pow(max(litLin, vec3(0.0)), vec3(1.12)) * 0.92, rainWet * 0.52);
    vec3 mistTone = mix(vec3(0.72, 0.67, 0.56), vec3(0.24, 0.30, 0.38), uNightLamp);
    litLin = mix(litLin, mistTone, tanh(fluidMist * 0.68) * 0.34);
    litLin = mixKubelkaMunk(litLin, vec3(0.08, 0.08, 0.075), tanh(fluidInk * 0.75) * 0.28 * (1.0 - uBrushPeelActive * 0.6));
  }

  // Mustard-Seed Dive subtle warm silk vignette (<= 14%)
  float vigDist = length((vUv - vec2(0.5)) * vec2(1.25, 1.0));
  float diveVignette = 1.0 - smoothstep(0.32, 0.92, vigDist) * uDiveFactor * 0.14;
  litLin *= diveVignette;

  // Fine rain subtle silk veil streaks when moisture > 0.55 (restrained Song mist-rain)
  if (rainWet > 0.05) {
    float slantX = vUv.x * 165.0 + vUv.y * 28.0;
    float streak = pow(max(0.0, snoise(vec2(slantX, vUv.y * 14.0 + uTime * 3.8))), 6.0);
    litLin += vec3(0.62, 0.64, 0.60) * streak * rainWet * 0.052 * (1.0 - uNightLamp * 0.5);
  }

  // Subtle aged-silk top/bottom feathering (3.2% top sky, 2.8% bottom earth)
  vec3 silkEdgeLin = mix(
    oklabToLinear(vec3(clamp(0.818 + uOklabShift.x, 0.34, 0.92), 0.008 + uOklabShift.y, 0.046 + uOklabShift.z)),
    vec3(0.08, 0.12, 0.18),
    uNightLamp
  );
  float topFeather = smoothstep(0.0, 0.032, 1.0 - vUv.y);
  float botFeather = smoothstep(0.0, 0.028, vUv.y);
  litLin = mix(silkEdgeLin, litLin, topFeather * botFeather);

  // Archival Song tone mapping + linear->sRGB + IGN Blue-Noise Dither
  vec3 graded = songFilmicToneMap(litLin * 1.02);
  vec3 srgb = linearToSrgb(graded);
  srgb = applyBlueNoiseDither(srgb, gl_FragCoord.xy);

  fragColor = vec4(srgb, 1.0);
}
