// High-throughput RD ASCII Quantization (@workgroup_size(16, 4) = 4 cells/WG, 16 lanes/cell).
// Compact 128B glyph_fast coarse vectors, 8-fdiv combined-denominator local_ssim on glyph_lut, and Top-4/lane 64->16 bitonic split.
struct OpticsUniform {
  viewport: vec2<u32>, frame_index: u32, active_layer: u32,
  polarity: f32, wear: f32, lambda_edge: f32, lambda_rate: f32,
  atlas_size: vec2<u32>, feature_scale: f32, score_scale: f32,
  optical: vec4<f32>,
};
struct QuantizedCell { glyph_id: u32, angle_confidence: u32, fracture_seed: u32, cost: f32 };
@group(0) @binding(0) var source_texture: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> glyph_lut: array<u32>;
@group(0) @binding(2) var<storage, read> glyph_buckets: array<u32>;
@group(0) @binding(3) var<storage, read_write> quantized: array<QuantizedCell>;
@group(0) @binding(4) var<uniform> uniforms: OpticsUniform;
@group(0) @binding(5) var<storage, read> glyph_fast: array<vec4<f32>>;

const SHELL_POOL_OFFSET: u32 = 8320u;
const SHELL_POOL_STRIDE: u32 = 128u;

var<workgroup> wg_source: array<f32, 4 * 128>;
var<workgroup> wg_mu_s: array<f32, 4 * 32>;
var<workgroup> wg_var_s: array<f32, 4 * 32>;
var<workgroup> wg_blocks: array<vec4<f32>, 4 * 4>;
var<workgroup> wg_tensor: array<vec3<f32>, 4 * 16>;
var<workgroup> wg_features: array<f32, 4 * 6>;
var<workgroup> wg_top_score: array<f32, 4 * 64>;
var<workgroup> wg_top_id: array<u32, 4 * 64>;
var<workgroup> wg_meta: array<u32, 4 * 2>;

fn source_sample(cell: vec2<u32>, point: vec2<i32>, dimensions: vec2<i32>, physical: vec2<i32>) -> f32 {
  let pixel = min(dimensions - vec2<i32>(1), vec2<i32>(cell) * physical + point * (physical - vec2<i32>(1)) / vec2<i32>(7, 15));
  return dot(textureLoad(source_texture, pixel, 0).rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn coarse_score(c_idx: u32, glyph: u32, tensor: vec3<f32>, c_f0: vec4<f32>, c_f1: vec4<f32>) -> f32 {
  let gbase = glyph << 3u;
  let b_base = c_idx * 4u;
  let d0 = wg_blocks[b_base + 0u] - glyph_fast[gbase + 0u];
  let d1 = wg_blocks[b_base + 1u] - glyph_fast[gbase + 1u];
  let d2 = wg_blocks[b_base + 2u] - glyph_fast[gbase + 2u];
  let d3 = wg_blocks[b_base + 3u] - glyph_fast[gbase + 3u];
  let d4 = c_f0 - glyph_fast[gbase + 4u];
  let g5 = glyph_fast[gbase + 5u];
  let g6 = glyph_fast[gbase + 6u];
  let d5 = c_f1.xy - g5.xy;
  let dt = tensor - vec3<f32>(g5.z, g5.w, g6.x);
  return dot(d0, d0) + dot(d1, d1) + dot(d2, d2) + dot(d3, d3) +
    dot(d4, d4) + dot(d5, d5) +
    uniforms.lambda_edge * dot(dt * dt, vec3<f32>(1.0, 2.0, 1.0)) +
    uniforms.lambda_rate * g6.y;
}

fn ssim_block_num_den(
  g: vec4<f32>,
  s_row0: u32,
  s_row1: u32,
  sx: u32,
  mu_s: f32,
  var_s: f32,
) -> vec2<f32> {
  let mu_g = (g.x + g.y + g.z + g.w) * 0.25;
  let dg = g - mu_g;
  let ds = vec4<f32>(
    wg_source[s_row0 + sx],
    wg_source[s_row0 + sx + 1u],
    wg_source[s_row1 + sx],
    wg_source[s_row1 + sx + 1u],
  ) - mu_s;
  let num = (2.0 * mu_s * mu_g + 0.0001) * (2.0 * (dot(ds, dg) * 0.25) + 0.0009);
  let den = (mu_s * mu_s + mu_g * mu_g + 0.0001) * (var_s + dot(dg, dg) * 0.25 + 0.0009);
  return vec2<f32>(num, den);
}

fn local_ssim(c_idx: u32, src_base: u32, glyph: u32) -> f32 {
  let cov_word_base = 16u + glyph_lut[2] * 56u + glyph * 32u;
  let stat_base = c_idx * 32u;
  var score = 0.0;
  for (var yr = 0u; yr < 8u; yr++) {
    let y = yr * 2u;
    let r0a = unpack4x8unorm(glyph_lut[cov_word_base + y * 2u]);
    let r0b = unpack4x8unorm(glyph_lut[cov_word_base + y * 2u + 1u]);
    let r1a = unpack4x8unorm(glyph_lut[cov_word_base + (y + 1u) * 2u]);
    let r1b = unpack4x8unorm(glyph_lut[cov_word_base + (y + 1u) * 2u + 1u]);
    let s_row0 = src_base + y * 8u;
    let s_row1 = s_row0 + 8u;
    let b0 = stat_base + yr * 4u;

    let p0 = ssim_block_num_den(vec4<f32>(r0a.x, r0a.y, r1a.x, r1a.y), s_row0, s_row1, 0u, wg_mu_s[b0 + 0u], wg_var_s[b0 + 0u]);
    let p1 = ssim_block_num_den(vec4<f32>(r0a.z, r0a.w, r1a.z, r1a.w), s_row0, s_row1, 2u, wg_mu_s[b0 + 1u], wg_var_s[b0 + 1u]);
    let p2 = ssim_block_num_den(vec4<f32>(r0b.x, r0b.y, r1b.x, r1b.y), s_row0, s_row1, 4u, wg_mu_s[b0 + 2u], wg_var_s[b0 + 2u]);
    let p3 = ssim_block_num_den(vec4<f32>(r0b.z, r0b.w, r1b.z, r1b.w), s_row0, s_row1, 6u, wg_mu_s[b0 + 3u], wg_var_s[b0 + 3u]);

    let n01 = p0.x * p1.y + p1.x * p0.y;
    let d01 = p0.y * p1.y;
    let n23 = p2.x * p3.y + p3.x * p2.y;
    let d23 = p2.y * p3.y;
    score += (n01 * d23 + n23 * d01) / (d01 * d23);
  }
  return score / 32.0;
}

fn fracture_hash(index: u32, glyph: u32) -> u32 {
  var x = index ^ ((glyph + 1u) * 0x9e3779b1u);
  x = (x ^ (x >> 16u)) * 0x21f0aaadu;
  x = (x ^ (x >> 15u)) * 0x735a2d97u;
  return x ^ (x >> 15u);
}

fn bitonic_swap64(base: u32, a: u32, b: u32, ascending: bool) {
  let sa = wg_top_score[base + a];
  let sb = wg_top_score[base + b];
  let ia = wg_top_id[base + a];
  let ib = wg_top_id[base + b];
  let a_less = (sa < sb) || (sa == sb && ia < ib);
  if (a_less != ascending) {
    wg_top_score[base + a] = sb;
    wg_top_score[base + b] = sa;
    wg_top_id[base + a] = ib;
    wg_top_id[base + b] = ia;
  }
}

@compute @workgroup_size(16, 4)
fn main(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) local_id: vec3<u32>,
) {
  let lane = local_id.x;
  let c_idx = local_id.y;
  let cell = vec2<u32>(wg_id.x, wg_id.y * 4u + c_idx);
  let valid_cell = cell.x < 256u && cell.y < 128u;
  let src_base = c_idx * 128u;
  let dimensions = vec2<i32>(textureDimensions(source_texture));
  let physical = dimensions / vec2<i32>(256, 128);

  let lx = i32(lane & 7u);
  let ly_base = i32(lane >> 3u);
  if (valid_cell) {
    for (var r = 0; r < 8; r++) {
      let py = r * 2 + ly_base;
      wg_source[src_base + u32(py * 8 + lx)] = source_sample(cell, vec2<i32>(lx, py), dimensions, physical);
    }
  }
  workgroupBarrier();

  let stat_base = c_idx * 32u;
  for (var b = 0u; b < 2u; b++) {
    let blk = lane * 2u + b;
    let bx = (blk % 4u) * 2u;
    let by = (blk / 4u) * 2u;
    let r0 = src_base + by * 8u + bx;
    let r1 = r0 + 8u;
    let v = vec4<f32>(wg_source[r0], wg_source[r0 + 1u], wg_source[r1], wg_source[r1 + 1u]);
    let mu = (v.x + v.y + v.z + v.w) * 0.25;
    let d = v - mu;
    wg_mu_s[stat_base + blk] = mu;
    wg_var_s[stat_base + blk] = dot(d, d) * 0.25;
  }

  let bx = (lane % 4u) * 2u;
  let by = (lane / 4u) * 4u;
  var blk_sum = 0.0;
  for (var dy = 0u; dy < 4u; dy++) {
    let idx = src_base + (by + dy) * 8u + bx;
    blk_sum += wg_source[idx] + wg_source[idx + 1u];
  }
  let b_row = lane / 4u;
  let b_col = lane % 4u;
  wg_blocks[c_idx * 4u + b_row][b_col] = blk_sum * 0.125;

  if (lane < 6u) {
    let positions = array<vec2<u32>, 6>(
      vec2<u32>(2u, 2u), vec2<u32>(6u, 2u),
      vec2<u32>(1u, 8u), vec2<u32>(7u, 8u),
      vec2<u32>(2u, 14u), vec2<u32>(6u, 14u),
    );
    let pt = positions[lane];
    wg_features[c_idx * 6u + lane] = (
      wg_source[src_base + (pt.y - 1u) * 8u + pt.x - 1u] +
      wg_source[src_base + (pt.y - 1u) * 8u + pt.x] +
      wg_source[src_base + pt.y * 8u + pt.x - 1u] +
      wg_source[src_base + pt.y * 8u + pt.x]
    ) * 0.25;
  }

  let y_i = i32(lane);
  let up = src_base + u32(clamp(y_i - 1, 0, 15)) * 8u;
  let mid = src_base + lane * 8u;
  let down = src_base + u32(clamp(y_i + 1, 0, 15)) * 8u;
  var u_l = wg_source[up]; var m_l = wg_source[mid]; var d_l = wg_source[down];
  var u_c = u_l; var m_c = m_l; var d_c = d_l;
  var r_jxx = 0.0; var r_jxy = 0.0; var r_jyy = 0.0;
  for (var x = 0; x < 8; x++) {
    let rx = u32(min(x + 1, 7));
    let u_r = wg_source[up + rx];
    let m_r = wg_source[mid + rx];
    let d_r = wg_source[down + rx];
    let gx = (u_r + 2.0 * m_r + d_r) - (u_l + 2.0 * m_l + d_l);
    let gy = (d_l + 2.0 * d_c + d_r) - (u_l + 2.0 * u_c + u_r);
    r_jxx += gx * gx; r_jxy += gx * gy; r_jyy += gy * gy;
    u_l = u_c; m_l = m_c; d_l = d_c;
    u_c = u_r; m_c = m_r; d_c = d_r;
  }
  wg_tensor[c_idx * 16u + lane] = vec3<f32>(r_jxx, r_jxy, r_jyy);
  workgroupBarrier();

  var t_acc = vec3<f32>(0.0);
  for (var i = 0u; i < 16u; i++) {
    t_acc += wg_tensor[c_idx * 16u + i];
  }
  let norm = max(16.0, t_acc.x + t_acc.z);
  let tensor = t_acc / norm;
  let angle = 0.5 * atan2(2.0 * tensor.y, tensor.x - tensor.z);

  if (lane == 0u) {
    var mean = 0.0;
    for (var i = 0u; i < 128u; i++) {
      mean += wg_source[src_base + i];
    }
    mean /= 128.0;
    let mb = u32(clamp(floor(mean * 16.0), 0.0, 15.0));
    let ab = u32((i32(round(angle * 8.0 / 3.14159265359)) % 8 + 8) % 8);
    let key = mb * 8u + ab;
    wg_meta[c_idx * 2u + 0u] = glyph_buckets[SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE];
    wg_meta[c_idx * 2u + 1u] = key;
  }
  workgroupBarrier();

  let pool_count = wg_meta[c_idx * 2u + 0u];
  let key = wg_meta[c_idx * 2u + 1u];
  let pool_base = SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE + 1u;
  let top_base = c_idx * 64u;
  let f_base = c_idx * 6u;
  let c_f0 = vec4<f32>(wg_features[f_base + 0u], wg_features[f_base + 1u], wg_features[f_base + 2u], wg_features[f_base + 3u]);
  let c_f1 = vec4<f32>(wg_features[f_base + 4u], wg_features[f_base + 5u], 0.0, 0.0);

  var s0 = 1e20; var g0 = 0xffffffffu;
  var s1 = 1e20; var g1 = 0xffffffffu;
  var s2 = 1e20; var g2 = 0xffffffffu;
  var s3 = 1e20; var g3 = 0xffffffffu;

  if (valid_cell && pool_count > 16u) {
    for (var k = 0u; k < 8u; k++) {
      let idx = lane + k * 16u;
      if (idx >= pool_count) { break; }
      let glyph = glyph_buckets[pool_base + idx];
      let s = coarse_score(c_idx, glyph, tensor, c_f0, c_f1);
      if (s < s0 || (s == s0 && glyph < g0)) {
        s3 = s2; g3 = g2; s2 = s1; g2 = g1; s1 = s0; g1 = g0; s0 = s; g0 = glyph;
      } else if (s < s1 || (s == s1 && glyph < g1)) {
        s3 = s2; g3 = g2; s2 = s1; g2 = g1; s1 = s; g1 = glyph;
      } else if (s < s2 || (s == s2 && glyph < g2)) {
        s3 = s2; g3 = g2; s2 = s; g2 = glyph;
      } else if (s < s3 || (s == s3 && glyph < g3)) {
        s3 = s; g3 = glyph;
      }
    }
  } else if (valid_cell && lane < pool_count) {
    s0 = f32(lane);
    g0 = glyph_buckets[pool_base + lane];
  }

  let flip = (lane & 1u) != 0u;
  let w_off = top_base + lane * 4u;
  wg_top_score[w_off + 0u] = select(s0, s3, flip);
  wg_top_id[w_off + 0u] = select(g0, g3, flip);
  wg_top_score[w_off + 1u] = select(s1, s2, flip);
  wg_top_id[w_off + 1u] = select(g1, g2, flip);
  wg_top_score[w_off + 2u] = select(s2, s1, flip);
  wg_top_id[w_off + 2u] = select(g2, g1, flip);
  wg_top_score[w_off + 3u] = select(s3, s0, flip);
  wg_top_id[w_off + 3u] = select(g3, g0, flip);
  workgroupBarrier();

  for (var k = 8u; k <= 32u; k <<= 1u) {
    for (var j = k >> 1u; j > 0u; j >>= 1u) {
      let low_mask = j - 1u;
      let a0 = ((lane & ~low_mask) << 1u) | (lane & low_mask);
      bitonic_swap64(top_base, a0, a0 | j, (a0 & k) == 0u);
      let p1 = lane + 16u;
      let a1 = ((p1 & ~low_mask) << 1u) | (p1 & low_mask);
      bitonic_swap64(top_base, a1, a1 | j, (a1 & k) == 0u);
      workgroupBarrier();
    }
  }
  bitonic_swap64(top_base, lane, lane + 32u, true);
  bitonic_swap64(top_base, lane + 16u, lane + 48u, true);
  workgroupBarrier();
  bitonic_swap64(top_base, lane, lane + 16u, true);
  workgroupBarrier();

  var my_cost = 1e20;
  let my_glyph = wg_top_id[top_base + lane];
  if (valid_cell && my_glyph != 0xffffffffu) {
    let ssim = local_ssim(c_idx, src_base, my_glyph);
    let tr = glyph_fast[(my_glyph << 3u) + 7u];
    let difference = tensor - tr.xyz;
    let edge = dot(difference * difference, vec3<f32>(1.0, 2.0, 1.0));
    my_cost = 1.0 - ssim + uniforms.lambda_edge * edge + uniforms.lambda_rate * tr.w;
  }
  wg_top_score[top_base + lane] = my_cost;
  workgroupBarrier();

  if (valid_cell && lane == 0u) {
    let index = cell.y * 256u + cell.x;
    var best_cost = 1e20; var second_cost = 1e20; var best_glyph = 0u;
    for (var i = 0u; i < 16u; i++) {
      let glyph = wg_top_id[top_base + i];
      if (glyph == 0xffffffffu) { continue; }
      let cost = wg_top_score[top_base + i];
      if (cost < best_cost - 1e-7 || (abs(cost - best_cost) <= 1e-7 && glyph < best_glyph)) {
        second_cost = best_cost; best_cost = cost; best_glyph = glyph;
      } else if (cost < second_cost) {
        second_cost = cost;
      }
    }
    if (pool_count == 0u) { best_cost = 1.0; second_cost = 2.0; }
    quantized[index].glyph_id = best_glyph;
    let angle_q = u32(clamp(angle / 3.14159265359 + 0.5, 0.0, 1.0) * 65535.0);
    let confidence = u32(clamp((second_cost - best_cost) / max(0.01, best_cost), 0.0, 1.0) * 255.0);
    quantized[index].angle_confidence = angle_q | (confidence << 16u);
    quantized[index].fracture_seed = fracture_hash(index, best_glyph);
    quantized[index].cost = best_cost;
  }
}
