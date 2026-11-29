precision highp float;

#include "../common/oklab.glsl"
#include "./edgeInpaint.frag.glsl"

uniform sampler2D uAlbedoTex;
uniform sampler2D uDepthTex;
uniform sampler2D uMaskTex;
uniform int uLayerKind; // 0 = Z0 Sky Dome, 1 = Z1 Far Mountains, 4 = Z4 Near Bank
uniform vec2 uWindDelay; // Delayed cross-depth wind wave vector
uniform float uTime;
uniform float uAlphaScale;
uniform vec2 uScrollUvWindow; // x = left u, y = right u

in vec2 vUv;
in float vScrollU;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec2 scrollUV = vec2(clamp(vScrollU, 0.001, 0.999), vUv.y);

  // Z0: Far Sky Dome sampled from original painting top 4-pixel authentic aged silk average
  if (uLayerKind == 0) {
    vec3 topA = texture(uAlbedoTex, vec2(scrollUV.x, 0.985)).rgb;
    vec3 topB = texture(uAlbedoTex, vec2(scrollUV.x, 0.965)).rgb;
    vec3 silkTop = mix(vec3(0.831, 0.769, 0.635), 0.5 * (topA + topB), 0.65);
    float domeGrad = smoothstep(0.0, 1.0, vUv.y);
    vec3 skyCol = mix(silkTop * 0.97, silkTop * 1.02, domeGrad);
    fragColor = vec4(srgbToLinear(skyCol), 1.0);
    outDepthNormal = vec4(0.5, 0.5, 1.0, 0.05);
    return;
  }

  float depth = texture(uDepthTex, scrollUV).r;
  vec4 mask = texture(uMaskTex, scrollUV);

  // Asymmetric top/bottom silk feathering (10% top sky margin, 7% bottom earth margin)
  float topFeather = 1.0 - smoothstep(0.88, 0.98, vUv.y);
  float botFeather = smoothstep(0.02, 0.09, vUv.y);
  float edgeFeather = topFeather * botFeather;

  // Z1: Far distant blue-green peaks (depth < 0.36 soft slice + 8-direction inpaint)
  if (uLayerKind == 1) {
    float farSlice = smoothstep(0.39, 0.24, depth) * smoothstep(0.32, 0.50, vUv.y);
    vec3 col = sampleInpaintedLayer(uAlbedoTex, uDepthTex, scrollUV, 0.36, vec2(0.0005, 0.0028));
    // Gentle atmospheric depth tint in linear space
    vec3 lin = srgbToLinear(col);
    vec3 silkLin = vec3(0.658, 0.552, 0.361);
    lin = mix(lin, silkLin, 0.14);
    float alpha = farSlice * edgeFeather * uAlphaScale;
    if (alpha < 0.01) discard;
    fragColor = vec4(lin, alpha);
    outDepthNormal = vec4(0.5, 0.5, 1.0, 0.22);
    return;
  }

  // Z4: Authentic original near-bank slopes & pines (strictly lower band uv.y < 0.38 & depth > 0.74, never slicing central pavilions)
  float sway = sin(uTime * 1.35 + scrollUV.x * 160.0) * 0.00035 * (0.4 + length(uWindDelay) * 2.2) * mask.g;
  vec2 nearUV = vec2(clamp(scrollUV.x + sway, 0.001, 0.999), scrollUV.y);
  float nearDepth = texture(uDepthTex, nearUV).r;
  vec4 nearMask = texture(uMaskTex, nearUV);

  float nearSlice = smoothstep(0.70, 0.82, nearDepth)
    * (1.0 - smoothstep(0.24, 0.38, vUv.y))
    * (1.0 - smoothstep(0.25, 0.55, nearMask.r))
    * (1.0 - smoothstep(0.45, 0.75, nearMask.a));

  vec3 nearCol = srgbToLinear(texture(uAlbedoTex, nearUV).rgb);
  float alpha = nearSlice * botFeather * uAlphaScale;
  if (alpha < 0.01) discard;
  fragColor = vec4(nearCol, alpha);
  outDepthNormal = vec4(0.5, 0.5, 1.0, 0.85);
}
