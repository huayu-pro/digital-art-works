precision highp float;

uniform sampler2D uVelocityTex;
uniform vec2 uTexelSize;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float L = texture(uVelocityTex, vUv - vec2(uTexelSize.x, 0.0)).y;
  float R = texture(uVelocityTex, vUv + vec2(uTexelSize.x, 0.0)).y;
  float T = texture(uVelocityTex, vUv + vec2(0.0, uTexelSize.y)).x;
  float B = texture(uVelocityTex, vUv - vec2(0.0, uTexelSize.y)).x;
  float vorticity = 0.5 * ((R - L) - (T - B));
  fragColor = vec4(vorticity, 0.0, 0.0, 1.0);
}
