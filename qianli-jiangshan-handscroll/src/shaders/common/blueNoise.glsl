// Screen-space Interleaved Gradient Noise (IGN) blue-noise dithering to eliminate 8-bit banding

float interleavedGradientNoise(vec2 fragCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(fragCoord, magic.xy)));
}

vec3 applyBlueNoiseDither(vec3 srgbColor, vec2 fragCoord) {
  float ign = interleavedGradientNoise(fragCoord);
  return clamp(srgbColor + (ign - 0.5) / 255.0, 0.0, 1.0);
}
