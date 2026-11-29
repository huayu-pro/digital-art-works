precision highp float;

uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 uReflMatrix;
uniform float uTime;

in vec3 position;
in vec2 uv;

out vec3 vWorldPos;
out vec3 vViewPos;
out vec2 vUv;
out vec4 vReflClipPos;

void main() {
  vUv = uv;
  vec3 pos = position;
  // Gentle 3D river surface breath undulation
  vec4 wp0 = modelMatrix * vec4(pos, 1.0);
  // Project un-displaced flat river plane coordinates into planar reflection camera clip space
  vReflClipPos = uReflMatrix * vec4(wp0.x, 0.0, wp0.z, 1.0);
  float swell = sin(wp0.x * 0.35 + uTime * 0.85) * 0.032 + cos(wp0.z * 0.55 - uTime * 0.65) * 0.022;
  pos.y += swell;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
