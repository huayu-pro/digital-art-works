precision highp float;

uniform sampler2D uSourceTex;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

float sampleLuma(vec2 uv) {
  vec3 c = texture(uSourceTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  // 3x3 Gaussian-smoothed local structure tensor [Jxx, Jxy; Jxy, Jyy]
  float Jxx = 0.0;
  float Jxy = 0.0;
  float Jyy = 0.0;
  float wTotal = 0.0;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 offset = vec2(float(dx), float(dy)) * uTexelSize * 1.5;
      vec2 p = vUv + offset;
      float w = exp(-0.5 * float(dx * dx + dy * dy));

      // Sobel partial derivatives at sample point p
      float tl = sampleLuma(p + vec2(-uTexelSize.x,  uTexelSize.y));
      float tc = sampleLuma(p + vec2( 0.0,           uTexelSize.y));
      float tr = sampleLuma(p + vec2( uTexelSize.x,  uTexelSize.y));
      float ml = sampleLuma(p + vec2(-uTexelSize.x,  0.0));
      float mr = sampleLuma(p + vec2( uTexelSize.x,  0.0));
      float bl = sampleLuma(p + vec2(-uTexelSize.x, -uTexelSize.y));
      float bc = sampleLuma(p + vec2( 0.0,          -uTexelSize.y));
      float br = sampleLuma(p + vec2( uTexelSize.x, -uTexelSize.y));

      float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
      float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);

      Jxx += gx * gx * w;
      Jxy += gx * gy * w;
      Jyy += gy * gy * w;
      wTotal += w;
    }
  }

  Jxx /= wTotal;
  Jxy /= wTotal;
  Jyy /= wTotal;

  float trace = Jxx + Jyy;
  float detTerm = sqrt(max(0.0, (Jxx - Jyy) * (Jxx - Jyy) + 4.0 * Jxy * Jxy));
  float lambda1 = 0.5 * (trace + detTerm);
  float lambda2 = 0.5 * (trace - detTerm);
  float coherence = (lambda1 - lambda2) / (lambda1 + lambda2 + 1e-4);

  // Eigenvector perpendicular to gradient = Wang Ximeng pima-cun / fupi-cun brushwork tangent
  vec2 rawTan = vec2(-Jxy, Jxx - lambda1);
  float tanLen = length(rawTan);
  vec2 tangent = tanLen > 1e-5 ? (rawTan / tanLen) : vec2(1.0, 0.0);
  float gradMag = sqrt(max(trace, 0.0));

  fragColor = vec4(tangent, clamp(coherence, 0.0, 1.0), clamp(gradMag * 2.2, 0.0, 1.0));
}
