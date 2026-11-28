// Round 11 five-strata final composition + depth-of-field.
//
// S0 远景穹顶 -> S1 宣纸/石纸 -> S2 水墨建筑 -> S3 体积光 -> S4 近景浮尘,
// composited with premultiplied "over" in the display domain. Parallax offsets
// and CoC come from `DepthStrataController`; this shader owns no depth constant.
// Pass 6 writes the full-resolution scene into `glyph_tex`; this pass reads that,
// the 512x256 `source_tex`, the RC/GI texture, the periodic noise atlas, the
// paper bake and the half-resolution volumetric scatter.

struct DepthStrataUniform {
  viewport: vec2<f32>,
  focus_depth: f32,
  aperture: f32,
  max_coc: f32,
  wind_scene: f32,
  preset: u32,
  layer_count: u32,
  layers: array<vec4<f32>, 5>, // depth, parallax, offsetX, offsetY
  coc: array<vec4<f32>, 2>,    // 8 coc values (5 used)
};

@group(0) @binding(0) var<uniform> u: DepthStrataUniform;
@group(0) @binding(1) var source_tex: texture_2d<f32>;
@group(0) @binding(2) var glyph_tex: texture_2d<f32>;
@group(0) @binding(3) var gi_tex: texture_2d<f32>;
@group(0) @binding(4) var noise_atlas: texture_2d<f32>;
@group(0) @binding(5) var paper_tex: texture_2d<f32>;
@group(0) @binding(6) var half_vol: texture_2d<f32>;
@group(0) @binding(7) var smp: sampler;

const NOISE_ATLAS_COLS: u32 = 8u;
const NOISE_ATLAS_TILE: f32 = 64.0;

fn luma(rgb: vec3<f32>) -> f32 {
  return dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn layer_uv(offset_px: vec2<f32>, uv: vec2<f32>) -> vec2<f32> {
  return clamp(uv + offset_px / max(u.viewport, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
}

fn coc_of(index: i32) -> f32 {
  let i = u32(index);
  return u.coc[i >> 2u][i & 3u];
}

fn noise_slice_origin(slice: u32) -> vec2<f32> {
  let s = slice % 64u;
  return vec2<f32>(f32(s % NOISE_ATLAS_COLS), f32(s / NOISE_ATLAS_COLS)) * NOISE_ATLAS_TILE;
}

fn sample_noise2(slice: u32, uv: vec2<f32>) -> vec2<f32> {
  let local = fract(uv) * NOISE_ATLAS_TILE;
  let clamped = clamp(local, vec2<f32>(0.5), vec2<f32>(NOISE_ATLAS_TILE - 0.5));
  let dims = vec2<f32>(textureDimensions(noise_atlas));
  return textureSampleLevel(noise_atlas, smp, (noise_slice_origin(slice) + clamped) / dims, 0.0).rg;
}

// Bounded depth-aware gather: taps are limited by |CoC| and biased away from the
// centre, so near-foreground colour cannot bleed indefinitely over a sharp back.
fn gather_scene(uv: vec2<f32>, radius_px: f32) -> vec3<f32> {
  let texel = vec2<f32>(1.0) / max(u.viewport, vec2<f32>(1.0));
  var acc = textureSampleLevel(glyph_tex, smp, uv, 0.0).rgb;
  var sum_w = 1.0;
  let radius = clamp(radius_px, 0.0, u.max_coc * 2.0);
  for (var k = 1u; k <= 5u; k++) {
    let ang = f32(k) * 1.25663706144;
    let r = radius * f32(k) / 5.0;
    let off = vec2<f32>(cos(ang), sin(ang)) * r * texel;
    let tap = textureSampleLevel(glyph_tex, smp, clamp(uv + off, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    acc += tap;
    sum_w += 1.0;
  }
  return acc / sum_w;
}

fn premul(color: vec3<f32>, alpha: f32) -> vec4<f32> {
  return vec4<f32>(color * clamp(alpha, 0.0, 1.0), clamp(alpha, 0.0, 1.0));
}

fn over(front: vec4<f32>, back: vec4<f32>) -> vec4<f32> {
  let inv = 1.0 - front.a;
  return vec4<f32>(front.rgb + back.rgb * inv, front.a + back.a * inv);
}

@vertex
fn vertex(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  return vec4<f32>(pos[vi], 0.0, 1.0);
}

@fragment
fn fragment(@builtin(position) frag: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = clamp(frag.xy / max(u.viewport, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));

  // S0 — far dome / star haze.
  let uv_s0 = layer_uv(u.layers[0].zw, uv);
  let sky = textureSampleLevel(source_tex, smp, uv_s0, 0.0).rgb;
  let s0 = premul(sky * vec3<f32>(0.55, 0.58, 0.66), clamp(luma(sky) * 0.85, 0.0, 0.9));

  // S1 — Xuan paper / stone ground, lit by low-frequency source field.
  let uv_s1 = layer_uv(u.layers[1].zw, uv);
  let paper = textureSampleLevel(paper_tex, smp, uv_s1 * 3.0, 0.0);
  let paper_base = vec3<f32>(0.83, 0.78, 0.68) * (0.82 + 0.18 * paper.r);
  let ground = textureSampleLevel(source_tex, smp, uv_s1, 0.0).rgb;
  let s1 = premul(mix(paper_base, ground, 0.32), 0.92);

  // S2 — ink architecture; DoF from the S2 CoC, RC/GI adds relief.
  let uv_s2 = layer_uv(u.layers[2].zw, uv);
  let gi = textureSampleLevel(gi_tex, smp, uv_s2, 0.0).rgb;
  let scene = gather_scene(uv_s2, abs(coc_of(2)));
  let ink_cov = smoothstep(0.02, 0.22, luma(scene));
  let s2 = premul(scene * (0.85 + 0.15 * gi), ink_cov);

  // S3 — volumetric shafts (scatter rgb, transmission a). Alpha = 1 - T.
  let uv_s3 = layer_uv(u.layers[3].zw, uv);
  let vol = textureSampleLevel(half_vol, smp, uv_s3, 0.0);
  let s3 = premul(vol.rgb, clamp(1.0 - vol.a, 0.0, 1.0) * 0.7);

  // S4 — sparse foreground dust, DoF-blurred, blown by the wind.
  let uv_s4 = layer_uv(u.layers[4].zw, uv);
  let dust_field = sample_noise2(u32(7u), uv_s4 * 9.0 + vec2<f32>(u.wind_scene * 0.13, u.wind_scene * 0.07));
  let dust = smoothstep(0.82, 0.98, dust_field.y) * (0.5 + 0.5 * dust_field.x);
  let dust_coc = abs(coc_of(4)) / max(u.max_coc, 1.0);
  let dust_alpha = dust * (0.28 - 0.18 * dust_coc);
  let dust_color = vec3<f32>(0.95, 0.82, 0.52) * (0.6 + 0.4 * dust_field.x);
  let s4 = premul(dust_color, dust_alpha);

  var acc = s0;
  acc = over(s1, acc);
  acc = over(s2, acc);
  acc = over(s3, acc);
  acc = over(s4, acc);

  // Composite already lives in the display (sRGB) domain — single encode path.
  return vec4<f32>(clamp(acc.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}