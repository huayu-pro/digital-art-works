// Round 11 periodic 3D noise atlas helpers.
//
// The 64^3 volume is packed as an 8 x 8 grid of 64 x 64 tiles in a single
// `rg16float` texture (R = FBM, G = Worley). Sampling wraps *inside* one tile so
// a lookup can never read a neighbouring z-slice. This module is included by
// `depth_strata.wgsl` and `volumetric_godrays.wgsl` (WGSL has no includes, so
// the same helpers are re-declared there).

const NOISE_ATLAS_COLS: u32 = 8u;
const NOISE_ATLAS_TILE: f32 = 64.0;
const NOISE_ATLAS_TILES: f32 = 8.0;

fn noise_wrap_i(v: i32, period: i32) -> i32 {
  let m = v % period;
  return select(m, m + period, m < 0);
}

fn noise_hash3(ix: i32, iy: i32, iz: i32, seed: u32) -> f32 {
  var h = (bitcast<u32>(ix) * 0x8da6b343u) ^ (bitcast<u32>(iy) * 0xd8163841u) ^ (bitcast<u32>(iz) * 0xcb1ab31fu) ^ (seed * 0x9e3779b1u);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  h = h ^ (h >> 15u);
  return f32(h) / 4294967296.0;
}

fn noise_atlas_slice_origin(slice: u32) -> vec2<f32> {
  let s = slice % 64u;
  let col = f32(s % NOISE_ATLAS_COLS);
  let row = f32(s / NOISE_ATLAS_COLS);
  return vec2<f32>(col, row) * NOISE_ATLAS_TILE;
}

// Safe periodic bilinear sample confined to a single tile.
fn noise_sample_atlas(tex: texture_2d<f32>, smp: sampler, slice: u32, uv: vec2<f32>) -> vec2<f32> {
  let origin = noise_atlas_slice_origin(slice);
  let local = fract(uv) * NOISE_ATLAS_TILE;
  let clamped = clamp(local, vec2<f32>(0.5), vec2<f32>(NOISE_ATLAS_TILE - 0.5));
  let dims = vec2<f32>(textureDimensions(tex));
  let atlas_px = origin + clamped;
  return textureSampleLevel(tex, smp, atlas_px / dims, 0.0).rg;
}

// Two-level domain warp of the in-tile coordinate, driven by the same atlas.
fn noise_domain_warp(tex: texture_2d<f32>, smp: sampler, slice: u32, uv: vec2<f32>, time_scroll: vec2<f32>) -> vec2<f32> {
  let base = fract(uv + time_scroll);
  let l1 = noise_sample_atlas(tex, smp, slice, base).rg - vec2<f32>(0.5);
  let mid = fract(base + l1 * 0.35);
  let l2 = noise_sample_atlas(tex, smp, slice, mid).rg - vec2<f32>(0.5);
  return fract(mid + l2 * 0.12);
}

// Trilinear helper across two adjacent z-slices for volumetric integration.
fn noise_sample_volume(tex: texture_2d<f32>, smp: sampler, w: f32, uv: vec2<f32>) -> vec2<f32> {
  let z = fract(w) * 63.0;
  let z0 = u32(floor(z));
  let z1 = (z0 + 1u) % 64u;
  let t = z - floor(z);
  let a = noise_sample_atlas(tex, smp, z0, uv);
  let b = noise_sample_atlas(tex, smp, z1, uv);
  return mix(a, b, t);
}