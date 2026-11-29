precision highp float;

uniform sampler2D uPressureTex;
uniform sampler2D uVelocityTex;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float L = texture(uPressureTex, vUv - vec2(uTexelSize.x, 0.0)).x;
  float R = texture(uPressureTex, vUv + vec2(uTexelSize.x, 0.0)).x;
  float T = texture(uPressureTex, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture(uPressureTex, vUv - vec2(0.0, uTexelSize.y)).x;
  vec2 vel = texture(uVelocityTex, vUv).xy;
  vel -= 0.5 * vec2(R - L, T - B);
  fragColor = vec4(vel, 0.0, 1.0);
}
