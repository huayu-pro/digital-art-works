precision highp float;

uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform float uOpacity;
uniform float uReflectionPass;
uniform float uSoftMist;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vColor;
in vec2 vFaceUv;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  if (uReflectionPass > 0.5 && vWorldPos.y < -0.02) {
    discard;
  }
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);

  float ndotl = dot(N, L) * 0.40 + 0.60 + smoothstep(0.5, 0.95, N.y) * 0.14;
  vec2 uvRate = fwidth(vFaceUv);
  float bevelFade = (1.0 - smoothstep(0.16, 0.45, max(uvRate.x, uvRate.y))) * (1.0 - uSoftMist);
  vec2 edgeDist = min(vFaceUv, 1.0 - vFaceUv);
  float bevel = 1.0 - (1.0 - smoothstep(0.0, 0.09, min(edgeDist.x, edgeDist.y))) * 0.09 * bevelFade;

  // Soft painterly feathering for drifting silk mountain-waist mist & hearth smoke
  float radialDist = length((vFaceUv - 0.5) * 2.0);
  float mistFeather = mix(1.0, smoothstep(1.05, 0.15, radialDist), uSoftMist);
  float alpha = uOpacity * mistFeather;
  if (alpha < 0.02) {
    discard;
  }

  vec3 tint = mix(vec3(1.08, 1.03, 0.93), vec3(0.46, 0.58, 0.78), uNightLamp);
  vec3 lit = vColor * tint * mix(ndotl * bevel, 1.0, uSoftMist * 0.65);

  float dist = length(vViewPos);
  float fog = 1.0 - exp(-pow(max(0.0, dist - 34.0) * (0.012 + uWeatherMoisture * 0.013), 1.35));
  vec3 finalCol = mix(lit, uFogColor, clamp(fog, 0.0, 0.85));

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), alpha);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
