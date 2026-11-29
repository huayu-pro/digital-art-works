precision highp float;

uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uIsWaterfall;

in vec3 position;
in vec2 uv;

out vec3 vWorldPos;
out vec3 vViewPos;
out vec2 vUv;

void main() {
  vUv = uv;
  vec3 pos = position;
  if (uIsWaterfall < 0.5) {
    // Gentle slow breathing cloud ribbon drift in 3D space
    pos.y += sin(pos.x * 0.22 + uTime * 0.35) * 0.18;
  }
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
