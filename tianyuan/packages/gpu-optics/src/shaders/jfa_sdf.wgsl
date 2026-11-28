// Jump Flooding Algorithm (JFA) 2D/2.5D signed distance field generator over the 512x256 optical field.
struct SceneCellOptics {
  emit_packed: vec4<u32>,
  albedo_packed: vec4<u32>,
  flags: u32,
  glyph_id: u32,
  wear: f32,
  fracture_seed: u32,
};

struct JfaUniform {
  field_width: u32,
  field_height: u32,
  grid_width: u32,
  grid_height: u32,
  step_size: u32,
  polarity: f32,
  _pad0: u32,
  _pad1: u32,
  // Round 15 阴阳墨浪: (origin x, origin y, front radius, capillary feather),
  // all in aspect-corrected field space.
  wave_origin: vec4<f32>,
  // (source polarity, target polarity, unused, unused)
  wave_poles: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> scene_optics: array<SceneCellOptics>;
@group(0) @binding(1) var<storage, read> jfa_in: array<u32>;
@group(0) @binding(2) var<storage, read_write> jfa_out: array<u32>;
@group(0) @binding(3) var scene_sdf: texture_storage_2d<r32float, write>;
@group(0) @binding(4) var<uniform> uniforms: JfaUniform;

const INVALID_SEED: u32 = 0xffffffffu;

/**
 * Round 15 — the local polarity at a field position.
 *
 * The inversion is a *front*, not a global flip: the wave sweeps outward from
 * the trigger coordinate over the 750 ms transition. Behind the front the
 * field still carries the source polarity, ahead of it the target polarity,
 * and the capillary bleed at the boundary is a Hermite ramp.
 *
 * The JFA seed set therefore never changes: the boundary of a solid set and
 * of its complement are the same curve. Only the *sign* of the resolved
 * distance is scaled, so the topological flip happens locally, along the
 * moving front, instead of tearing the whole field at one instant.
 */
fn polarity_local(px: f32, py: f32) -> f32 {
  let aspect = f32(uniforms.field_width) / max(1.0, f32(uniforms.field_height));
  let uv = vec2<f32>(px / f32(uniforms.field_width), py / f32(uniforms.field_height));
  let o = uniforms.wave_origin.xy;
  let d = length(vec2<f32>((uv.x - o.x) * aspect, uv.y - o.y));
  let radius = uniforms.wave_origin.z;
  let feather = max(1e-4, uniforms.wave_origin.w);
  let t = clamp((d - (radius - feather)) / (2.0 * feather), 0.0, 1.0);
  let s = t * t * (3.0 - 2.0 * t);
  return mix(uniforms.wave_poles.x, uniforms.wave_poles.y, s);
}

fn is_solid_pixel(px: i32, py: i32) -> bool {
  if (px < 0 || py < 0 || px >= i32(uniforms.field_width) || py >= i32(uniforms.field_height)) {
    return false;
  }
  let cx = u32(px) * uniforms.grid_width / uniforms.field_width;
  let cy = u32(py) * uniforms.grid_height / uniforms.field_height;
  let flags = scene_optics[cy * uniforms.grid_width + cx].flags;
  return (flags & 1u) != 0u;
}

fn pack_seed(x: u32, y: u32) -> u32 {
  return (y << 16u) | (x & 0xffffu);
}

fn unpack_seed(seed: u32) -> vec2<i32> {
  return vec2<i32>(i32(seed & 0xffffu), i32(seed >> 16u));
}

@compute @workgroup_size(8, 8)
fn jfa_seed(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.field_width || id.y >= uniforms.field_height) {
    return;
  }
  let px = i32(id.x);
  let py = i32(id.y);
  let center = is_solid_pixel(px, py);
  let boundary =
    (is_solid_pixel(px - 1, py) != center) ||
    (is_solid_pixel(px + 1, py) != center) ||
    (is_solid_pixel(px, py - 1) != center) ||
    (is_solid_pixel(px, py + 1) != center);
  let idx = id.y * uniforms.field_width + id.x;
  jfa_out[idx] = select(INVALID_SEED, pack_seed(id.x, id.y), center && boundary);
}

@compute @workgroup_size(8, 8)
fn jfa_step(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.field_width || id.y >= uniforms.field_height) {
    return;
  }
  let px = i32(id.x);
  let py = i32(id.y);
  let step_i = i32(uniforms.step_size);
  var best_seed = INVALID_SEED;
  var best_dist2 = 0x7fffffff;

  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let sx = px + dx * step_i;
      let sy = py + dy * step_i;
      if (sx < 0 || sy < 0 || sx >= i32(uniforms.field_width) || sy >= i32(uniforms.field_height)) {
        continue;
      }
      let candidate = jfa_in[u32(sy) * uniforms.field_width + u32(sx)];
      if (candidate == INVALID_SEED) {
        continue;
      }
      let coord = unpack_seed(candidate);
      let d = coord - vec2<i32>(px, py);
      let dist2 = d.x * d.x + d.y * d.y;
      if (dist2 < best_dist2 || (dist2 == best_dist2 && candidate < best_seed)) {
        best_dist2 = dist2;
        best_seed = candidate;
      }
    }
  }
  jfa_out[id.y * uniforms.field_width + id.x] = best_seed;
}

@compute @workgroup_size(8, 8)
fn jfa_resolve(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.field_width || id.y >= uniforms.field_height) {
    return;
  }
  let idx = id.y * uniforms.field_width + id.x;
  let seed = jfa_in[idx];
  var sdf = 1024.0;
  if (seed != INVALID_SEED) {
    let coord = vec2<f32>(unpack_seed(seed));
    let dist = length(coord - vec2<f32>(f32(id.x), f32(id.y)));
    let solid = is_solid_pixel(i32(id.x), i32(id.y));
    sdf = select(dist, -dist, solid);
  }
  // Round 15: `d(p) = d * (1 - 2 h(p))`. The scale is continuous and reaches
  // zero only on the moving wave front, never across the whole field at once.
  let local_p = polarity_local(f32(id.x) + 0.5, f32(id.y) + 0.5);
  let sign_blend = 1.0 - 2.0 * local_p;
  textureStore(scene_sdf, vec2<i32>(id.xy), vec4<f32>(sdf * sign_blend, 0.0, 0.0, 0.0));
}
