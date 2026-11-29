// Reusable water surface optical composite (Dual-Phase eastward flow + inverted original peak reflection + Snell/Fresnel + shallow caustics)

vec3 evaluateRiverWaterOptical(
  sampler2D albedoTex,
  sampler2D maskTex,
  sampler2D flowTex,
  sampler2D waveTex,
  sampler2D fluidVelTex,
  vec2 scrollUV,
  vec2 screenUV,
  vec3 baseLinear,
  vec3 sunDir,
  float time,
  float moisture,
  float nightLamp
) {
  float waterMask = smoothstep(0.18, 0.42, texture(maskTex, scrollUV).r);
  if (waterMask < 0.005) return baseLinear;

  // Local water width heuristic: narrow valleys flow slightly brisker, wide estuaries glide serenely
  float spanL = texture(maskTex, scrollUV - vec2(0.015, 0.0)).r;
  float spanR = texture(maskTex, scrollUV + vec2(0.015, 0.0)).r;
  float riverOpenness = 0.5 * (spanL + spanR);
  float flowSpeed = mix(0.085, 0.048, riverOpenness);

  // Dual-Phase triangle-wave perpetual eastward advection (zero stretching, zero jump)
  float phase0 = fract(time * flowSpeed);
  float phase1 = fract(time * flowSpeed + 0.5);
  float blend = abs(2.0 * phase0 - 1.0);

  vec2 flowDir = (texture(flowTex, scrollUV).rg * 2.0 - 1.0);
  vec2 fluidVel = texture(fluidVelTex, screenUV).xy * 0.0018;
  vec2 dir = flowDir + fluidVel;

  vec2 uv0 = clamp(scrollUV - dir * vec2(0.0012, 0.0085) * phase0, vec2(0.001), vec2(0.999));
  vec2 uv1 = clamp(scrollUV - dir * vec2(0.0012, 0.0085) * phase1, vec2(0.001), vec2(0.999));
  vec3 w0 = srgbToLinear(texture(albedoTex, uv0).rgb);
  vec3 w1 = srgbToLinear(texture(albedoTex, uv1).rgb);
  vec3 advectedWater = mix(w0, w1, blend);

  // Central difference wave height normal from RG16F wave equation FBO
  vec2 wt = vec2(1.0 / 256.0, 1.0 / 128.0);
  float hL = texture(waveTex, screenUV - vec2(wt.x, 0.0)).r;
  float hR = texture(waveTex, screenUV + vec2(wt.x, 0.0)).r;
  float hD = texture(waveTex, screenUV - vec2(0.0, wt.y)).r;
  float hU = texture(waveTex, screenUV + vec2(0.0, wt.y)).r;
  vec2 waveGrad = vec2(hR - hL, hU - hD);
  vec3 nWater = normalize(vec3(-waveGrad.x * 2.2, -waveGrad.y * 2.2, 1.0));

  // Snell refraction of underwater silk & inverted reflection of authentic original peaks above waterline
  vec2 refrUV = clamp(scrollUV + nWater.xy * vec2(0.0007, 0.009), vec2(0.001), vec2(0.999));
  vec3 silkBed = mix(advectedWater, srgbToLinear(texture(albedoTex, refrUV).rgb), 0.45);

  float horizonY = 0.48;
  float mirrorY = clamp(horizonY + abs(horizonY - scrollUV.y) * 1.15 + nWater.y * 0.032, 0.15, 0.94);
  vec2 reflUV = vec2(clamp(scrollUV.x + nWater.x * 0.0022, 0.001, 0.999), mirrorY);
  vec3 reflectedPeak = srgbToLinear(texture(albedoTex, reflUV).rgb);

  // Fresnel view gradient: restrained 12%-19% reflection (calibrated 25% softer for Song elegance)
  float fresnel = mix(0.11, 0.19, smoothstep(0.12, 0.46, scrollUV.y));
  vec3 waterCol = mix(silkBed, reflectedPeak * 0.92, fresnel * (1.0 - moisture * 0.25));

  // Gentle shallow-shore Voronoi caustics strictly along bank gradient edge
  float bankEdge = waterMask * (1.0 - smoothstep(0.35, 0.85, riverOpenness));
  float caustic = voronoiCaustic(scrollUV * vec2(420.0, 96.0) + nWater.xy * 1.5, time * 0.75);
  waterCol += vec3(0.85, 0.78, 0.60) * caustic * bankEdge * 0.045 * (1.0 - nightLamp * 0.6);

  // Subtle sun/moon wave glint on active ripples
  vec3 viewDir = vec3(0.0, 0.18, 0.98);
  vec3 halfVec = normalize(sunDir + viewDir);
  float spec = pow(max(0.0, dot(nWater, halfVec)), 36.0) * (0.04 + length(waveGrad) * 0.65);
  vec3 glintColor = mix(vec3(0.96, 0.84, 0.60), vec3(0.68, 0.78, 0.92), nightLamp);
  waterCol += glintColor * clamp(spec, 0.0, 0.14);

  return mix(baseLinear, waterCol, waterMask);
}
