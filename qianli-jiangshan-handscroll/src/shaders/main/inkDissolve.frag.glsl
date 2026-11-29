precision highp float;

#include "../common/noise.glsl"

uniform sampler2D uIntroTex;
uniform sampler2D uSceneTex;
uniform float uDissolve; // 0 = full intro silk, 1 = full living scroll
uniform float uTime;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec4 introCol = texture(uIntroTex, vUv);
  vec4 sceneCol = texture(uSceneTex, vUv);

  // 3-octave domain-warped FBM ink dissolve
  float n = domainWarpedFbm3(vUv * vec2(3.6, 2.4) + vec2(uTime * 0.03, 0.0));
  // Bias dissolve to open gracefully from center-right where the seal rests
  float radialBias = length((vUv - vec2(0.55, 0.48)) * vec2(1.2, 1.0)) * 0.32;
  float field = clamp(n * 0.72 + radialBias, 0.0, 1.0);

  float d = uDissolve * 1.24 - 0.12;
  float revealMask = 1.0 - smoothstep(d - 0.14, d + 0.08, field);
  // Subtle pine-soot wet ink frontier along the dissolve boundary
  float inkEdge = exp(-pow((field - d) / 0.045, 2.0)) * 0.18 * smoothstep(0.0, 0.12, uDissolve) * (1.0 - smoothstep(0.86, 1.0, uDissolve));

  vec3 mixed = mix(introCol.rgb, sceneCol.rgb, revealMask);
  mixed = mix(mixed, vec3(0.16, 0.15, 0.13), inkEdge);

  fragColor = vec4(mixed, 1.0);
}
