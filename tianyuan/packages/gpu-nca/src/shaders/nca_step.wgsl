// Pure WGSL 16-Channel Self-Healing Neural Cellular Automata (160x90 grid)
// Mordvintsev et al. Growing + Persistent + Regenerating NCA:
//   - Perception: 3x3 Identity + SobelX(/8) + SobelY(/8) -> 48 channels in workgroup shared memory
//   - Update MLP: Conv1x1(48 -> 96) + ReLU -> Conv1x1(96 -> 16), 6,256 params
//   - Stochastic async mask: p = 0.5 via deterministic 64-bit PCG-style hash
//   - Alive masking: 3x3 max(alpha) > alive_threshold (pre & post update)

struct NcaStepUniform {
  grid_width: u32,
  grid_height: u32,
  step_index: u32,
  flags: u32,
  seed_lo: u32,
  seed_hi: u32,
  stream_lo: u32,
  stream_hi: u32,
  fire_rate: f32,
  alive_threshold: f32,
  step_scale: f32,
  scar_decay: f32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
  _pad3: u32,
};

struct NcaDamageUniform {
  grid_width: u32,
  grid_height: u32,
  shape_kind: u32,
  seed: u32,
  p0x: f32,
  p0y: f32,
  p1x: f32,
  p1y: f32,
  radius: f32,
  scar_amplitude: f32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
  _pad3: u32,
  _pad4: u32,
  _pad5: u32,
};

@group(0) @binding(0) var<storage, read> state_in: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read_write> state_mid: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> state_out: array<vec4<f32>>;
@group(0) @binding(3) var<uniform> weights: array<vec4<f32>, 1564>;
@group(0) @binding(4) var<uniform> step_u: NcaStepUniform;

@group(1) @binding(0) var<uniform> damage_u: NcaDamageUniform;

// Workgroup tile: 8x8 inner cells + 1-cell halo = 10x10 cells x 4 vec4 = 400 vec4 (6,400 bytes)
const TILE_W: u32 = 10u;
const TILE_H: u32 = 10u;
const TILE_CELLS: u32 = TILE_W * TILE_H;
var<workgroup> tile_state: array<vec4<f32>, 400>;
var<workgroup> tile_alpha: array<f32, 100>;

fn pcg_hash_f32(cell_idx: u32, step_idx: u32, seed_lo: u32, seed_hi: u32) -> f32 {
  var lo = cell_idx ^ seed_lo ^ (step_idx * 0x9e3779b9u);
  var hi = (cell_idx * 0x85ebca6bu) ^ seed_hi ^ ((step_idx + 1u) * 0xc2b2ae35u);
  lo = (lo ^ (lo >> 16u)) * 0x7feb352du;
  hi = (hi ^ (hi >> 15u)) * 0x846ca68bu;
  let mixed = (lo ^ hi ^ (lo >> 16u) ^ (hi >> 13u)) * 0x27d4eb2du;
  let final_bits = mixed ^ (mixed >> 15u);
  return f32(final_bits & 0x00ffffffu) * (1.0 / 16777216.0);
}

fn pcg_signed_f32(cell_idx: u32, channel: u32, seed: u32) -> f32 {
  let u = pcg_hash_f32(cell_idx, channel, seed, seed ^ 0xa5a55a5au);
  return u * 2.0 - 1.0;
}

@compute @workgroup_size(8, 8)
fn nca_step_mlp(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) local_id: vec3<u32>,
) {
  let lid = local_id.y * 8u + local_id.x;
  let origin_x = i32(wg_id.x * 8u) - 1;
  let origin_y = i32(wg_id.y * 8u) - 1;
  let gw = i32(step_u.grid_width);
  let gh = i32(step_u.grid_height);

  // Collaborative 10x10 tile load (64 threads -> 100 cells in 2 passes)
  for (var pass_idx = 0u; pass_idx < 2u; pass_idx += 1u) {
    let tile_idx = lid + pass_idx * 64u;
    if (tile_idx < TILE_CELLS) {
      let tx = i32(tile_idx % TILE_W);
      let ty = i32(tile_idx / TILE_W);
      let gx = origin_x + tx;
      let gy = origin_y + ty;
      let dst = tile_idx * 4u;
      if (gx >= 0 && gx < gw && gy >= 0 && gy < gh) {
        let src = (u32(gy) * step_u.grid_width + u32(gx)) * 4u;
        tile_state[dst + 0u] = state_in[src + 0u];
        tile_state[dst + 1u] = state_in[src + 1u];
        tile_state[dst + 2u] = state_in[src + 2u];
        tile_state[dst + 3u] = state_in[src + 3u];
      } else {
        tile_state[dst + 0u] = vec4<f32>(0.0);
        tile_state[dst + 1u] = vec4<f32>(0.0);
        tile_state[dst + 2u] = vec4<f32>(0.0);
        tile_state[dst + 3u] = vec4<f32>(0.0);
      }
    }
  }
  workgroupBarrier();

  let gx_u = wg_id.x * 8u + local_id.x;
  let gy_u = wg_id.y * 8u + local_id.y;
  if (gx_u >= step_u.grid_width || gy_u >= step_u.grid_height) {
    return;
  }

  let cell_idx = gy_u * step_u.grid_width + gx_u;
  let out_base = cell_idx * 4u;
  let cx = local_id.x + 1u;
  let cy = local_id.y + 1u;
  let center_tile = (cy * TILE_W + cx) * 4u;

  var max_alpha = 0.0;
  for (var dy = 0u; dy < 3u; dy += 1u) {
    let row_base = (cy + dy - 1u) * TILE_W + (cx - 1u);
    max_alpha = max(max_alpha, tile_state[(row_base + 0u) * 4u].w);
    max_alpha = max(max_alpha, tile_state[(row_base + 1u) * 4u].w);
    max_alpha = max(max_alpha, tile_state[(row_base + 2u) * 4u].w);
  }
  if (max_alpha <= step_u.alive_threshold) {
    state_mid[out_base + 0u] = vec4<f32>(0.0);
    state_mid[out_base + 1u] = vec4<f32>(0.0);
    state_mid[out_base + 2u] = vec4<f32>(0.0);
    state_mid[out_base + 3u] = vec4<f32>(0.0);
    return;
  }

  let s0 = tile_state[center_tile + 0u];
  let s1 = tile_state[center_tile + 1u];
  let s2 = tile_state[center_tile + 2u];
  let s3 = tile_state[center_tile + 3u];

  let rand_u = pcg_hash_f32(cell_idx, step_u.step_index, step_u.seed_lo, step_u.seed_hi);
  if (rand_u >= step_u.fire_rate) {
    state_mid[out_base + 0u] = s0;
    state_mid[out_base + 1u] = s1;
    state_mid[out_base + 2u] = s2;
    state_mid[out_base + 3u] = s3;
    return;
  }

  let tl = ((cy - 1u) * TILE_W + (cx - 1u)) * 4u;
  let tc = ((cy - 1u) * TILE_W + cx) * 4u;
  let tr = ((cy - 1u) * TILE_W + (cx + 1u)) * 4u;
  let ml = (cy * TILE_W + (cx - 1u)) * 4u;
  let mr = (cy * TILE_W + (cx + 1u)) * 4u;
  let bl = ((cy + 1u) * TILE_W + (cx - 1u)) * 4u;
  let bc = ((cy + 1u) * TILE_W + cx) * 4u;
  let br = ((cy + 1u) * TILE_W + (cx + 1u)) * 4u;

  let p0 = s0;
  let p1 = s1;
  let p2 = s2;
  let p3 = s3;

  let p4 = ((tile_state[tr + 0u] + 2.0 * tile_state[mr + 0u] + tile_state[br + 0u]) -
            (tile_state[tl + 0u] + 2.0 * tile_state[ml + 0u] + tile_state[bl + 0u])) * 0.125;
  let p5 = ((tile_state[tr + 1u] + 2.0 * tile_state[mr + 1u] + tile_state[br + 1u]) -
            (tile_state[tl + 1u] + 2.0 * tile_state[ml + 1u] + tile_state[bl + 1u])) * 0.125;
  let p6 = ((tile_state[tr + 2u] + 2.0 * tile_state[mr + 2u] + tile_state[br + 2u]) -
            (tile_state[tl + 2u] + 2.0 * tile_state[ml + 2u] + tile_state[bl + 2u])) * 0.125;
  let p7 = ((tile_state[tr + 3u] + 2.0 * tile_state[mr + 3u] + tile_state[br + 3u]) -
            (tile_state[tl + 3u] + 2.0 * tile_state[ml + 3u] + tile_state[bl + 3u])) * 0.125;

  let p8 = ((tile_state[bl + 0u] + 2.0 * tile_state[bc + 0u] + tile_state[br + 0u]) -
            (tile_state[tl + 0u] + 2.0 * tile_state[tc + 0u] + tile_state[tr + 0u])) * 0.125;
  let p9 = ((tile_state[bl + 1u] + 2.0 * tile_state[bc + 1u] + tile_state[br + 1u]) -
            (tile_state[tl + 1u] + 2.0 * tile_state[tc + 1u] + tile_state[tr + 1u])) * 0.125;
  let p10 = ((tile_state[bl + 2u] + 2.0 * tile_state[bc + 2u] + tile_state[br + 2u]) -
             (tile_state[tl + 2u] + 2.0 * tile_state[tc + 2u] + tile_state[tr + 2u])) * 0.125;
  let p11 = ((tile_state[bl + 3u] + 2.0 * tile_state[bc + 3u] + tile_state[br + 3u]) -
             (tile_state[tl + 3u] + 2.0 * tile_state[tc + 3u] + tile_state[tr + 3u])) * 0.125;

  var d0 = weights[1560u];
  var d1 = weights[1561u];
  var d2 = weights[1562u];
  var d3 = weights[1563u];

  for (var hb = 0u; hb < 24u; hb += 1u) {
    let bias = weights[1152u + hb];
    let h_base = hb * 4u;
    var h = vec4<f32>(0.0);

    for (var k = 0u; k < 4u; k += 1u) {
      let w_off = (h_base + k) * 12u;
      var acc = dot(weights[w_off + 0u], p0) + dot(weights[w_off + 1u], p1);
      acc += dot(weights[w_off + 2u], p2) + dot(weights[w_off + 3u], p3);
      acc += dot(weights[w_off + 4u], p4) + dot(weights[w_off + 5u], p5);
      acc += dot(weights[w_off + 6u], p6) + dot(weights[w_off + 7u], p7);
      acc += dot(weights[w_off + 8u], p8) + dot(weights[w_off + 9u], p9);
      acc += dot(weights[w_off + 10u], p10) + dot(weights[w_off + 11u], p11);
      h[k] = max(0.0, acc + bias[k]);
    }

    if (h.x > 0.0) {
      let w2_0 = 1176u + (h_base + 0u) * 4u;
      d0 += h.x * weights[w2_0 + 0u];
      d1 += h.x * weights[w2_0 + 1u];
      d2 += h.x * weights[w2_0 + 2u];
      d3 += h.x * weights[w2_0 + 3u];
    }
    if (h.y > 0.0) {
      let w2_1 = 1176u + (h_base + 1u) * 4u;
      d0 += h.y * weights[w2_1 + 0u];
      d1 += h.y * weights[w2_1 + 1u];
      d2 += h.y * weights[w2_1 + 2u];
      d3 += h.y * weights[w2_1 + 3u];
    }
    if (h.z > 0.0) {
      let w2_2 = 1176u + (h_base + 2u) * 4u;
      d0 += h.z * weights[w2_2 + 0u];
      d1 += h.z * weights[w2_2 + 1u];
      d2 += h.z * weights[w2_2 + 2u];
      d3 += h.z * weights[w2_2 + 3u];
    }
    if (h.w > 0.0) {
      let w2_3 = 1176u + (h_base + 3u) * 4u;
      d0 += h.w * weights[w2_3 + 0u];
      d1 += h.w * weights[w2_3 + 1u];
      d2 += h.w * weights[w2_3 + 2u];
      d3 += h.w * weights[w2_3 + 3u];
    }
  }

  let scale = step_u.step_scale;
  state_mid[out_base + 0u] = s0 + d0 * scale;
  state_mid[out_base + 1u] = s1 + d1 * scale;
  state_mid[out_base + 2u] = s2 + d2 * scale;
  state_mid[out_base + 3u] = s3 + d3 * scale;
}

@compute @workgroup_size(8, 8)
fn nca_alive_mask(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) local_id: vec3<u32>,
) {
  let lid = local_id.y * 8u + local_id.x;
  let origin_x = i32(wg_id.x * 8u) - 1;
  let origin_y = i32(wg_id.y * 8u) - 1;
  let gw = i32(step_u.grid_width);
  let gh = i32(step_u.grid_height);

  for (var pass_idx = 0u; pass_idx < 2u; pass_idx += 1u) {
    let tile_idx = lid + pass_idx * 64u;
    if (tile_idx < TILE_CELLS) {
      let tx = i32(tile_idx % TILE_W);
      let ty = i32(tile_idx / TILE_W);
      let gx = origin_x + tx;
      let gy = origin_y + ty;
      if (gx >= 0 && gx < gw && gy >= 0 && gy < gh) {
        let src = (u32(gy) * step_u.grid_width + u32(gx)) * 4u;
        tile_alpha[tile_idx] = state_mid[src].w;
      } else {
        tile_alpha[tile_idx] = 0.0;
      }
    }
  }
  workgroupBarrier();

  let gx_u = wg_id.x * 8u + local_id.x;
  let gy_u = wg_id.y * 8u + local_id.y;
  if (gx_u >= step_u.grid_width || gy_u >= step_u.grid_height) {
    return;
  }

  let cx = local_id.x + 1u;
  let cy = local_id.y + 1u;
  var post_max = 0.0;
  for (var dy = 0u; dy < 3u; dy += 1u) {
    let row_base = (cy + dy - 1u) * TILE_W + (cx - 1u);
    post_max = max(post_max, tile_alpha[row_base + 0u]);
    post_max = max(post_max, tile_alpha[row_base + 1u]);
    post_max = max(post_max, tile_alpha[row_base + 2u]);
  }

  let cell_idx = gy_u * step_u.grid_width + gx_u;
  let base = cell_idx * 4u;
  if (post_max > step_u.alive_threshold) {
    state_out[base + 0u] = state_mid[base + 0u];
    state_out[base + 1u] = state_mid[base + 1u];
    state_out[base + 2u] = state_mid[base + 2u];
    state_out[base + 3u] = state_mid[base + 3u];
  } else {
    state_out[base + 0u] = vec4<f32>(0.0);
    state_out[base + 1u] = vec4<f32>(0.0);
    state_out[base + 2u] = vec4<f32>(0.0);
    state_out[base + 3u] = vec4<f32>(0.0);
  }
}

@compute @workgroup_size(8, 8)
fn nca_damage(
  @builtin(global_invocation_id) gid: vec3<u32>,
) {
  if (gid.x >= damage_u.grid_width || gid.y >= damage_u.grid_height) {
    return;
  }
  let p = vec2<f32>(f32(gid.x), f32(gid.y));
  var dist = 1e6;

  if (damage_u.shape_kind == 0u) {
    dist = length(p - vec2<f32>(damage_u.p0x, damage_u.p0y)) - damage_u.radius;
  } else if (damage_u.shape_kind == 1u) {
    let a = vec2<f32>(damage_u.p0x, damage_u.p0y);
    let b = vec2<f32>(damage_u.p1x, damage_u.p1y);
    let ab = b - a;
    let len2 = max(1e-6, dot(ab, ab));
    let t = clamp(dot(p - a, ab) / len2, 0.0, 1.0);
    dist = length(p - (a + ab * t)) - damage_u.radius;
  } else {
    let inside_x = p.x >= damage_u.p0x && p.x <= damage_u.p1x;
    let inside_y = p.y >= damage_u.p0y && p.y <= damage_u.p1y;
    if (inside_x && inside_y) {
      dist = -1.0;
    } else {
      let dx = max(damage_u.p0x - p.x, max(0.0, p.x - damage_u.p1x));
      let dy = max(damage_u.p0y - p.y, max(0.0, p.y - damage_u.p1y));
      dist = sqrt(dx * dx + dy * dy);
    }
  }

  let cell_idx = gid.y * damage_u.grid_width + gid.x;
  let base = cell_idx * 4u;
  if (dist <= 0.0) {
    state_out[base + 0u] = vec4<f32>(0.0);
    state_out[base + 1u] = vec4<f32>(0.0);
    state_out[base + 2u] = vec4<f32>(0.0);
    state_out[base + 3u] = vec4<f32>(0.0);
  } else if (dist <= 2.0 && damage_u.scar_amplitude > 0.0) {
    let amp = damage_u.scar_amplitude * (1.0 - dist * 0.5);
    let cur = state_out[base + 0u];
    if (cur.w > 0.1) {
      state_out[base + 1u] += vec4<f32>(
        pcg_signed_f32(cell_idx, 4u, damage_u.seed),
        pcg_signed_f32(cell_idx, 5u, damage_u.seed),
        pcg_signed_f32(cell_idx, 6u, damage_u.seed),
        pcg_signed_f32(cell_idx, 7u, damage_u.seed),
      ) * amp;
    }
  }
}
