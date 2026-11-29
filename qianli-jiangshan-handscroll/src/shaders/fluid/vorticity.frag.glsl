precision highp float;

#include "../common/noise.glsl"

uniform sampler2D uVelocityTex;
uniform sampler2D uCurlTex;
uniform sampler2D uDepthTex;
uniform vec2 uTexelSize;
uniform vec2 uScrollWindow; // x = left u, y = right u of visible scroll window
uniform float uTime;
uniform float uDt;
uniform float uCurlStrength; // Restrained [6.0, 12.0] Song aesthetic

in vec2 vUv;
out vec4 fragColor;

void main() {
  float L = texture(uCurlTex, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uCurlTex, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture(uCurlTex, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture(uCurlTex, vUv - vec2(0.0, uTexelSize.y)).x;
  float C = texture(uCurlTex, vUv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(L) - abs(R));
  force /= (length(force) + 1e-4);
  force *= uCurlStrength * C;

  // 14-second breathing Eastern monsoon Curl Noise base flow
  float breath = 0.65 + 0.35 * sin(uTime * (6.28318 / 14.0));
  vec2 monsoon = curlNoise2D(vUv * vec2(3.2, 2.0) + vec2(uTime * 0.035, -uTime * 0.012)) * 2.2 * breath;
  monsoon.x -= 0.85 * breath; // Gentle east-to-west drift across valleys

  vec2 vel = texture(uVelocityTex, vUv).xy + (force + monsoon) * uDt;

  // Original painting peak terrain deflection: mist and ink flow around cliff silhouettes
  vec2 scrollUV = vec2(mix(uScrollWindow.x, uScrollWindow.y, vUv.x), vUv.y);
  float centerDepth = texture(uDepthTex, scrollUV).r;
  float dR = texture(uDepthTex, scrollUV + vec2(0.0025, 0.0)).r;
  float dL = texture(uDepthTex, scrollUV - vec2(0.0025, 0.0)).r;
  float dU = texture(uDepthTex, scrollUV + vec2(0.0, 0.008)).r;
  float dD = texture(uDepthTex, scrollUV - vec2(0.0, 0.008)).r;
  vec2 gradD = vec2(dR - dL, dU - dD);
  vec2 nMountain = normalize(gradD + vec2(1e-5, 0.0));
  float obstacle = smoothstep(0.58, 0.78, centerDepth);
  vel -= max(0.0, dot(vel, nMountain)) * nMountain * obstacle * 0.85;

  vel = clamp(vel, vec2(-180.0), vec2(180.0));
  fragColor = vec4(vel, 0.0, 1.0);
}
