precision highp float;

uniform sampler2D uSourceTex;
uniform sampler2D uTensorTex;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

float lumaAt(vec2 uv) {
  vec3 c = texture(uSourceTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec4 tensor = texture(uTensorTex, vUv);
  vec2 tangent = tensor.rg;
  float coherence = tensor.b;
  vec2 normalDir = vec2(-tangent.y, tangent.x);

  // 10-step bidirectional Flow-Aligned Line Integral Convolution along brushstroke tangent
  vec2 posF = vUv;
  vec2 posB = vUv;
  float licAcc = lumaAt(vUv);
  float wSum = 1.0;
  vec2 stepScale = uTexelSize * 1.45;

  for (int i = 1; i <= 5; i++) {
    vec2 tF = texture(uTensorTex, clamp(posF, vec2(0.001), vec2(0.999))).rg;
    vec2 tB = texture(uTensorTex, clamp(posB, vec2(0.001), vec2(0.999))).rg;
    // Keep tangent orientation consistent with center tangent
    tF *= sign(dot(tF, tangent) + 1e-4);
    tB *= sign(dot(tB, tangent) + 1e-4);

    posF += tF * stepScale;
    posB -= tB * stepScale;

    float w = exp(-float(i * i) * 0.12);
    licAcc += (lumaAt(posF) + lumaAt(posB)) * w;
    wSum += 2.0 * w;
  }

  float licSmooth = licAcc / wSum;

  // Directional Difference-of-Gaussians (DoG) perpendicular to brushstroke tangent for crisp ink outlines
  float gNarrow = 0.0;
  float gWide = 0.0;
  float wN = 0.0;
  float wW = 0.0;

  for (int k = -3; k <= 3; k++) {
    float fk = float(k);
    float l = lumaAt(vUv + normalDir * fk * uTexelSize * 1.25);
    float wn = exp(-0.5 * (fk * fk) / (0.85 * 0.85));
    float ww = exp(-0.5 * (fk * fk) / (2.15 * 2.15));
    gNarrow += l * wn;
    gWide += l * ww;
    wN += wn;
    wW += ww;
  }

  float dog = (gNarrow / wN) - 0.96 * (gWide / wW);
  float inkLine = 1.0 - smoothstep(-0.022, 0.012, dog);
  float washTone = smoothstep(0.15, 0.88, licSmooth);

  // R = baimiao ink bone luma (1 = silk, 0 = pine soot ink), G = line strength, B = coherence
  float inkBone = clamp(mix(washTone, washTone * (1.0 - inkLine * 0.72), 0.55 + coherence * 0.45), 0.08, 0.98);
  fragColor = vec4(inkBone, inkLine * coherence, coherence, 1.0);
}
