enable f16;

// Pure WGSL FP16-accelerated 16-Channel Self-Healing NCA (160x90 grid)
// Eliminates GRF register spilling on Gen12LP / Apple / RDNA GPUs while preserving f32 storage ABI.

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

const TILE_W: u32 = 10u;
const TILE_H: u32 = 10u;
const TILE_CELLS: u32 = TILE_W * TILE_H;
var<workgroup> tile_state: array<vec4<f16>, 400>;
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
        tile_state[dst + 0u] = vec4<f16>(state_in[src + 0u]);
        tile_state[dst + 1u] = vec4<f16>(state_in[src + 1u]);
        tile_state[dst + 2u] = vec4<f16>(state_in[src + 2u]);
        tile_state[dst + 3u] = vec4<f16>(state_in[src + 3u]);
      } else {
        tile_state[dst + 0u] = vec4<f16>(0.0h);
        tile_state[dst + 1u] = vec4<f16>(0.0h);
        tile_state[dst + 2u] = vec4<f16>(0.0h);
        tile_state[dst + 3u] = vec4<f16>(0.0h);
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

  var max_alpha = 0.0h;
  for (var dy = 0u; dy < 3u; dy += 1u) {
    let row_base = (cy + dy - 1u) * TILE_W + (cx - 1u);
    max_alpha = max(max_alpha, tile_state[(row_base + 0u) * 4u].w);
    max_alpha = max(max_alpha, tile_state[(row_base + 1u) * 4u].w);
    max_alpha = max(max_alpha, tile_state[(row_base + 2u) * 4u].w);
  }
  if (f32(max_alpha) <= step_u.alive_threshold) {
    state_mid[out_base + 0u] = vec4<f32>(0.0);
    state_mid[out_base + 1u] = vec4<f32>(0.0);
    state_mid[out_base + 2u] = vec4<f32>(0.0);
    state_mid[out_base + 3u] = vec4<f32>(0.0);
    return;
  }

  let s0 = state_in[out_base + 0u];
  let s1 = state_in[out_base + 1u];
  let s2 = state_in[out_base + 2u];
  let s3 = state_in[out_base + 3u];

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

  let p0 = tile_state[center_tile + 0u];
  let p1 = tile_state[center_tile + 1u];
  let p2 = tile_state[center_tile + 2u];
  let p3 = tile_state[center_tile + 3u];

  let h_eighth = 0.125h;
  let h_two = 2.0h;
  let p4 = ((tile_state[tr + 0u] + h_two * tile_state[mr + 0u] + tile_state[br + 0u]) -
            (tile_state[tl + 0u] + h_two * tile_state[ml + 0u] + tile_state[bl + 0u])) * h_eighth;
  let p5 = ((tile_state[tr + 1u] + h_two * tile_state[mr + 1u] + tile_state[br + 1u]) -
            (tile_state[tl + 1u] + h_two * tile_state[ml + 1u] + tile_state[bl + 1u])) * h_eighth;
  let p6 = ((tile_state[tr + 2u] + h_two * tile_state[mr + 2u] + tile_state[br + 2u]) -
            (tile_state[tl + 2u] + h_two * tile_state[ml + 2u] + tile_state[bl + 2u])) * h_eighth;
  let p7 = ((tile_state[tr + 3u] + h_two * tile_state[mr + 3u] + tile_state[br + 3u]) -
            (tile_state[tl + 3u] + h_two * tile_state[ml + 3u] + tile_state[bl + 3u])) * h_eighth;

  let p8 = ((tile_state[bl + 0u] + h_two * tile_state[bc + 0u] + tile_state[br + 0u]) -
            (tile_state[tl + 0u] + h_two * tile_state[tc + 0u] + tile_state[tr + 0u])) * h_eighth;
  let p9 = ((tile_state[bl + 1u] + h_two * tile_state[bc + 1u] + tile_state[br + 1u]) -
            (tile_state[tl + 1u] + h_two * tile_state[tc + 1u] + tile_state[tr + 1u])) * h_eighth;
  let p10 = ((tile_state[bl + 2u] + h_two * tile_state[bc + 2u] + tile_state[br + 2u]) -
             (tile_state[tl + 2u] + h_two * tile_state[tc + 2u] + tile_state[tr + 2u])) * h_eighth;
  let p11 = ((tile_state[bl + 3u] + h_two * tile_state[bc + 3u] + tile_state[br + 3u]) -
             (tile_state[tl + 3u] + h_two * tile_state[tc + 3u] + tile_state[tr + 3u])) * h_eighth;

  var d0 = vec4<f16>(weights[1560u]);
  var d1 = vec4<f16>(weights[1561u]);
  var d2 = vec4<f16>(weights[1562u]);
  var d3 = vec4<f16>(weights[1563u]);

  for (var hb = 0u; hb < 24u; hb += 1u) {
    let bias = vec4<f16>(weights[1152u + hb]);
    let h_base = hb * 4u;

    let w_off0 = (h_base + 0u) * 12u;
    let h0 = max(0.0h, bias.x +
      dot(vec4<f16>(weights[w_off0 + 0u]), p0) + dot(vec4<f16>(weights[w_off0 + 1u]), p1) +
      dot(vec4<f16>(weights[w_off0 + 2u]), p2) + dot(vec4<f16>(weights[w_off0 + 3u]), p3) +
      dot(vec4<f16>(weights[w_off0 + 4u]), p4) + dot(vec4<f16>(weights[w_off0 + 5u]), p5) +
      dot(vec4<f16>(weights[w_off0 + 6u]), p6) + dot(vec4<f16>(weights[w_off0 + 7u]), p7) +
      dot(vec4<f16>(weights[w_off0 + 8u]), p8) + dot(vec4<f16>(weights[w_off0 + 9u]), p9) +
      dot(vec4<f16>(weights[w_off0 + 10u]), p10) + dot(vec4<f16>(weights[w_off0 + 11u]), p11));

    let w_off1 = (h_base + 1u) * 12u;
    let h1 = max(0.0h, bias.y +
      dot(vec4<f16>(weights[w_off1 + 0u]), p0) + dot(vec4<f16>(weights[w_off1 + 1u]), p1) +
      dot(vec4<f16>(weights[w_off1 + 2u]), p2) + dot(vec4<f16>(weights[w_off1 + 3u]), p3) +
      dot(vec4<f16>(weights[w_off1 + 4u]), p4) + dot(vec4<f16>(weights[w_off1 + 5u]), p5) +
      dot(vec4<f16>(weights[w_off1 + 6u]), p6) + dot(vec4<f16>(weights[w_off1 + 7u]), p7) +
      dot(vec4<f16>(weights[w_off1 + 8u]), p8) + dot(vec4<f16>(weights[w_off1 + 9u]), p9) +
      dot(vec4<f16>(weights[w_off1 + 10u]), p10) + dot(vec4<f16>(weights[w_off1 + 11u]), p11));

    let w_off2 = (h_base + 2u) * 12u;
    let h2 = max(0.0h, bias.z +
      dot(vec4<f16>(weights[w_off2 + 0u]), p0) + dot(vec4<f16>(weights[w_off2 + 1u]), p1) +
      dot(vec4<f16>(weights[w_off2 + 2u]), p2) + dot(vec4<f16>(weights[w_off2 + 3u]), p3) +
      dot(vec4<f16>(weights[w_off2 + 4u]), p4) + dot(vec4<f16>(weights[w_off2 + 5u]), p5) +
      dot(vec4<f16>(weights[w_off2 + 6u]), p6) + dot(vec4<f16>(weights[w_off2 + 7u]), p7) +
      dot(vec4<f16>(weights[w_off2 + 8u]), p8) + dot(vec4<f16>(weights[w_off2 + 9u]), p9) +
      dot(vec4<f16>(weights[w_off2 + 10u]), p10) + dot(vec4<f16>(weights[w_off2 + 11u]), p11));

    let w_off3 = (h_base + 3u) * 12u;
    let h3 = max(0.0h, bias.w +
      dot(vec4<f16>(weights[w_off3 + 0u]), p0) + dot(vec4<f16>(weights[w_off3 + 1u]), p1) +
      dot(vec4<f16>(weights[w_off3 + 2u]), p2) + dot(vec4<f16>(weights[w_off3 + 3u]), p3) +
      dot(vec4<f16>(weights[w_off3 + 4u]), p4) + dot(vec4<f16>(weights[w_off3 + 5u]), p5) +
      dot(vec4<f16>(weights[w_off3 + 6u]), p6) + dot(vec4<f16>(weights[w_off3 + 7u]), p7) +
      dot(vec4<f16>(weights[w_off3 + 8u]), p8) + dot(vec4<f16>(weights[w_off3 + 9u]), p9) +
      dot(vec4<f16>(weights[w_off3 + 10u]), p10) + dot(vec4<f16>(weights[w_off3 + 11u]), p11));

    let w2_base = 1176u + h_base * 4u;
    d0 += h0 * vec4<f16>(weights[w2_base + 0u]) + h1 * vec4<f16>(weights[w2_base + 4u]) + h2 * vec4<f16>(weights[w2_base + 8u]) + h3 * vec4<f16>(weights[w2_base + 12u]);
    d1 += h0 * vec4<f16>(weights[w2_base + 1u]) + h1 * vec4<f16>(weights[w2_base + 5u]) + h2 * vec4<f16>(weights[w2_base + 9u]) + h3 * vec4<f16>(weights[w2_base + 13u]);
    d2 += h0 * vec4<f16>(weights[w2_base + 2u]) + h1 * vec4<f16>(weights[w2_base + 6u]) + h2 * vec4<f16>(weights[w2_base + 10u]) + h3 * vec4<f16>(weights[w2_base + 14u]);
    d3 += h0 * vec4<f16>(weights[w2_base + 3u]) + h1 * vec4<f16>(weights[w2_base + 7u]) + h2 * vec4<f16>(weights[w2_base + 11u]) + h3 * vec4<f16>(weights[w2_base + 15u]);
  }

  let scale = step_u.step_scale;
  state_mid[out_base + 0u] = s0 + vec4<f32>(d0) * scale;
  state_mid[out_base + 1u] = s1 + vec4<f32>(d1) * scale;
  state_mid[out_base + 2u] = s2 + vec4<f32>(d2) * scale;
  state_mid[out_base + 3u] = s3 + vec4<f32>(d3) * scale;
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
