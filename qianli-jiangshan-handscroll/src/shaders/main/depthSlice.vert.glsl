precision highp float;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform vec2 uScrollUvWindow;

in vec3 position;
in vec2 uv;

out vec2 vUv;
out float vScrollU;

void main() {
  vUv = uv;
  vScrollU = mix(uScrollUvWindow.x, uScrollUvWindow.y, uv.x);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
