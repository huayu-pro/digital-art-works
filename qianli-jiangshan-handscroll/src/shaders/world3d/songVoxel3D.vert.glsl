precision highp float;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;

in vec3 position;
in vec3 normal;
in vec3 aColor;
in vec2 aFaceUv;
in float aAo;
in vec2 aMeta; // x = matType (0=terrain, 0.25=foliage, 0.5=arch, 0.75=cloud), y = emissive

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vColor;
out vec2 vFaceUv;
out float vAo;
out vec2 vMeta;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 viewPos = viewMatrix * worldPos;
  vViewPos = viewPos.xyz;
  vColor = aColor;
  vFaceUv = aFaceUv;
  vAo = aAo;
  vMeta = aMeta;
  gl_Position = projectionMatrix * viewPos;
}
