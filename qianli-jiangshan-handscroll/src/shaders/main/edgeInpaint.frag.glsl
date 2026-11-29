// 8-direction Song silk-aware background inpainting helper (eliminates parallax black seams & ghosting)

vec3 sampleInpaintedLayer(sampler2D albedoTex, sampler2D depthTex, vec2 uv, float targetMaxDepth, vec2 texelScale) {
  float dCenter = texture(depthTex, uv).r;
  vec3 cCenter = texture(albedoTex, uv).rgb;
  float validCenter = smoothstep(targetMaxDepth + 0.08, targetMaxDepth - 0.04, dCenter);
  if (validCenter > 0.96) return cCenter;

  vec3 accColor = cCenter * validCenter;
  float accWeight = validCenter;

  // 8 radial directions across 3 progressive step radii (2px, 5px, 10px equivalent)
  vec2 dirs[8];
  dirs[0] = vec2( 1.0,  0.0);
  dirs[1] = vec2(-1.0,  0.0);
  dirs[2] = vec2( 0.0,  1.0);
  dirs[3] = vec2( 0.0, -1.0);
  dirs[4] = vec2( 0.7071,  0.7071);
  dirs[5] = vec2(-0.7071,  0.7071);
  dirs[6] = vec2( 0.7071, -0.7071);
  dirs[7] = vec2(-0.7071, -0.7071);

  float radii[3];
  radii[0] = 2.0;
  radii[1] = 5.0;
  radii[2] = 10.0;

  for (int r = 0; r < 3; r++) {
    float rad = radii[r];
    float spatialW = exp(-rad * 0.16);
    for (int i = 0; i < 8; i++) {
      vec2 suv = clamp(uv + dirs[i] * texelScale * rad, vec2(0.001), vec2(0.999));
      float dS = texture(depthTex, suv).r;
      float validS = smoothstep(targetMaxDepth + 0.06, targetMaxDepth - 0.05, dS);
      float w = validS * spatialW;
      accColor += texture(albedoTex, suv).rgb * w;
      accWeight += w;
    }
  }

  // Fallback smoothly toward authentic aged Song silk tone when deeply occluded
  vec3 silkFallback = vec3(0.831, 0.769, 0.635);
  return mix(silkFallback, accColor / max(accWeight, 1e-4), clamp(accWeight * 1.4, 0.0, 1.0));
}
