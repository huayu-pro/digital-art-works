// Round 13 editorial HUD: one instanced draw for every guide glyph and mark.
//
// The layer lives on its own canvas at full device resolution, decoupled from
// the world camera. Glyphs are multi-channel signed distance fields (msdfgen,
// Noto Serif SC); hairlines, rings, discs, the vernier triangle and the
// rice-paper veils are analytic coverage functions. Output is premultiplied.

struct EditorialUniforms {
  // css width, css height, device pixel ratio, time (s)
  viewport: vec4<f32>,
  // unfold centre x (css px), half width (css px), feather (css px), enabled
  reveal: vec4<f32>,
  // layer alpha, unused x3
  misc: vec4<f32>,
};

struct EditorialInstance {
  rect: vec4<f32>,
  params: vec4<f32>,
  color: vec4<f32>,
  // kind, glyph range in device px, glyph weight in device px, group
  extra: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: EditorialUniforms;
@group(0) @binding(1) var atlas_tex: texture_2d<f32>;
@group(0) @binding(2) var atlas_samp: sampler;
@group(0) @binding(3) var<storage, read> instances: array<EditorialInstance>;
// Round 14 vellum: the live world frame, sampled under the paper sheet.
@group(0) @binding(4) var world_tex: texture_2d<f32>;
@group(0) @binding(5) var world_samp: sampler;

const KIND_GLYPH: u32 = 0u;
const KIND_RULE: u32 = 1u;
const KIND_RING: u32 = 2u;
const KIND_DISC: u32 = 3u;
const KIND_TRIANGLE: u32 = 4u;
const KIND_VELLUM: u32 = 6u;
const GROUP_ATLAS: f32 = 1.0;

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) local_px: vec2<f32>,
  @location(2) css_pos: vec2<f32>,
  @location(3) @interpolate(flat) half_px: vec2<f32>,
  @location(4) @interpolate(flat) uv_per_px: vec2<f32>,
  @location(5) @interpolate(flat) color: vec4<f32>,
  @location(6) @interpolate(flat) params: vec4<f32>,
  @location(7) @interpolate(flat) extra: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) index: u32) -> VsOut {
  let inst = instances[index];
  let dpr = u.viewport.z;
  let kind = u32(inst.extra.x + 0.5);
  // Analytic marks get 1.5 device px of room for their antialiased rim;
  // glyph quads already include the distance range.
  let pad = select(1.5 / dpr, 0.0, kind == KIND_GLYPH);
  let corner = vec2<f32>(f32(vertex & 1u), f32((vertex >> 1u) & 1u));
  let origin = inst.rect.xy - vec2<f32>(pad);
  let extent = inst.rect.zw + vec2<f32>(2.0 * pad);
  let css = origin + corner * extent;
  var out: VsOut;
  out.position = vec4<f32>(css.x / u.viewport.x * 2.0 - 1.0, 1.0 - css.y / u.viewport.y * 2.0, 0.0, 1.0);
  out.uv = mix(inst.params.xy, inst.params.zw, corner);
  out.local_px = (css - (inst.rect.xy + inst.rect.zw * 0.5)) * dpr;
  out.css_pos = css;
  out.half_px = inst.rect.zw * 0.5 * dpr;
  out.uv_per_px = (inst.params.zw - inst.params.xy) / max(inst.rect.zw * dpr, vec2<f32>(1.0e-3));
  out.color = inst.color;
  out.params = inst.params;
  out.extra = inst.extra;
  return out;
}

fn median3(c: vec3<f32>) -> f32 {
  return max(min(c.r, c.g), min(max(c.r, c.g), c.b));
}

fn glyph_tap(uv: vec2<f32>, range_px: f32, weight_px: f32) -> f32 {
  // Explicit LOD: no derivatives, so sampling is legal in divergent control flow.
  let msd = textureSampleLevel(atlas_tex, atlas_samp, uv, 0.0).rgb;
  let distance_px = (median3(msd) - 0.5) * range_px + weight_px;
  return clamp(distance_px + 0.5, 0.0, 1.0);
}

fn glyph_coverage(v: VsOut) -> f32 {
  let range_px = max(v.extra.y, 1.0);
  let weight_px = v.extra.z;
  // Rotated-grid 4x supersampling keeps thin Song serifs stable when minified.
  let tap_step = v.uv_per_px;
  var sum = glyph_tap(v.uv + vec2<f32>(0.125, 0.375) * tap_step, range_px, weight_px);
  sum += glyph_tap(v.uv + vec2<f32>(-0.375, 0.125) * tap_step, range_px, weight_px);
  sum += glyph_tap(v.uv + vec2<f32>(0.375, -0.125) * tap_step, range_px, weight_px);
  sum += glyph_tap(v.uv + vec2<f32>(-0.125, -0.375) * tap_step, range_px, weight_px);
  return sum * 0.25;
}

fn triangle_coverage(p: vec2<f32>, size_px: f32) -> f32 {
  // Left-pointing isosceles triangle: tip at (-h, 0), base at x = +h, half base k.
  let h = 0.5 * size_px;
  let k = 0.42 * size_px;
  let tip = vec2<f32>(-h, 0.0);
  let n_upper = normalize(vec2<f32>(-k, -2.0 * h));
  let n_lower = normalize(vec2<f32>(-k, 2.0 * h));
  let d = max(p.x - h, max(dot(n_upper, p - tip), dot(n_lower, p - tip)));
  return clamp(0.5 - d, 0.0, 1.0);
}

fn veil_coverage(p: vec2<f32>, half_px: vec2<f32>, feather_px: f32) -> f32 {
  let f = max(feather_px, 1.0);
  let d = (abs(p) - (half_px - vec2<f32>(f))) / f;
  let fx = 1.0 - smoothstep(0.0, 1.0, clamp(d.x, 0.0, 1.0));
  let fy = 1.0 - smoothstep(0.0, 1.0, clamp(d.y, 0.0, 1.0));
  return fx * fy;
}

fn hash21(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453);
}

/**
 * 蝉翼宣 compositor: 86 % analytic warm mulberry-paper fibre and 14 % of the
 * real world frame under a finite 5-tap kernel.
 *
 * Round 15: the polarity is a *continuous* value in [0,1], not a night flag.
 * The world sample is inverted proportionally and the sheet tint follows the
 * same ramp, so the sheet never snaps between two themes.
 */
fn vellum_color(v: VsOut, coverage: f32) -> vec4<f32> {
  let dpr = u.viewport.z;
  let uv = v.css_pos / max(u.viewport.xy, vec2<f32>(1.0));
  let dims = vec2<f32>(textureDimensions(world_tex));
  let texel = 1.0 / max(dims, vec2<f32>(1.0));
  var acc = textureSampleLevel(world_tex, world_samp, uv, 0.0).rgb;
  acc += textureSampleLevel(world_tex, world_samp, uv + vec2<f32>(texel.x, 0.0), 0.0).rgb;
  acc += textureSampleLevel(world_tex, world_samp, uv - vec2<f32>(texel.x, 0.0), 0.0).rgb;
  acc += textureSampleLevel(world_tex, world_samp, uv + vec2<f32>(0.0, texel.y), 0.0).rgb;
  acc += textureSampleLevel(world_tex, world_samp, uv - vec2<f32>(0.0, texel.y), 0.0).rgb;
  acc = acc * 0.2;
  let night = clamp(u.misc.y, 0.0, 1.0);
  let lum = dot(acc, vec3<f32>(0.2126, 0.7152, 0.0722));
  let world_c = mix(acc, vec3<f32>(1.0 - lum), night);
  // Horizontal mulberry fibres and a slow vertical warp, both analytic.
  let p = v.css_pos * dpr;
  let fibre = 0.94 + 0.06 * hash21(floor(p * vec2<f32>(0.5, 0.5)));
  let warp = 0.975 + 0.025 * sin(p.y * 1.7 + sin(p.x * 0.13) * 2.0);
  let paper = mix(
    v.color.rgb * fibre * warp,
    v.color.rgb * 0.30 * (0.6 + 0.4 * fibre) * warp,
    night,
  );
  let mixed = paper * 0.86 + world_c * 0.14;
  let alpha = v.color.a * coverage * u.misc.x;
  return vec4<f32>(mixed * alpha, alpha);
}

@fragment
fn fs_main(v: VsOut) -> @location(0) vec4<f32> {
  let dpr = u.viewport.z;
  let kind = u32(v.extra.x + 0.5);
  if (kind == KIND_VELLUM) {
    let cov = veil_coverage(v.local_px, v.half_px, max(v.params.x, 1.0) * dpr);
    return vellum_color(v, cov);
  }
  var coverage = 0.0;
  if (kind == KIND_GLYPH) {
    coverage = glyph_coverage(v);
  } else if (kind == KIND_RULE) {
    let d = abs(v.local_px) - v.half_px;
    coverage = clamp(0.5 - d.x, 0.0, 1.0) * clamp(0.5 - d.y, 0.0, 1.0);
  } else if (kind == KIND_RING) {
    let radius = v.params.x * dpr;
    let stroke = max(v.params.y * dpr, 1.0);
    let d = abs(length(v.local_px) - radius) - 0.5 * stroke;
    // Strokes thinner than a device pixel keep their ink by fading, not vanishing.
    coverage = clamp(0.5 - d, 0.0, 1.0) * min(1.0, v.params.y * dpr);
  } else if (kind == KIND_DISC) {
    let radius = v.params.x * dpr;
    let feather = max(v.params.y * dpr, 1.0);
    coverage = clamp(0.5 - (length(v.local_px) - radius) / feather, 0.0, 1.0);
  } else if (kind == KIND_TRIANGLE) {
    coverage = triangle_coverage(v.local_px, v.params.x * dpr);
  } else {
    coverage = veil_coverage(v.local_px, v.half_px, v.params.x * dpr);
  }
  if (v.extra.w == GROUP_ATLAS && u.reveal.w > 0.5) {
    let dx = abs(v.css_pos.x - u.reveal.x);
    coverage *= clamp((u.reveal.y - dx) / max(u.reveal.z, 1.0), 0.0, 1.0);
  }
  let alpha = v.color.a * coverage * u.misc.x;
  return vec4<f32>(v.color.rgb * alpha, alpha);
}
