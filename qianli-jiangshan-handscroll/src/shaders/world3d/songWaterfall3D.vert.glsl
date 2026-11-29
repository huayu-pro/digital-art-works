precision highp float;

in vec3 position;
in vec3 normal;
in vec2 uv;
in float aCascadeType; // 0.0 = vertical curved silk waterfall sheet, 1.0 = plunge-pool rapids ripple disc

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec2 vUv;
out float vType;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 vp = viewMatrix * wp;
  vViewPos = vp.xyz;
  vUv = uv;
  vType = aCascadeType;
  gl_Position = projectionMatrix * vp;
}
