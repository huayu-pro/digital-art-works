precision highp float;

uniform sampler2D uVelocityTex;
uniform sampler2D uSourceTex;
uniform sampler2D uForwardTex;
uniform vec2 uTexelSize;
uniform float uDt;
uniform float uDissipation;
uniform float uStage; // 0 = forward semi-Lagrangian, 1 = BFECC backward+clamp

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 vel = texture(uVelocityTex, vUv).xy;
  vec2 backUV = clamp(vUv - uDt * vel * uTexelSize, vec2(0.001), vec2(0.999));

  if (uStage < 0.5) {
    // Stage 0: Forward semi-Lagrangian advection
    fragColor = texture(uSourceTex, backUV) * uDissipation;
    return;
  }

  // Stage 1: BFECC 2nd-order error compensation + 4-neighbor Min/Max anti-ringing clamp
  vec2 fwdUV = clamp(vUv + uDt * vel * uTexelSize, vec2(0.001), vec2(0.999));
  vec4 phiOrig = texture(uSourceTex, vUv);
  vec4 phiBackFromFwd = texture(uForwardTex, fwdUV);
  vec4 phiCorr = phiOrig + 0.5 * (phiOrig - phiBackFromFwd);

  // Sample 4 bilinear source neighbors around backUV for strict monotonicity clamp
  vec2 st = backUV / uTexelSize - 0.5;
  vec2 iuv = floor(st);
  vec2 baseUv = (iuv + 0.5) * uTexelSize;
  vec4 s00 = texture(uSourceTex, clamp(baseUv, vec2(0.001), vec2(0.999)));
  vec4 s10 = texture(uSourceTex, clamp(baseUv + vec2(uTexelSize.x, 0.0), vec2(0.001), vec2(0.999)));
  vec4 s01 = texture(uSourceTex, clamp(baseUv + vec2(0.0, uTexelSize.y), vec2(0.001), vec2(0.999)));
  vec4 s11 = texture(uSourceTex, clamp(baseUv + uTexelSize, vec2(0.001), vec2(0.999)));

  vec4 phiMin = min(min(s00, s10), min(s01, s11));
  vec4 phiMax = max(max(s00, s10), max(s01, s11));

  vec4 advectedFwd = texture(uForwardTex, vUv);
  // Blend BFECC corrected value into forward advected result clamped to local extrema
  vec4 combined = mix(advectedFwd, phiCorr, 0.55);
  vec4 finalVal = clamp(combined, phiMin, phiMax) * uDissipation;
  fragColor = finalVal;
}
