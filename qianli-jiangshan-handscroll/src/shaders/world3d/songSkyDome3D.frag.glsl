precision highp float;

#include "../common/noise.glsl"

uniform vec3 uSkyTopColor;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;

in vec3 vLocalDir;
in vec2 vUv;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec3 dir = normalize(vLocalDir);
  float elev = clamp(dir.y * 1.45 + 0.06, 0.0, 1.0);

  // Authentic Palace Museum 《千里江山图》 silk scroll sky:
  // Warm glowing golden-apricot horizon mist rising into aged olive-amber upper silk
  vec3 warmHorizonGlow = mix(uFogColor * vec3(1.12, 1.03, 0.88), uFogColor, uNightLamp);
  vec3 sky = mix(warmHorizonGlow, uSkyTopColor, pow(elev, 0.62));

  // Delicate antique Palace Museum silk warp/weft grain & subtle vertical scroll-aging patina
  float warp = sin(gl_FragCoord.x * 1.15) * 0.007;
  float weft = sin(gl_FragCoord.y * 1.15) * 0.005;
  float verticalRoller = (snoise(vec2(dir.x * 26.0, dir.y * 1.4)) - 0.5) * 0.032 * smoothstep(0.08, 0.65, elev);
  float patina = (fbm3(vec2(dir.x * 4.5 + uTime * 0.003, dir.y * 5.2)) - 0.5) * 0.042;
  sky += (warp + weft + patina + verticalRoller) * (1.0 - uNightLamp * 0.65);

  // Soft celestial sun glow (dawn/dusk) or tranquil Song silver moon disc (night)
  vec3 sunDir = normalize(vec3(uSunDir.x, max(0.14, uSunDir.y * 0.65), -0.82));
  float sunAlign = max(0.0, dot(dir, sunDir));
  float halo = pow(sunAlign, 18.0) * 0.14 * (1.0 - uWeatherMoisture * 0.65);
  vec3 haloCol = mix(vec3(0.95, 0.82, 0.55), vec3(0.75, 0.84, 0.96), uNightLamp);
  sky += haloCol * halo;

  if (uNightLamp > 0.15) {
    vec3 moonDir = normalize(vec3(0.24, 0.28, -0.92));
    float moonCos = dot(dir, moonDir);
    float moonDisc = smoothstep(0.9988, 0.9994, moonCos);
    float moonGlow = pow(max(0.0, moonCos), 42.0) * 0.24;
    sky += vec3(0.84, 0.88, 0.95) * (moonDisc * 0.68 + moonGlow) * uNightLamp * (1.0 - uWeatherMoisture * 0.5);
  }

  outColor = vec4(max(vec3(0.0), sky), 1.0);
  outDepthNormal = vec4(1.0, 0.5, 0.5, 1.0);
}
