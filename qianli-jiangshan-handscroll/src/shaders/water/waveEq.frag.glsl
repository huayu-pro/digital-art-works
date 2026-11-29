precision highp float;

uniform sampler2D uWavePrev;
uniform sampler2D uMaskTex;
uniform vec2 uTexelSize;
uniform vec2 uScrollWindow;
uniform float uScrollDeltaU;
uniform int uImpulseCount;
uniform vec4 uImpulses[16]; // xy = screenUV, z = radius, w = amplitude

in vec2 vUv;
out vec4 fragColor;

float sampleWaterMask(vec2 screenUv) {
  vec2 scrollUv = vec2(mix(uScrollWindow.x, uScrollWindow.y, clamp(screenUv.x, 0.0, 1.0)), clamp(screenUv.y, 0.0, 1.0));
  return smoothstep(0.18, 0.35, texture(uMaskTex, scrollUv).r);
}

void main() {
  // Compensate scroll panning so active ripples stay anchored to real river coordinates
  vec2 advUv = vec2(vUv.x + uScrollDeltaU, vUv.y);
  float inBounds = step(0.0, advUv.x) * step(advUv.x, 1.0);
  vec2 prevState = texture(uWavePrev, clamp(advUv, vec2(0.001), vec2(0.999))).rg * inBounds;
  float hC = prevState.r;
  float hPrev = prevState.g;

  float isWater = sampleWaterMask(vUv);
  float isWaterL = sampleWaterMask(vUv - vec2(uTexelSize.x, 0.0));
  float isWaterR = sampleWaterMask(vUv + vec2(uTexelSize.x, 0.0));
  float isWaterU = sampleWaterMask(vUv + vec2(0.0, uTexelSize.y));
  float isWaterD = sampleWaterMask(vUv - vec2(0.0, uTexelSize.y));

  // Physical Neumann hard reflection walls along original riverbanks, shoals, and cross-bridge piers
  float hL = mix(hC, texture(uWavePrev, clamp(advUv - vec2(uTexelSize.x, 0.0), vec2(0.001), vec2(0.999))).r * inBounds, isWaterL);
  float hR = mix(hC, texture(uWavePrev, clamp(advUv + vec2(uTexelSize.x, 0.0), vec2(0.001), vec2(0.999))).r * inBounds, isWaterR);
  float hU = mix(hC, texture(uWavePrev, clamp(advUv + vec2(0.0, uTexelSize.y), vec2(0.001), vec2(0.999))).r * inBounds, isWaterU);
  float hD = mix(hC, texture(uWavePrev, clamp(advUv - vec2(0.0, uTexelSize.y), vec2(0.001), vec2(0.999))).r * inBounds, isWaterD);

  float laplacian = (hL + hR + hU + hD) - 4.0 * hC;
  // c^2 = 0.21 strictly satisfies CFL stability (<= 0.25)
  float hNext = ((2.0 * hC - hPrev) + 0.21 * laplacian) * 0.985;

  // Inject up to 16 concurrent impulses (click drops, raindrops, boat wakes)
  for (int i = 0; i < 16; i++) {
    float activeMask = step(float(i), float(uImpulseCount) - 0.5);
    vec4 imp = uImpulses[i];
    vec2 diff = (vUv - imp.xy) * vec2(1.77, 1.0);
    float d2 = dot(diff, diff);
    float r2 = max(imp.z * imp.z, 1e-6);
    hNext += activeMask * imp.w * exp(-d2 / r2);
  }

  hNext = clamp(hNext, -1.0, 1.0) * isWater;
  fragColor = vec4(hNext, hC * isWater, 0.0, 1.0);
}
