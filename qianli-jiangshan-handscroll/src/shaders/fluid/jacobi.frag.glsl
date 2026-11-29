precision highp float;

uniform sampler2D uPressureTex;
uniform sampler2D uDivergenceTex;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float L = texture(uPressureTex, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressureTex, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture(uPressureTex, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture(uPressureTex, vUv - vec2(0.0, uTexelSize.y)).x;
  float div = texture(uDivergenceTex, vUv).x;
  float pressure = (L + R + B + T - div) * 0.25;
  fragColor = vec4(pressure, 0.0, 0.0, 1.0);
}
