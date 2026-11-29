precision highp float;

#include "../common/oklab.glsl"

uniform sampler2D uAlbedoTex;
uniform vec2 uTexelSize;

in vec2 vUv;

layout(location = 0) out vec4 outDepth;
layout(location = 1) out vec4 outMask;
layout(location = 2) out vec4 outFlow;

void main() {
  vec3 cC = srgbToLinear(texture(uAlbedoTex, vUv).rgb);
  vec3 cL = srgbToLinear(texture(uAlbedoTex, vUv - vec2(uTexelSize.x, 0.0)).rgb);
  vec3 cR = srgbToLinear(texture(uAlbedoTex, vUv + vec2(uTexelSize.x, 0.0)).rgb);
  vec3 cU = srgbToLinear(texture(uAlbedoTex, vUv + vec2(0.0, uTexelSize.y)).rgb);
  vec3 cD = srgbToLinear(texture(uAlbedoTex, vUv - vec2(0.0, uTexelSize.y)).rgb);

  vec3 lab = linearToOklab(cC);
  vec3 lch = oklabToOklch(lab);

  float L = lch.x;
  float C = lch.y;
  float h = lch.z; // radians

  // Local high-frequency variance (architecture, pavilions, cross-bridge beams, tiny boats)
  float lumaC = dot(cC, vec3(0.299, 0.587, 0.114));
  float lumaL = dot(cL, vec3(0.299, 0.587, 0.114));
  float lumaR = dot(cR, vec3(0.299, 0.587, 0.114));
  float lumaU = dot(cU, vec3(0.299, 0.587, 0.114));
  float lumaD = dot(cD, vec3(0.299, 0.587, 0.114));
  float gradMag = length(vec2(lumaR - lumaL, lumaU - lumaD));
  float meanLuma = 0.25 * (lumaL + lumaR + lumaU + lumaD);
  float localVar = abs(lumaC - meanLuma) + gradMag * 0.5;

  // R: River water — smooth silk-like low chroma, warm bright tone, lower-to-mid composition band
  float silkLike = smoothstep(0.11, 0.045, C) * smoothstep(0.58, 0.72, L);
  float smoothRegion = smoothstep(0.085, 0.018, gradMag);
  float waterBand = (1.0 - smoothstep(0.50, 0.72, vUv.y)) * smoothstep(0.04, 0.11, vUv.y);
  float maskWater = clamp(silkLike * smoothRegion * waterBand * 1.35, 0.0, 1.0);

  // G: Foliage clusters — muted olive/pine green hues (OKLCh hue ~ 2.0 to 3.1 rad), mid-low lightness
  float isGreenHue = smoothstep(1.65, 2.15, h) * (1.0 - smoothstep(2.95, 3.35, h));
  float maskFoliage = clamp(isGreenHue * smoothstep(0.03, 0.10, C) * (1.0 - smoothstep(0.62, 0.78, L)) * (1.0 - maskWater), 0.0, 1.0);

  // B: Thick mineral pigment — high chroma azurite blue / malachite green (OKLCh hue ~ 2.3 to 4.4 rad)
  float isMineralHue = smoothstep(2.05, 2.55, h) * (1.0 - smoothstep(4.35, 4.85, h));
  float maskMineral = clamp(isMineralHue * smoothstep(0.055, 0.145, C) * (1.0 - maskWater), 0.0, 1.0);

  // A: Jiehua architecture, bridges, pavilions, riverboats — high frequency ochre/ink detail in mid-lower band
  float archBand = smoothstep(0.14, 0.24, vUv.y) * (1.0 - smoothstep(0.58, 0.72, vUv.y));
  float maskArch = clamp(smoothstep(0.075, 0.19, localVar) * archBand * (1.0 - maskWater * 0.65), 0.0, 1.0);

  // Continuous smooth depth estimation combining vertical perspective prior, pigment density, and darkness
  float verticalPrior = 1.0 - smoothstep(0.08, 0.92, vUv.y);
  float massDensity = clamp(maskMineral * 0.42 + maskFoliage * 0.28 + (1.0 - L) * 0.45, 0.0, 1.0);
  float mountainDepth = mix(0.22, 0.88, clamp(verticalPrior * 0.52 + massDensity * 0.48, 0.0, 1.0));
  // Far peaks in upper band sit closer to depth 0.18..0.30; near banks at bottom sit > 0.78
  float nearBankBoost = smoothstep(0.38, 0.12, vUv.y) * (1.0 - maskWater) * 0.24;
  float farPeakPull = smoothstep(0.58, 0.84, vUv.y) * 0.28;
  float depthVal = clamp(mountainDepth + nearBankBoost - farPeakPull, 0.06, 0.96);
  // Keep water level at flat baseline depth
  depthVal = mix(depthVal, 0.50, maskWater * 0.85);

  // River eastward flow vector field (encoded [0, 1] with 0.5 = zero)
  // Flow follows gentle S-curves around banks along negative X (right->left handscroll reading) or gentle eastward current
  float bankGradX = (lumaR - lumaL);
  float bankGradY = (lumaU - lumaD);
  vec2 flow = normalize(vec2(0.86 + bankGradY * 0.35, -bankGradX * 0.35 + sin(vUv.x * 28.0) * 0.12));
  vec2 flowEncoded = flow * 0.5 + 0.5;

  outDepth = vec4(depthVal, depthVal, depthVal, 1.0);
  outMask = vec4(maskWater, maskFoliage, maskMineral, maskArch);
  outFlow = vec4(flowEncoded, maskWater, 1.0);
}
