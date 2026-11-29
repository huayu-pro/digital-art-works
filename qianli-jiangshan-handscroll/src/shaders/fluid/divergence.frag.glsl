precision highp float;

uniform sampler2D uVelocityTex;
uniform sampler2D uDepthTex;
uniform vec2 uTexelSize;
uniform vec2 uScrollWindow;

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 velC = texture(uVelocityTex, vUv).xy;
  float L = texture(uVelocityTex, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uVelocityTex, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture(uVelocityTex, vUv + vec2(0.0, uTexelSize.y)).y;
  float B = texture(uVelocityTex, vUv - vec2(0.0, uTexelSize.y)).y;

  // Soft peak obstacle boundary damping inside divergence
  vec2 scrollUV = vec2(mix(uScrollWindow.x, uScrollWindow.y, vUv.x), vUv.y);
  float centerDepth = texture(uDepthTex, scrollUV).r;
  float dR = texture(uDepthTex, scrollUV + vec2(0.0025, 0.0)).r;
  float dL = texture(uDepthTex, scrollUV - vec2(0.0025, 0.0)).r;
  float dU = texture(uDepthTex, scrollUV + vec2(0.0, 0.008)).r;
  float dD = texture(uDepthTex, scrollUV - vec2(0.0, 0.008)).r;
  vec2 nMountain = normalize(vec2(dR - dL, dU - dD) + vec2(1e-5, 0.0));
  float obstacle = smoothstep(0.58, 0.78, centerDepth);

  vec2 deflected = velC - max(0.0, dot(velC, nMountain)) * nMountain * obstacle * 0.85;
  float div = 0.5 * ((R - L) + (T - B)) * mix(1.0, 0.65, obstacle) + (deflected.x - velC.x) * 0.05;
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}
