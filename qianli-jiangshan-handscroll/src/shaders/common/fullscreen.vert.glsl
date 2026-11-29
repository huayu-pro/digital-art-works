precision highp float;

in vec3 position;
out vec2 vUv;

void main() {
  // Single fullscreen triangle covering NDC [-1, 3]
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
