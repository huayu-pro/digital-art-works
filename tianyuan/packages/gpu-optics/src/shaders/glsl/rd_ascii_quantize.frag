#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
in vec2 screen_uv;
layout(location=0) out uvec4 result;
uniform sampler2D source_texture;
uniform usampler2D glyph_lut;
uniform usampler2D glyph_buckets;
uniform vec2 source_dimensions;
uniform float lambda_edge;
uniform float lambda_rate;
const int LUT_WIDTH = 8192;
const int SHELL_POOL_OFFSET = 8320;
const int SHELL_POOL_STRIDE = 128;

float source_sample(ivec2 cell, ivec2 point, ivec2 dimensions, ivec2 physical) {
  ivec2 pixel = min(dimensions - 1, cell * physical + point * (physical - 1) / ivec2(7, 15));
  return dot(texelFetch(source_texture, pixel, 0).rgb, vec3(0.2126, 0.7152, 0.0722));
}

uvec4 lut_texel(int word_base) {
  int texel = word_base >> 2;
  return texelFetch(glyph_lut, ivec2(texel % LUT_WIDTH, texel / LUT_WIDTH), 0);
}

uint bucket_word(int word) {
  return texelFetch(glyph_buckets, ivec2(word >> 2, 0), 0)[word & 3];
}

vec2 block_pair(uint packed) {
  return vec2(float(packed & 65535u), float(packed >> 16u)) / 65535.0;
}

vec2 ssim_pair(vec4 g, float s0, float s1, float s2, float s3, float mu_s, float var_s) {
  float mu_g = (g.x + g.y + g.z + g.w) * 0.25;
  vec4 dg = g - mu_g;
  vec4 ds = vec4(s0, s1, s2, s3) - mu_s;
  float num = (2.0 * mu_s * mu_g + 0.0001) * (2.0 * (dot(ds, dg) * 0.25) + 0.0009);
  float den = (mu_s * mu_s + mu_g * mu_g + 0.0001) * (var_s + dot(dg, dg) * 0.25 + 0.0009);
  return vec2(num, den);
}

vec4 unpackU8x4(uint v) {
  return vec4(uvec4(v & 255u, (v >> 8u) & 255u, (v >> 16u) & 255u, v >> 24u)) / 255.0;
}

float local_ssim(float source[128], float mu_s[32], float var_s[32], int glyph, int cov_base) {
  int base = cov_base + glyph * 32;
  float score = 0.0;
  for (int yr = 0; yr < 8; yr++) {
    uvec4 cov = lut_texel(base + yr * 4);
    vec4 r0a = unpackU8x4(cov.x);
    vec4 r0b = unpackU8x4(cov.y);
    vec4 r1a = unpackU8x4(cov.z);
    vec4 r1b = unpackU8x4(cov.w);
    int y = yr * 2;
    int sr0 = y * 8;
    int sr1 = sr0 + 8;
    int b0 = yr * 4;

    vec2 p0 = ssim_pair(vec4(r0a.x, r0a.y, r1a.x, r1a.y), source[sr0+0], source[sr0+1], source[sr1+0], source[sr1+1], mu_s[b0+0], var_s[b0+0]);
    vec2 p1 = ssim_pair(vec4(r0a.z, r0a.w, r1a.z, r1a.w), source[sr0+2], source[sr0+3], source[sr1+2], source[sr1+3], mu_s[b0+1], var_s[b0+1]);
    vec2 p2 = ssim_pair(vec4(r0b.x, r0b.y, r1b.x, r1b.y), source[sr0+4], source[sr0+5], source[sr1+4], source[sr1+5], mu_s[b0+2], var_s[b0+2]);
    vec2 p3 = ssim_pair(vec4(r0b.z, r0b.w, r1b.z, r1b.w), source[sr0+6], source[sr0+7], source[sr1+6], source[sr1+7], mu_s[b0+3], var_s[b0+3]);

    float n01 = p0.x * p1.y + p1.x * p0.y;
    float d01 = p0.y * p1.y;
    float n23 = p2.x * p3.y + p3.x * p2.y;
    float d23 = p2.y * p3.y;
    score += (n01 * d23 + n23 * d01) / (d01 * d23);
  }
  return score / 32.0;
}

uint fracture_hash(uint index, uint glyph) {
  uint x = index ^ ((glyph + 1u) * 0x9e3779b1u);
  x = (x ^ (x >> 16)) * 0x21f0aaadu;
  x = (x ^ (x >> 15)) * 0x735a2d97u;
  return x ^ (x >> 15);
}

void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 dimensions = ivec2(source_dimensions);
  ivec2 physical = dimensions / ivec2(256, 128);
  float source[128];
  float mean = 0.0;
  for (int y = 0; y < 16; y++) {
    for (int x = 0; x < 8; x++) {
      float v = source_sample(cell, ivec2(x, y), dimensions, physical);
      source[y * 8 + x] = v;
      mean += v;
    }
  }
  mean /= 128.0;

  float mu_s[32];
  float var_s[32];
  for (int yr = 0; yr < 8; yr++) {
    int sr0 = (yr * 2) * 8;
    int sr1 = sr0 + 8;
    for (int bx = 0; bx < 4; bx++) {
      int sx = bx * 2;
      vec4 v = vec4(source[sr0 + sx], source[sr0 + sx + 1], source[sr1 + sx], source[sr1 + sx + 1]);
      float mu = (v.x + v.y + v.z + v.w) * 0.25;
      vec4 d = v - mu;
      int blk = yr * 4 + bx;
      mu_s[blk] = mu;
      var_s[blk] = dot(d, d) * 0.25;
    }
  }

  float blocks[16];
  for (int block = 0; block < 16; block++) {
    int bx = (block % 4) * 2;
    int by = (block / 4) * 4;
    float sum = 0.0;
    for (int y = 0; y < 4; y++) {
      int row = (by + y) * 8 + bx;
      sum += source[row] + source[row + 1];
    }
    blocks[block] = sum * 0.125;
  }

  float jxx = 0.0, jxy = 0.0, jyy = 0.0;
  for (int y = 0; y < 16; y++) {
    int up = clamp(y - 1, 0, 15) * 8;
    int mid = y * 8;
    int down = clamp(y + 1, 0, 15) * 8;
    float u_l = source[up], m_l = source[mid], d_l = source[down];
    float u_c = u_l, m_c = m_l, d_c = d_l;
    for (int x = 0; x < 8; x++) {
      int rx = min(x + 1, 7);
      float u_r = source[up + rx], m_r = source[mid + rx], d_r = source[down + rx];
      float gx = (u_r + 2.0 * m_r + d_r) - (u_l + 2.0 * m_l + d_l);
      float gy = (d_l + 2.0 * d_c + d_r) - (u_l + 2.0 * u_c + u_r);
      jxx += gx * gx; jxy += gx * gy; jyy += gy * gy;
      u_l = u_c; m_l = m_c; d_l = d_c;
      u_c = u_r; m_c = m_r; d_c = d_r;
    }
  }
  float norm = max(16.0, jxx + jyy);
  vec3 tensor = vec3(jxx, jxy, jyy) / norm;
  float angle = 0.5 * atan(2.0 * tensor.y, tensor.x - tensor.z);
  int mean_bucket = int(clamp(floor(mean * 16.0), 0.0, 15.0));
  int angle_bucket = ((int(round(angle * 8.0 / 3.14159265359)) % 8 + 8) % 8);

  ivec2 fpos[6] = ivec2[6](ivec2(2, 2), ivec2(6, 2), ivec2(1, 8), ivec2(7, 8), ivec2(2, 14), ivec2(6, 14));
  float features[6];
  for (int i = 0; i < 6; i++) {
    ivec2 p = fpos[i];
    features[i] = (source[(p.y - 1) * 8 + p.x - 1] + source[(p.y - 1) * 8 + p.x] + source[p.y * 8 + p.x - 1] + source[p.y * 8 + p.x]) * 0.25;
  }

  int key = mean_bucket * 8 + angle_bucket;
  int pool_word_base = SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE;
  int pool_count = int(bucket_word(pool_word_base));

  uint shortlist[16];
  float coarse_cost[16];
  int count = 0;
  for (int i = 0; i < 16; i++) {
    coarse_cost[i] = 1e20;
    shortlist[i] = 0u;
  }

  if (pool_count <= 16) {
    count = pool_count;
    for (int i = 0; i < pool_count; i++) {
      shortlist[i] = bucket_word(pool_word_base + 1 + i);
    }
  } else {
    for (int c = 0; c < pool_count; c++) {
      int glyph = int(bucket_word(pool_word_base + 1 + c));
      int word_base = 16 + glyph * 56;
      uvec4 b0 = lut_texel(word_base + 4);
      uvec4 b1 = lut_texel(word_base + 8);
      uvec4 t_f = lut_texel(word_base + 20);
      uvec4 f_1 = lut_texel(word_base + 24);
      uvec4 r_w = lut_texel(word_base + 28);

      vec3 difference = tensor - vec3(uintBitsToFloat(t_f.x), uintBitsToFloat(t_f.y), uintBitsToFloat(t_f.z));
      float score = lambda_edge * dot(difference * difference, vec3(1.0, 2.0, 1.0));
      score += lambda_rate * float(r_w.y & 65535u) / 65535.0;

      vec2 p0 = vec2(blocks[0], blocks[1]) - block_pair(b0.x);
      vec2 p1 = vec2(blocks[2], blocks[3]) - block_pair(b0.y);
      vec2 p2 = vec2(blocks[4], blocks[5]) - block_pair(b0.z);
      vec2 p3 = vec2(blocks[6], blocks[7]) - block_pair(b0.w);
      vec2 p4 = vec2(blocks[8], blocks[9]) - block_pair(b1.x);
      vec2 p5 = vec2(blocks[10], blocks[11]) - block_pair(b1.y);
      vec2 p6 = vec2(blocks[12], blocks[13]) - block_pair(b1.z);
      vec2 p7 = vec2(blocks[14], blocks[15]) - block_pair(b1.w);
      score += dot(p0, p0) + dot(p1, p1) + dot(p2, p2) + dot(p3, p3) +
               dot(p4, p4) + dot(p5, p5) + dot(p6, p6) + dot(p7, p7);

      vec4 df0 = vec4(features[0], features[1], features[2], features[3]) -
                 vec4(uintBitsToFloat(t_f.w), uintBitsToFloat(f_1.x), uintBitsToFloat(f_1.y), uintBitsToFloat(f_1.z));
      vec2 df1 = vec2(features[4], features[5]) - vec2(uintBitsToFloat(f_1.w), uintBitsToFloat(r_w.x));
      score += dot(df0, df0) + dot(df1, df1);

      if (count < 16) {
        shortlist[count] = uint(glyph);
        coarse_cost[count] = score;
        count++;
        continue;
      }
      int worst = 0;
      for (int slot = 1; slot < 16; slot++) {
        if (coarse_cost[slot] > coarse_cost[worst] || (coarse_cost[slot] == coarse_cost[worst] && shortlist[slot] > shortlist[worst])) {
          worst = slot;
        }
      }
      if (score < coarse_cost[worst] || (score == coarse_cost[worst] && uint(glyph) < shortlist[worst])) {
        coarse_cost[worst] = score;
        shortlist[worst] = uint(glyph);
      }
    }
  }

  int glyph_count = int(lut_texel(0).z);
  int cov_base = 16 + glyph_count * 56;
  float best_cost = 1e20, second_cost = 1e20;
  uint best_glyph = 0u;
  for (int candidate = 0; candidate < 16; candidate++) {
    if (candidate >= count) break;
    uint glyph = shortlist[candidate];
    float ssim = local_ssim(source, mu_s, var_s, int(glyph), cov_base);
    int word_base = 16 + int(glyph) * 56;
    uvec4 t_f = lut_texel(word_base + 20);
    uvec4 r_w = lut_texel(word_base + 28);
    vec3 difference = tensor - vec3(uintBitsToFloat(t_f.x), uintBitsToFloat(t_f.y), uintBitsToFloat(t_f.z));
    float edge = dot(difference * difference, vec3(1.0, 2.0, 1.0));
    float rate = float(r_w.y & 65535u) / 65535.0;
    float cost = 1.0 - ssim + lambda_edge * edge + lambda_rate * rate;
    if (cost < best_cost - 1e-7 || (abs(cost - best_cost) <= 1e-7 && glyph < best_glyph)) {
      second_cost = best_cost; best_cost = cost; best_glyph = glyph;
    } else if (cost < second_cost) {
      second_cost = cost;
    }
  }
  uint index = uint(cell.y * 256 + cell.x);
  uint angle_q = uint(clamp(angle / 3.14159265359 + 0.5, 0.0, 1.0) * 65535.0);
  uint confidence = uint(clamp((second_cost - best_cost) / max(0.01, best_cost), 0.0, 1.0) * 255.0);
  result = uvec4(best_glyph, angle_q | (confidence << 16u), fracture_hash(index, best_glyph), floatBitsToUint(best_cost));
}
