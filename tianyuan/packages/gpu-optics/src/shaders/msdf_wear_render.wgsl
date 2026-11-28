// True MSDF morphology: 2D FBM erosion and Voronoi cleavage move the zero isosurface.
struct OpticsUniform {
  viewport: vec2<u32>, frame_index: u32, active_layer: u32,
  polarity: f32, wear: f32, lambda_edge: f32, lambda_rate: f32,
  atlas_size: vec2<u32>, feature_scale: f32, score_scale: f32,
  optical: vec4<f32>,
};
struct QuantizedCell { glyph_id: u32, angle_confidence: u32, fracture_seed: u32, cost: f32 };
struct WearCell { wear: f32, fracture_seed: f32, padding: vec2<f32> };
@group(0) @binding(0) var atlas: texture_2d_array<f32>;
@group(0) @binding(1) var atlas_sampler: sampler;
@group(0) @binding(2) var<storage, read> cells: array<QuantizedCell>;
@group(0) @binding(3) var<storage, read> wear_cells: array<WearCell>;
@group(0) @binding(4) var<uniform> uniforms: OpticsUniform;
@group(0) @binding(5) var paper_ink: texture_2d<f32>;
@group(0) @binding(6) var<storage, read> glyph_metadata: array<vec4<u32>>;
// Round 12 acoustic-wear sidecar: 16 bytes per cell (scratch, pressure, seed, flags).
@group(0) @binding(7) var<storage, read> acoustic_wear: array<u32>;

struct VertexOutput { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex
fn vertex(@builtin(vertex_index) index: u32) -> VertexOutput {
  var points = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var output: VertexOutput;
  output.position = vec4<f32>(points[index], 0.0, 1.0);
  output.uv = points[index] * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5);
  return output;
}

fn median3(rgb: vec3<f32>) -> f32 {
  return max(min(rgb.r, rgb.g), min(max(rgb.r, rgb.g), rgb.b));
}

fn hash2(point: vec2<f32>) -> f32 {
  var p = fract(point * vec2<f32>(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

fn value_noise2(point: vec2<f32>) -> f32 {
  let cell = floor(point);
  let f = fract(point);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = hash2(cell);
  let b = hash2(cell + vec2<f32>(1.0, 0.0));
  let c = hash2(cell + vec2<f32>(0.0, 1.0));
  let d = hash2(cell + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm3(point: vec2<f32>, seed: f32) -> f32 {
  let p = point + vec2<f32>(seed * 1.73, seed * 3.17);
  return 0.666667 * value_noise2(p) + 0.333333 * value_noise2(p * 2.03);
}

fn cell_hash(point: vec2<f32>) -> vec2<f32> {
  var p = fract(point * vec2<f32>(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract(vec2<f32>((p.x + p.y) * p.x, (p.x + p.y) * p.y));
}

// Distance to a Worley domain boundary (F2-F1) across the 2x2 nearest lattice neighborhood.
fn voronoi_edge_distance(point: vec2<f32>, seed: f32) -> f32 {
  let p = point + vec2<f32>(seed * 0.91, seed * 1.37);
  let cell = floor(p);
  let local = fract(p);
  let sx = select(-1, 0, local.x >= 0.5);
  let sy = select(-1, 0, local.y >= 0.5);
  var nearest = 10.0;
  var second = 10.0;
  for (var dy = 0; dy <= 1; dy++) {
    for (var dx = 0; dx <= 1; dx++) {
      let offset = vec2<f32>(f32(sx + dx), f32(sy + dy));
      let feature = offset + 0.25 + 0.5 * cell_hash(cell + offset);
      let diff = feature - local;
      let dist = dot(diff, diff);
      if (dist < nearest) {
        second = nearest;
        nearest = dist;
      } else if (dist < second) {
        second = dist;
      }
    }
  }
  return (sqrt(second) - sqrt(nearest)) * 0.5;
}

struct WearResult { color: vec4<f32>, duty: u32 };

struct GlyphSample {
  signed_distance: f32,
  local: vec2<f32>,
  wear: f32,
  seed: f32,
  fault: f32,
  mode: f32,
  scratch: f32,
  inside: bool,
};

fn sample_msdf_tile(atlas_index: u32, layer: i32, local_uv: vec2<f32>) -> f32 {
  let base_tile = vec2<f32>(f32(atlas_index % 16u), f32(atlas_index / 16u));
  let atlas_uv = (base_tile + clamp(local_uv, vec2<f32>(0.01), vec2<f32>(0.99))) / uniforms.optical.zw;
  return median3(textureSampleLevel(atlas, atlas_sampler, atlas_uv, layer, 0.0).rgb) - 0.5;
}

fn glyph_sample(uv: vec2<f32>) -> GlyphSample {
  let clamped_uv = clamp(uv, vec2<f32>(0.0), vec2<f32>(0.999999));
  let cell_position = clamped_uv * vec2<f32>(256.0, 128.0);
  let cell = vec2<u32>(min(vec2<f32>(255.0, 127.0), floor(cell_position)));
  let index = cell.y * 256u + cell.x;
  let cell_data = cells[index];
  let glyph = cell_data.glyph_id;
  // Round 12 Qi overlay flag: bit 24 of the packed angle/confidence word.
  let is_qi = (cell_data.angle_confidence >> 24u) != 0u;
  // Static LUT glyphs [0..2431]; dynamic asemic Songti slots [2432..2559] map to Layer 2 tiles 512..639.
  // The Round 12 glyphs reuse the 2432..2591 id range but carry the Qi flag, so they never take the dynamic path.
  let is_dynamic = !is_qi && glyph >= 2432u && glyph < 2560u;
  let dyn_slot = min(glyph - 2432u, 127u);
  // Every 224-byte LUT record starts on an exact 16-byte vec4 boundary (64 + glyph * 224).
  let metadata = glyph_metadata[4u + select(glyph, 0u, is_dynamic) * 14u];
  let layer = select(i32(metadata.z & 0xffu), 2, is_dynamic);
  let atlas_index = select(metadata.w & 0xffffu, 512u + dyn_slot, is_dynamic);
  let local = fract(cell_position);
  let is_ascii_or_braille = glyph < 384u;
  let zoom_local = select(
    vec2<f32>(0.24 + local.x * 0.52, 0.22 + local.y * 0.56),
    vec2<f32>(0.34 + local.x * 0.32, 0.25 + local.y * 0.50),
    is_ascii_or_braille,
  );
  let sample_local = select(local, zoom_local, (uniforms.active_layer & 1u) != 0u);
  let sd_center = sample_msdf_tile(atlas_index, layer, sample_local);
  let w = wear_cells[index];
  let raw_seed = bitcast<u32>(w.fracture_seed);
  let resolved_seed = select(raw_seed, cell_data.fracture_seed, raw_seed == 0u);
  var sample: GlyphSample;
  if ((uniforms.active_layer & 1u) != 0u && (w.padding.y >= 2.5 || uniforms.optical.x < 10.5)) {
    let sub = 0.14 / max(vec2<f32>(2.0), uniforms.optical.xy);
    let sd0 = sample_msdf_tile(atlas_index, layer, sample_local + vec2<f32>(-sub.x, -sub.y));
    let sd1 = sample_msdf_tile(atlas_index, layer, sample_local + vec2<f32>(sub.x, -sub.y));
    let sd2 = sample_msdf_tile(atlas_index, layer, sample_local + vec2<f32>(-sub.x, sub.y));
    let sd3 = sample_msdf_tile(atlas_index, layer, sample_local + vec2<f32>(sub.x, sub.y));
    sample.signed_distance = 0.25 * (sd0 + sd1 + sd2 + sd3);
  } else {
    sample.signed_distance = sd_center;
  }
  sample.local = local;
  sample.wear = clamp(w.wear, 0.0, 1.0) * uniforms.wear;
  sample.seed = f32(resolved_seed & 0xffffu) * (37.0 / 65535.0);
  sample.fault = clamp(w.padding.x, 0.0, 1.0);
  sample.mode = w.padding.y;
  // Round 12 pressure-driven scratch; strictly zero while the field is silent.
  sample.scratch = bitcast<f32>(acoustic_wear[index * 4u]);
  // Wear strictly decreases sd (erosion+crack >= 0); pixels below -0.025 stay background.
  sample.inside = (sample.wear > 0.0 && sd_center >= -0.025 && sd_center <= sample.wear * 0.32) || sample.fault > 0.0;
  return sample;
}

fn worn_distance(sample: GlyphSample) -> f32 {
  let erosion = 0.18 * fbm3(sample.local * 11.0, sample.seed);
  let sd_eroded = sample.signed_distance - sample.wear * erosion;
  if (sd_eroded < -0.025 || sd_eroded > sample.wear * 0.14 + 0.025) {
    return sd_eroded;
  }
  let crack = 0.14 * smoothstep(0.08, 0.0, voronoi_edge_distance(sample.local * 4.5, sample.seed));
  return sd_eroded - sample.wear * crack;
}

fn xuan_fiber_grain(pixel: vec2<f32>) -> f32 {
  let g = fract(dot(floor(pixel * vec2<f32>(0.5, 1.0)), vec2<f32>(0.06711056, 0.00583715)) * 52.9829189);
  return 0.965 + 0.07 * g;
}

// Round 12 acoustic scratch: a fine cinnabar (HgS) hairline laid on top of an
// existing stroke. It refines the glyph, it never grows the outer contour and
// it never touches the erosion or the crack logic.
fn scratch_tint(base: vec3<f32>, scratch: f32, mask: f32) -> vec3<f32> {
  let alpha = clamp(scratch, 0.0, 1.0) * clamp(mask, 0.0, 1.0);
  let cinnabar = vec3<f32>(0.74, 0.15, 0.11);
  return mix(base, cinnabar, alpha);
}

fn finalize(sample: GlyphSample, signed_distance: f32, pixel: vec2<f32>, uv: vec2<f32>) -> WearResult {
  let polarity = clamp(uniforms.polarity, 0.0, 1.0);
  let signed = signed_distance * (1.0 - 2.0 * polarity);
  let screen_range = max(1e-7f, fwidth(signed));
  let coverage = clamp(signed / screen_range + 0.5, 0.0, 1.0);
  let hud_sr = clamp(fwidth(signed_distance) * 0.80, 0.032, 0.15);
  let hud_coverage = clamp(signed_distance / hud_sr + 0.66, 0.0, 1.0);
  let scene_cov = clamp(signed_distance / max(0.032, fwidth(signed_distance) * 0.90) + 0.56, 0.0, 1.0);
  let ink = vec3<f32>(0.015, 0.012, 0.009);
  let paper = vec3<f32>(0.87, 0.82, 0.69);
  var out_rgb: vec3<f32>;

  if ((uniforms.active_layer & 1u) != 0u) {
    let light_sample = textureSampleLevel(paper_ink, atlas_sampler, clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0)), 0.0).rgb;
    let fiber = xuan_fiber_grain(pixel);
    let wall_albedo = mix(vec3<f32>(0.22, 0.21, 0.19), vec3<f32>(0.92, 0.88, 0.80), polarity);
    let bg_lit = light_sample * fiber;
    let night_ink = max(light_sample * 1.35, vec3<f32>(0.36, 0.33, 0.28));
    let fg_lit = select(
      mix(light_sample * 0.16, night_ink, polarity),
      max(light_sample * 1.45, vec3<f32>(0.55, 0.44, 0.28) * polarity),
      sample.mode >= 1.5,
    );
    let night_wall = max(wall_albedo * light_sample * 1.35, vec3<f32>(0.20, 0.18, 0.155) * polarity);
    let base_surface = select(bg_lit, mix(bg_lit * 0.85, night_wall, 0.65), sample.mode >= 0.5 && sample.mode < 1.5);
    out_rgb = mix(base_surface, fg_lit, scene_cov);
    out_rgb = scratch_tint(out_rgb, sample.scratch, scene_cov);
    if (sample.fault > 0.0) {
      let crack_seam = smoothstep(0.055, 0.0, voronoi_edge_distance(sample.local * 6.0, sample.seed + 3.1));
      let crack_color = mix(vec3<f32>(0.92, 0.74, 0.42), vec3<f32>(0.24, 0.58, 0.78), polarity);
      out_rgb = mix(out_rgb, crack_color, sample.fault * crack_seam);
    }
    if (sample.mode >= 2.5) {
      let hud_bg = mix(vec3<f32>(0.89, 0.85, 0.75) * fiber, vec3<f32>(0.028, 0.030, 0.032), polarity);
      let hud_ink = mix(vec3<f32>(0.045, 0.040, 0.035), vec3<f32>(0.91, 0.88, 0.80), polarity);
      let hud_cinnabar = mix(vec3<f32>(0.76, 0.16, 0.11), vec3<f32>(0.95, 0.38, 0.28), polarity);
      let hud_azurite = mix(vec3<f32>(0.10, 0.34, 0.52), vec3<f32>(0.38, 0.72, 0.90), polarity);
      let hud_gold = mix(vec3<f32>(0.58, 0.42, 0.08), vec3<f32>(0.94, 0.78, 0.34), polarity);
      var fg_col = hud_ink;
      var bg_col = mix(bg_lit, hud_bg, 0.92);
      if (sample.mode >= 6.5) {
        bg_col = hud_ink;
        fg_col = hud_bg;
      } else if (sample.mode >= 5.5) {
        fg_col = hud_gold;
      } else if (sample.mode >= 4.5) {
        fg_col = hud_azurite;
      } else if (sample.mode >= 3.5) {
        fg_col = hud_cinnabar;
      }
      out_rgb = mix(bg_col, fg_col, hud_coverage);
    }
    out_rgb = scratch_tint(out_rgb, sample.scratch, hud_coverage);
  } else {
    let background = mix(paper, vec3<f32>(0.008, 0.011, 0.012), polarity);
    let foreground = mix(ink, vec3<f32>(0.94, 0.91, 0.82), polarity);
    out_rgb = mix(background, foreground, coverage);
    out_rgb = scratch_tint(out_rgb, sample.scratch, coverage);
  }

  var result: WearResult;
  result.color = vec4<f32>(out_rgb, 1.0);
  result.duty = u32(signed > 0.0);
  return result;
}

@fragment
fn render(input: VertexOutput) -> @location(0) vec4<f32> {
  let pixel = input.position.xy;
  let sample = glyph_sample(input.uv);
  var sd = sample.signed_distance;
  if (sample.inside) {
    sd = worn_distance(sample);
  }
  return finalize(sample, sd, pixel, input.uv).color;
}

@fragment
fn duty_mask(input: VertexOutput) -> @location(0) vec4<u32> {
  let sample = glyph_sample(input.uv);
  var sd = sample.signed_distance;
  if (sample.inside) {
    sd = worn_distance(sample);
  }
  let polarity = clamp(uniforms.polarity, 0.0, 1.0);
  return vec4<u32>(u32(sd * (1.0 - 2.0 * polarity) > 0.0), 0u, 0u, 1u);
}
