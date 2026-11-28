// Round 11 volumetric god-rays (half resolution, 64 fixed steps).
// Light shafts leak through glyph/building occlusion along the dominant RC/GI
// direction, modulated by the periodic 3D field dragged by the wind vector.
// Beer-Lambert transmission stays finite and inside [0,1]; a fully occluded
// column integrates to T = 1 with L = 0 (no fabricated screen-wide beams).

struct VolUniform {
  size: vec2<u32>,
  steps: u32,
  frame: u32,
  wind_scene: f32,
  phase: f32,
  scatter: f32,
  extinction: f32,
  light_dir: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: VolUniform;
@group(0) @binding(1) var glyph_tex: texture_2d<f32>;
@group(0) @binding(2) var noise_atlas: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var out_tex: texture_storage_2d<rgba16float, write>;

const NOISE_ATLAS_COLS: u32 = 8u;
const NOISE_ATLAS_TILE: f32 = 64.0;

fn vol_slice_origin(slice: u32) -> vec2<f32> {
  let s = slice % 64u;
  return vec2<f32>(f32(s % NOISE_ATLAS_COLS), f32(s / NOISE_ATLAS_COLS)) * NOISE_ATLAS_TILE;
}

fn vol_sample_atlas(slice: u32, uv: vec2<f32>) -> vec2<f32> {
  let local = fract(uv) * NOISE_ATLAS_TILE;
  let clamped = clamp(local, vec2<f32>(0.5), vec2<f32>(NOISE_ATLAS_TILE - 0.5));
  let dims = vec2<f32>(textureDimensions(noise_atlas));
  let atlas_px = vol_slice_origin(slice) + clamped;
  return textureSampleLevel(noise_atlas, smp, atlas_px / dims, 0.0).rg;
}

fn vol_sample_slices(w: f32, uv: vec2<f32>) -> vec2<f32> {
  let z = fract(w) * 63.0;
  let z0 = u32(floor(z));
  let z1 = (z0 + 1u) % 64u;
  let t = z - floor(z);
  return mix(vol_sample_atlas(z0, uv), vol_sample_atlas(z1, uv), t);
}

fn luminance(rgb: vec3<f32>) -> f32 {
  return dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.size.x || id.y >= u.size.y) {
    return;
  }
  let uv = (vec2<f32>(f32(id.x), f32(id.y)) + 0.5) / vec2<f32>(u.size);
  // Occlusion proxy: dark glyph/building pixels block the shaft.
  let glyph = textureSampleLevel(glyph_tex, smp, uv, 0.0).rgb;
  let occl = clamp(luminance(glyph), 0.0, 1.0);
  let open = 1.0 - occl;

  let step_span = 1.0 / f32(max(u.steps, 1u));
  let wind_uv = vec2<f32>(u.wind_scene * 0.37, u.wind_scene * 0.19);
  var trans = 1.0;
  var scatter_acc = vec3<f32>(0.0);

  for (var i = 0u; i < u.steps; i++) {
    let t = (f32(i) + 0.5) * step_span;
    // Two-level warped density through the drifting medium.
    let base = uv * 1.3 + wind_uv * t + vec2<f32>(u.phase * 0.05, 0.0);
    let l1 = vol_sample_slices(t * 2.0 + u.phase, base).rg - vec2<f32>(0.5);
    let warped = base + l1 * 0.35;
    let density_n = vol_sample_slices(t * 2.0 + u.phase * 1.7, warped).r;
    // A beam only survives where the column is open; density perturbs it locally.
    let density = clamp(density_n, 0.0, 1.0) * open * (1.0 - t * 0.35);
    let sigma = u.extinction * density;
    let step_trans = exp(-sigma * step_span);
    let light = vec3<f32>(0.92, 0.86, 0.74) * u.scatter * density * trans * (1.0 - step_trans);
    scatter_acc += light;
    trans *= step_trans;
  }

  textureStore(
    out_tex,
    vec2<i32>(id.xy),
    vec4<f32>(scatter_acc, clamp(trans, 0.0, 1.0)),
  );
}