precision highp float;

#include "../common/noise.glsl"

uniform sampler2D uMistField;
uniform sampler2D uDepthTex;
uniform vec2 uScrollUvWindow;
uniform vec2 uWindDelayZ2;
uniform float uTime;
uniform float uWeatherMoisture;
uniform float uNightLamp;

in vec2 vUv;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec2 scrollUV = vec2(mix(uScrollUvWindow.x, uScrollUvWindow.y, vUv.x), vUv.y);
  float depth = texture(uDepthTex, scrollUV).r;

  // Mist naturally hugs mountain mid-waists (authentic Song '云断山腰' composition)
  float waistBand = smoothstep(0.24, 0.42, vUv.y) * (1.0 - smoothstep(0.56, 0.78, vUv.y));
  float valleyPocket = smoothstep(0.68, 0.34, depth);

  vec2 driftUV = vec2(scrollUV.x * 16.0 - uTime * 0.016 - uWindDelayZ2.x * 0.45, vUv.y * 3.8 + uWindDelayZ2.y * 0.2);
  float fbmMist = domainWarpedFbm3(driftUV);
  float fluidMist = texture(uMistField, vUv).r;

  // Restrained 25% Song calibration so peaks stay crystal-clear and noble
  float mistDensity = clamp((fbmMist * 0.24 * waistBand * valleyPocket * (0.65 + uWeatherMoisture * 0.85)) + fluidMist * 0.26, 0.0, 0.42);
  mistDensity *= smoothstep(0.06, 0.18, vUv.y) * (1.0 - smoothstep(0.84, 0.96, vUv.y));

  vec3 dayMistCol = vec3(0.72, 0.67, 0.56); // Warm aged-silk celadon mist
  vec3 nightMistCol = vec3(0.24, 0.29, 0.36);
  vec3 mistCol = mix(dayMistCol, nightMistCol, uNightLamp);

  fragColor = vec4(mistCol * mistDensity, mistDensity);
  outDepthNormal = vec4(0.5, 0.5, 1.0, 0.0);
}
