precision highp float;

#include "../common/noise.glsl"

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform vec3 uWaterBaseColor;
uniform vec3 uSkyTint;
uniform float uTime;
uniform float uNightLamp;
uniform float uWeatherMoisture;
uniform vec3 uRippleOrigin; // xy = world xz, z = ripple age seconds
uniform float uRippleActive;

// Millimeter-grade Water Pillar: Real-Time Planar Reflection + 1024x128 Optical Depth Texture
uniform sampler2D uReflectionTex;
uniform sampler2D uRiverDepthTex;
uniform vec4 uDepthBounds; // x=xMin(-288), y=xSpan(576), z=zMin(-32), w=zSpan(48)
uniform float uHasReflection;

in vec3 vWorldPos;
in vec3 vViewPos;
in vec2 vUv;
in vec4 vReflClipPos;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outDepthNormal;

void main() {
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Sample exact baked shoreline distance & Beer-Lambert optical water depth [R=depth, G=shoreRipple, B=shallowSandbar]
  vec2 depthUv = clamp(
    vec2((vWorldPos.x - uDepthBounds.x) / uDepthBounds.y, (vWorldPos.z - uDepthBounds.z) / uDepthBounds.w),
    vec2(0.001),
    vec2(0.999)
  );
  vec3 depthInfo = texture(uRiverDepthTex, depthUv).rgb;
  float waterDepth = depthInfo.r;     // 0=shoreline .. 1=deep mid-river
  float shoreBand = depthInfo.g;      // peaks right along water's edge
  float shallowSand = depthInfo.b;    // crystal-clear shallow ochre sandbar glow

  // Song dynasty "网巾水 / 细鳞波" ultra-fine elongated horizontal brushstroke water ripples (1:1 orig-1..orig-6)
  vec2 p = vWorldPos.xz;
  float flowT = uTime * 0.28;
  float n1 = snoise(vec2(p.x * 0.55 + flowT, p.y * 3.1));
  float n2 = snoise(vec2(p.x * 1.85 - flowT * 0.65, p.y * 8.4 + n1 * 0.68));
  float n3 = snoise(vec2(p.x * 3.8 + flowT * 0.45, p.y * 16.5 + n2 * 0.5));
  float fineWave = sin(p.y * 15.5 + n1 * 4.4 + uTime * 0.95) * 0.5 + 0.5;
  float rippleLine = smoothstep(0.68, 0.96, fineWave * (0.45 + 0.55 * n2));
  float microThread = smoothstep(0.76, 0.97, n3 * 0.5 + 0.5);

  // Interactive click ripple rings in true 3D river space
  float ringSignal = 0.0;
  vec2 ringSlope = vec2(0.0);
  if (uRippleActive > 0.01) {
    vec2 dp = p - uRippleOrigin.xy;
    float d = length(dp);
    float radius = uRippleOrigin.z * 3.6;
    float env = exp(-pow((d - radius) / 0.85, 2.0)) * exp(-uRippleOrigin.z * 0.65);
    float osc = sin((d - radius) * 7.5);
    ringSignal = osc * env * uRippleActive;
    ringSlope = normalize(dp + vec2(1e-4)) * ringSignal * 0.35;
  }

  vec3 N = normalize(vec3(
    (n1 * 0.055 + n2 * 0.032) + ringSlope.x,
    1.0,
    (n1 * 0.095 + n2 * 0.055) + ringSlope.y
  ));

  float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.3);

  // 1) Beer-Lambert Optical Depth Water Body (1:1 Palace Museum antique olive-celadon silk river):
  // Translucent warm golden-ochre riverbed in shallows -> serene aged celadon-olive silk mid-river!
  vec3 shallowOchreBed = mix(vec3(0.365, 0.275, 0.125), vec3(0.095, 0.145, 0.210), uNightLamp);
  vec3 midCeladonWater = uWaterBaseColor * mix(vec3(1.16, 1.15, 0.96), vec3(0.62, 0.74, 0.90), uNightLamp);
  vec3 deepWater = uWaterBaseColor * mix(vec3(0.92, 0.96, 0.82), vec3(0.46, 0.58, 0.76), uNightLamp);

  float transmittance = exp(-waterDepth * 2.75);
  vec3 waterBody = mix(deepWater, midCeladonWater, smoothstep(0.85, 0.16, waterDepth));
  waterBody = mix(waterBody, shallowOchreBed, clamp(shallowSand * transmittance * 0.58, 0.0, 0.58));

  // 2) Real-Time Planar Mirror Reflection of 3D Mountains, Bridges, Pavilions, Boats & Trees!
  vec3 waterCol = waterBody;
  if (uHasReflection > 0.5 && vReflClipPos.w > 0.01) {
    vec2 reflUv = (vReflClipPos.xy / vReflClipPos.w) * 0.5 + 0.5;
    // Ultra-fine horizontal Song 网巾水 wave distortion softens mirror reflection into painted silk water shimmer
    vec2 distort = vec2(
      (n1 * 0.0065 + n2 * 0.0038) + ringSlope.x * 0.016,
      (n2 * 0.0042 + n3 * 0.0018) + ringSlope.y * 0.010
    ) * (0.42 + 0.58 * waterDepth);

    vec2 sampleUv = clamp(reflUv + distort, vec2(0.003), vec2(0.997));
    vec3 reflCol = texture(uReflectionTex, sampleUv).rgb;
    // Harmonize mirror reflection softly into Palace Museum olive-silk tranquility (never glossy chrome)
    vec3 silkRefl = mix(reflCol, reflCol * vec3(0.94, 0.97, 0.86), 0.38 * (1.0 - uNightLamp));

    float uvEdge =
      smoothstep(0.0, 0.05, reflUv.x) *
      smoothstep(1.0, 0.95, reflUv.x) *
      smoothstep(0.0, 0.06, reflUv.y) *
      smoothstep(1.0, 0.94, reflUv.y);
    float reflStrength = clamp((0.20 + fresnel * 0.38) * (0.42 + 0.58 * waterDepth), 0.15, 0.54) * uvEdge;
    waterCol = mix(waterCol, silkRefl, reflStrength);
  } else {
    waterCol = mix(waterCol, uSkyTint, clamp(fresnel * 0.22 + 0.05, 0.0, 0.36));
  }

  // 3) Concentric Animated Shoreline Silk Ripples (拍岸微澜) hugging every island, spit & cove
  vec3 inkRipple = mix(vec3(0.145, 0.165, 0.088), vec3(0.08, 0.12, 0.18), uNightLamp);
  vec3 silkHighlight = mix(vec3(0.54, 0.52, 0.32), vec3(0.56, 0.68, 0.84), uNightLamp);

  float shoreWaveOsc = sin(waterDepth * 34.0 - uTime * 1.35 + n1 * 2.6) * 0.5 + 0.5;
  float shoreCrest = shoreBand * smoothstep(0.60, 0.94, shoreWaveOsc) * (0.58 + 0.42 * n2);
  waterCol = mix(waterCol, silkHighlight * 1.06, shoreCrest * 0.34);

  // Delicate hand-drawn Song 网巾水 olive-ink & pale-silk horizontal open-water threads
  waterCol = mix(waterCol, inkRipple, rippleLine * 0.14 * (1.0 - fresnel * 0.42));
  waterCol = mix(waterCol, silkHighlight, microThread * 0.11);

  // 4) Expanding Silk-White Waterfall Plunge-Pool & Outflow Stream Foam Ripples at all 3 Waterfall Gorges (飞瀑溅沫)
  float foamRing = 0.0;
  vec2 wf0 = vec2((p.x - 121.0) * 1.05, (p.y + 10.6) * 0.48);
  vec2 wf1 = vec2((p.x - 45.2) * 1.05, (p.y + 10.8) * 0.48);
  vec2 wf2 = vec2((p.x + 63.4) * 1.05, (p.y + 11.0) * 0.48);
  float dWf = min(length(wf0), min(length(wf1), length(wf2)));
  if (dWf < 5.4) {
    float envWf = exp(-dWf * 0.55);
    float ringWf = sin(dWf * 7.8 - uTime * 3.4 + n2 * 2.4) * 0.5 + 0.5;
    foamRing = envWf * (0.40 + 0.60 * smoothstep(0.40, 0.86, ringWf));
    vec3 foamCol = mix(vec3(0.78, 0.74, 0.58), vec3(0.52, 0.64, 0.78), uNightLamp);
    waterCol = mix(waterCol, foamCol, clamp(foamRing * 0.74, 0.0, 0.80));
  }

  // Click ripple silk-ring highlight
  waterCol += silkHighlight * max(0.0, ringSignal) * 0.38;

  // Hand-painted broken specular shimmer path from sun / moon
  vec3 R = reflect(-V, N);
  float spec = pow(max(0.0, dot(R, L)), 38.0) * (0.45 + 0.55 * fineWave);
  vec3 specTint = mix(vec3(0.96, 0.85, 0.54), vec3(0.75, 0.86, 1.0), uNightLamp);
  waterCol += specTint * spec * (0.36 * (1.0 - uWeatherMoisture * 0.55));

  // Raindrop micro-rings in Rain weather mode
  if (uWeatherMoisture > 0.45) {
    float rainStrength = smoothstep(0.45, 0.95, uWeatherMoisture);
    vec2 cell = floor(p * 1.15);
    vec2 f = fract(p * 1.15) - 0.5;
    float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    float phase = fract(uTime * 0.9 + h);
    float rd = abs(length(f) - phase * 0.42);
    float dropRing = smoothstep(0.045, 0.01, rd) * (1.0 - phase);
    waterCol += silkHighlight * dropRing * rainStrength * 0.25;
  }

  // Distance fog seamlessly dissolving distant water into antique Song silk horizon
  float dist = length(vViewPos);
  float fog = 1.0 - exp(-pow(max(0.0, dist - 24.0) * (0.015 + uWeatherMoisture * 0.014), 1.38));
  vec3 finalCol = mix(waterCol, uFogColor, clamp(fog, 0.0, 0.95));

  float linearDepth = clamp(-vViewPos.z / 90.0, 0.0, 1.0);
  outColor = vec4(max(vec3(0.0), finalCol), 1.0);
  outDepthNormal = vec4(linearDepth, N * 0.5 + 0.5);
}
