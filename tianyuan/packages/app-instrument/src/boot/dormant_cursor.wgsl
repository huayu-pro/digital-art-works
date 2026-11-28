// Zero-pollution dormant first-frame renderer: pure solar-altitude-driven Xuan paper
// or obsidian void, with a single 1Hz pulsing 16-bit cursor "0x0000: ." at screen center.

struct DormantUniform {
  bg_and_pulse: vec4<f32>,   // (bg_r, bg_g, bg_b, pulse_0_to_1)
  fg_and_fiber: vec4<f32>,   // (fg_r, fg_g, fg_b, fiber_strength)
  grid_cursor: vec4<u32>,    // (cols=256, rows=128, cursor_x0, cursor_y)
  glyph_lo: vec4<u32>,       // chars 0..3: "0x00"
  glyph_mid: vec4<u32>,      // chars 4..7: "00: "
  glyph_hi: vec4<u32>,       // char 8: ".", plus unused
};

@group(0) @binding(0) var atlas: texture_2d_array<f32>;
@group(0) @binding(1) var atlas_sampler: sampler;
@group(0) @binding(2) var<storage, read> glyph_metadata: array<vec4<u32>>;
@group(0) @binding(3) var<uniform> uniforms: DormantUniform;

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOutput {
  var points = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  var out: VertexOutput;
  out.position = vec4<f32>(points[index], 0.0, 1.0);
  out.uv = points[index] * vec2<f32>(0.5, -0.5) + vec2<f32>(0.5);
  return out;
}

fn median3(rgb: vec3<f32>) -> f32 {
  return max(min(rgb.r, rgb.g), min(max(rgb.r, rgb.g), rgb.b));
}

fn xuan_fiber_grain(pixel: vec2<f32>) -> f32 {
  let g = fract(dot(floor(pixel * vec2<f32>(0.5, 1.0)), vec2<f32>(0.06711056, 0.00583715)) * 52.9829189);
  return 0.978 + 0.044 * g;
}

fn pick_glyph(idx: u32) -> u32 {
  switch (idx) {
    case 0u: { return uniforms.glyph_lo.x; }
    case 1u: { return uniforms.glyph_lo.y; }
    case 2u: { return uniforms.glyph_lo.z; }
    case 3u: { return uniforms.glyph_lo.w; }
    case 4u: { return uniforms.glyph_mid.x; }
    case 5u: { return uniforms.glyph_mid.y; }
    case 6u: { return uniforms.glyph_mid.z; }
    case 7u: { return uniforms.glyph_mid.w; }
    case 8u: { return uniforms.glyph_hi.x; }
    default: { return 0xffffffffu; }
  }
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
  let fiber = mix(1.0, xuan_fiber_grain(input.position.xy), uniforms.fg_and_fiber.w);
  let bg = uniforms.bg_and_pulse.rgb * fiber;

  let clamped_uv = clamp(input.uv, vec2<f32>(0.0), vec2<f32>(0.999999));
  let grid_f = vec2<f32>(f32(uniforms.grid_cursor.x), f32(uniforms.grid_cursor.y)) * 0.5;
  let cell_pos = (clamped_uv - vec2<f32>(0.5)) * grid_f + vec2<f32>(4.5, 0.5);
  let local = fract(cell_pos);

  let in_cursor_row =
    (cell_pos.y >= 0.0) && (cell_pos.y < 1.0) && (cell_pos.x >= 0.0) && (cell_pos.x < 9.0);
  let char_idx = select(0u, u32(floor(clamp(cell_pos.x, 0.0, 8.999))), in_cursor_row);
  let glyph = pick_glyph(char_idx);
  let valid_glyph = in_cursor_row && (glyph != 0xffffffffu);
  let safe_glyph = select(0u, glyph, valid_glyph);

  let metadata = glyph_metadata[4u + safe_glyph * 14u];
  let layer = i32(metadata.z & 0xffu);
  let atlas_index = metadata.w & 0xffffu;
  let tile_origin = vec2<f32>(f32(atlas_index % 16u), f32(atlas_index / 16u));
  let zoomed_local = vec2<f32>(0.34 + local.x * 0.32, 0.25 + local.y * 0.50);
  let sub = 0.015;
  let uv0 = (tile_origin + clamp(zoomed_local + vec2<f32>(-sub, -sub), vec2<f32>(0.01), vec2<f32>(0.99))) / vec2<f32>(16.0, 40.0);
  let uv1 = (tile_origin + clamp(zoomed_local + vec2<f32>(sub, -sub), vec2<f32>(0.01), vec2<f32>(0.99))) / vec2<f32>(16.0, 40.0);
  let uv2 = (tile_origin + clamp(zoomed_local + vec2<f32>(-sub, sub), vec2<f32>(0.01), vec2<f32>(0.99))) / vec2<f32>(16.0, 40.0);
  let uv3 = (tile_origin + clamp(zoomed_local + vec2<f32>(sub, sub), vec2<f32>(0.01), vec2<f32>(0.99))) / vec2<f32>(16.0, 40.0);
  let sd =
    0.25 * (
      median3(textureSampleLevel(atlas, atlas_sampler, uv0, layer, 0.0).rgb) +
      median3(textureSampleLevel(atlas, atlas_sampler, uv1, layer, 0.0).rgb) +
      median3(textureSampleLevel(atlas, atlas_sampler, uv2, layer, 0.0).rgb) +
      median3(textureSampleLevel(atlas, atlas_sampler, uv3, layer, 0.0).rgb)
    ) - 0.5;
  let sr = clamp(fwidth(sd), 0.045, 0.22);
  let coverage = select(0.0, clamp(sd / sr + 0.58, 0.0, 1.0), valid_glyph);
  let pulse = uniforms.bg_and_pulse.w;
  let char_alpha = select(0.70 + 0.30 * pulse, 0.15 + 0.85 * pulse, char_idx == 8u);

  let rgb = mix(bg, uniforms.fg_and_fiber.rgb, coverage * char_alpha);
  return vec4<f32>(rgb, 1.0);
}
