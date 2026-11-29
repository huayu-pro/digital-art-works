// Northern Song aged silk weave micro-normal, wrap-diffuse SSS & mineral micro-glint BRDF

vec3 computeSilkMicroNormal(vec2 scrollUV, float scale) {
  // Warp & weft silk threads with subtle natural silkworm slub variation
  vec2 p = scrollUV * vec2(1180.0, 340.0) * scale;
  float slub = sin(scrollUV.x * 95.0 + sin(scrollUV.y * 23.0) * 1.4) * 0.12;
  float warp = sin(p.x + slub);
  float weft = sin(p.y - slub * 0.7);
  float weave = warp * weft;
  vec2 grad = vec2(cos(p.x + slub) * weft, warp * cos(p.y - slub * 0.7));
  return normalize(vec3(grad * 0.045, 1.0 + weave * 0.02));
}

vec3 computeSilkSSS(vec3 sunDir, vec3 viewDir, vec4 mask, float moisture) {
  // Unpainted river/sky silk transmits warm museum light; thick mineral pigment occludes it
  float pigmentOpacity = clamp(mask.b * 0.85 + (1.0 - mask.r) * 0.45, 0.0, 0.92);
  float wrapBack = pow(clamp(dot(-sunDir, viewDir) * 0.5 + 0.5, 0.0, 1.0), 2.4);
  float sssTerm = wrapBack * (1.0 - pigmentOpacity) * mix(1.0, 0.72, moisture);
  // Restrained 25% Song elegance calibration
  return vec3(1.0, 0.91, 0.75) * sssTerm * 0.105;
}

vec3 computeMineralMicroGlint(vec2 scrollUV, vec3 normal, vec3 sunDir, vec3 viewDir, float mineralMask, float moisture) {
  vec3 halfVec = normalize(sunDir + viewDir);
  // High-frequency crystal facet hash restricted strictly to azurite/malachite mineral ridges
  vec2 cell = floor(scrollUV * vec2(2600.0, 720.0));
  vec2 h = fract(sin(vec2(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
  vec3 microFacet = normalize(normal + vec3((h.x - 0.5) * 0.34, (h.y - 0.5) * 0.34, 0.0));
  float ndh = max(0.0, dot(microFacet, halfVec));
  float sparkle = pow(ndh, 42.0) * step(0.68, h.x);
  float grazing = pow(1.0 - max(0.0, dot(normal, viewDir)), 2.2);
  // Strictly capped <= 0.06 (subtle mineral shimmer, zero glossy plastic)
  float glint = clamp(sparkle * (0.35 + grazing * 0.65) * mineralMask * (1.0 - moisture * 0.45), 0.0, 0.06);
  return mix(vec3(0.45, 0.78, 0.76), vec3(0.55, 0.72, 0.92), h.y) * glint;
}
