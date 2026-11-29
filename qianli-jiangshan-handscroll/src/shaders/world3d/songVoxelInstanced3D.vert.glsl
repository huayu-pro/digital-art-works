precision highp float;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;

in vec3 position;
in vec3 normal;
in vec2 uv;
in mat4 instanceMatrix;
in vec3 instanceColor;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vColor;
out vec2 vFaceUv;

void main() {
  mat4 instWorld = modelMatrix * instanceMatrix;
  vec4 worldPos = instWorld * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(instWorld) * normal);
  vec4 viewPos = viewMatrix * worldPos;
  vViewPos = viewPos.xyz;
  vColor = instanceColor;
  vFaceUv = uv;
  gl_Position = projectionMatrix * viewPos;
}
