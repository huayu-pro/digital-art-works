precision highp float;

uniform sampler2D uColorTex;
uniform sampler2D uDepthNormalTex;
uniform vec2 uDirection;      // (1/w, 0) for horizontal pass, (0, 1/h) for vertical pass
uniform float uFocusDepth;    // Focal plane linear depth
uniform float uFocusDeadzone; // Crisp focus band width
uniform float uApertureScale; // Scales gently with uDiveFactor
uniform float uMaxCoc;

in vec2 vUv;
out vec4 fragColor;

float computeCoC(float linearDepth) {
  float dist = abs(linearDepth - uFocusDepth);
  return clamp((dist - uFocusDeadzone) * uApertureScale, 0.0, uMaxCoc);
}

void main() {
  vec4 centerCol = texture(uColorTex, vUv);
  float centerDepth = texture(uDepthNormalTex, vUv).r;
  float centerCoc = computeCoC(centerDepth);

  // Fast exit when focal plane is crisp (zero overhead in normal browse)
  if (uApertureScale < 0.005 || centerCoc < 0.001) {
    fragColor = centerCol;
    return;
  }

  vec3 acc = centerCol.rgb;
  float wSum = 1.0;

  // 9-tap separable anti-bleeding bokeh kernel
  for (int i = -4; i <= 4; i++) {
    if (i == 0) continue;
    float fi = float(i);
    vec2 offset = uDirection * fi * centerCoc * 6.5;
    vec2 suv = clamp(vUv + offset, vec2(0.001), vec2(0.999));

    vec3 tapCol = texture(uColorTex, suv).rgb;
    float tapDepth = texture(uDepthNormalTex, suv).r;
    float tapCoc = computeCoC(tapDepth);

    float gaussW = exp(-0.5 * (fi * fi) / (2.1 * 2.1));
    // Anti-bleeding rule: forbid distant out-of-focus background pixels from bleeding across crisp foreground edges
    float antiBleed = tapDepth >= centerDepth - 0.02 ? 1.0 : smoothstep(0.0, 0.04, tapCoc);
    float w = gaussW * antiBleed;

    acc += tapCol * w;
    wSum += w;
  }

  fragColor = vec4(acc / wSum, 1.0);
}
