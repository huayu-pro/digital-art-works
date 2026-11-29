precision highp float;

#include "../common/noise.glsl"

uniform sampler2D uGlyphTex;
uniform sampler2D uFluidVel;
uniform float uReveal;    // 0..1 capillary ink bleed reveal
uniform float uOpacity;
uniform float uNightMode;
uniform vec2 uResolution;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 screenUV = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  vec2 fluidShift = texture(uFluidVel, screenUV).xy * 0.00018;

  // Sample calligraphy glyph alpha with subtle water-ink fluid ripple
  float glyphCore = texture(uGlyphTex, clamp(vUv - fluidShift, vec2(0.0), vec2(1.0))).a;

  // Anisotropic Song silk fiber noise: vertical warp bleeds slightly faster than horizontal weft
  float silkFiber = snoise(vUv * vec2(180.0, 72.0)) * 0.5 + 0.5;
  float bleedMask = smoothstep(1.0 - uReveal * 1.18, 1.0 - uReveal * 0.82, glyphCore * 0.72 + silkFiber * 0.38);

  float alpha = glyphCore * bleedMask * uOpacity;
  if (alpha < 0.01) discard;

  vec3 dayInk = vec3(0.145, 0.132, 0.112);
  vec3 nightInk = vec3(0.91, 0.87, 0.78);
  vec3 inkCol = mix(dayInk, nightInk, uNightMode);
  fragColor = vec4(inkCol, alpha);
}
