#version 300 es
// Physical binary occupancy mask aligned with WGSL 2-octave FBM erosion + 2x2 Voronoi cleavage.
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp sampler2DArray;
precision highp sampler2D;
in vec2 screen_uv;
layout(location=0) out uvec4 duty;
uniform sampler2DArray atlas;
uniform usampler2D cells;
uniform usampler2D wear_cells;
uniform usampler2D glyph_lut;
uniform float polarity;
uniform float wear_scale;
uint lut_word(int address) {
  int word = address / 4; int texel = word / 4; int component = word % 4;
  uvec4 value = texelFetch(glyph_lut, ivec2(texel % 8192, texel / 8192), 0);
  return component == 0 ? value.x : component == 1 ? value.y : component == 2 ? value.z : value.w;
}
float median3(vec3 rgb) { return max(min(rgb.r, rgb.g), min(max(rgb.r, rgb.g), rgb.b)); }
float hash2(vec2 point) {
  vec2 p = fract(point * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float value_noise2(vec2 point) {
  vec2 cell = floor(point), f = fract(point), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(cell), hash2(cell + vec2(1.0, 0.0)), u.x),
             mix(hash2(cell + vec2(0.0, 1.0)), hash2(cell + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm3(vec2 point, float seed) {
  vec2 p = point + vec2(seed * 1.73, seed * 3.17);
  return 0.666667 * value_noise2(p) + 0.333333 * value_noise2(p * 2.03);
}
vec2 cell_hash(vec2 point) {
  vec2 p = fract(point * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract(vec2((p.x + p.y) * p.x, (p.x + p.y) * p.y));
}
float voronoi_edge_distance(vec2 point, float seed) {
  vec2 p = point + vec2(seed * 0.91, seed * 1.37);
  vec2 cell = floor(p), local = fract(p);
  int sx = local.x >= 0.5 ? 0 : -1;
  int sy = local.y >= 0.5 ? 0 : -1;
  float nearest = 10.0, second = 10.0;
  for (int dy = 0; dy <= 1; dy++) {
    for (int dx = 0; dx <= 1; dx++) {
      vec2 offset = vec2(float(sx + dx), float(sy + dy));
      vec2 diff = offset + 0.25 + 0.5 * cell_hash(cell + offset) - local;
      float dist = dot(diff, diff);
      if (dist < nearest) { second = nearest; nearest = dist; }
      else if (dist < second) second = dist;
    }
  }
  return (sqrt(second) - sqrt(nearest)) * 0.5;
}
void main() {
  vec2 cell_position = clamp(screen_uv, vec2(0.0), vec2(0.999999)) * vec2(256.0, 128.0);
  ivec2 cell = ivec2(min(vec2(255.0, 127.0), floor(cell_position)));
  uvec4 cell_data = texelFetch(cells, cell, 0);
  uint glyph = cell_data.r;
  int address = 64 + int(glyph) * 224;
  uint layer = lut_word(address + 8) & 255u;
  uint atlas_index = lut_word(address + 12) & 65535u;
  vec2 local = fract(cell_position);
  vec2 atlas_uv = (vec2(atlas_index % 16u, atlas_index / 16u) + local) / vec2(16.0, 40.0);
  float sd = median3(textureLod(atlas, vec3(atlas_uv, float(layer)), 0.0).rgb) - 0.5;
  uvec2 wear_data = texelFetch(wear_cells, cell, 0).xy;
  float wear = float(wear_data.x) / 65535.0 * wear_scale;
  uint seed_u32 = wear_data.y == 0u ? cell_data.z : wear_data.y;
  float seed = float(seed_u32 & 65535u) * (37.0 / 65535.0);
  float worn = sd;
  if (wear > 0.0 && sd >= -0.025 && sd <= wear * 0.32) {
    float sd_e = sd - wear * 0.18 * fbm3(local * 11.0, seed);
    if (sd_e >= -0.025 && sd_e <= wear * 0.14 + 0.025) {
      worn = sd_e - wear * 0.14 * smoothstep(0.08, 0.0, voronoi_edge_distance(local * 4.5, seed));
    } else {
      worn = sd_e;
    }
  }
  float signed_distance = worn * (1.0 - 2.0 * clamp(polarity, 0.0, 1.0));
  duty = uvec4(uint(signed_distance > 0.0), 0u, 0u, 1u);
}
