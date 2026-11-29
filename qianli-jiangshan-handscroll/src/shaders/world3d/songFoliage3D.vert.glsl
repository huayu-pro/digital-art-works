precision highp float;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uSwayStrength;

in vec3 position;
in vec3 normal;
in vec2 uv;
in mat4 instanceMatrix;
in vec3 instanceColor;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vColor;
out vec2 vUv;

void main() {
  vUv = uv;
  vColor = instanceColor;

  mat4 instModel = modelMatrix * instanceMatrix;
  vec3 pos = position;

  // Gentle organic mountain-breeze canopy sway (anchored at base y=0)
  vec3 worldOrigin = vec3(instModel[3][0], instModel[3][1], instModel[3][2]);
  float swayPhase = worldOrigin.x * 0.45 + worldOrigin.z * 0.35 + uTime * 1.35;
  float hFactor = max(0.0, pos.y);
  pos.x += sin(swayPhase) * 0.06 * uSwayStrength * hFactor;
  pos.z += cos(swayPhase * 0.85) * 0.04 * uSwayStrength * hFactor;

  vec4 wp = instModel * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(instModel) * normal);
  vec4 mv = viewMatrix * wp;
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
