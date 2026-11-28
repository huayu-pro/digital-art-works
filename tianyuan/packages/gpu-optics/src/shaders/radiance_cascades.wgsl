// 4-Cascade 8-Band Spectral Radiance Cascades (Alexander Sannikov theorem)
// Cascade 0: spacing=2px, dirs=4  | Cascade 1: spacing=4px, dirs=16
// Cascade 2: spacing=8px, dirs=64 | Cascade 3: spacing=16px, dirs=256
struct SceneCellOptics {
  emit_packed: vec4<u32>,
  albedo_packed: vec4<u32>,
  flags: u32,
  glyph_id: u32,
  wear: f32,
  fracture_seed: u32,
};

struct RcUniform {
  field_width: u32,
  field_height: u32,
  cascade_index: u32,
  cascade_count: u32,
  probe_spacing: u32,
  angular_dirs: u32,
  probes_x: u32,
  probes_y: u32,
  t_min: f32,
  t_max: f32,
  atten_sigma: f32,
  polarity: f32,
  max_albedo: f32,
  bounce_gain: f32,
  frame_index: u32,
  _pad0: u32,
};

@group(0) @binding(0) var scene_sdf: texture_2d<f32>;
@group(0) @binding(1) var<storage, read> scene_optics: array<SceneCellOptics>;
@group(0) @binding(2) var<storage, read> prev_bounce: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read> cascade_upper: array<vec4<u32>>;
@group(0) @binding(4) var<storage, read_write> cascade_out: array<vec4<u32>>;
@group(0) @binding(5) var<storage, read_write> next_bounce: array<vec4<u32>>;
@group(0) @binding(6) var<storage, read_write> radiance_spectral: array<vec4<u32>>;
@group(0) @binding(7) var<uniform> uniforms: RcUniform;
// Cross-window boundary irradiance strip: [left(256), right(256), top(512), bottom(512)]
@group(0) @binding(8) var<storage, read> border_irradiance: array<vec4<u32>>;

fn sample_border_irradiance(p: vec2<f32>, dist: f32) -> Spectral8 {
  let fw = f32(uniforms.field_width);
  let fh = f32(uniforms.field_height);
  var packed = vec4<u32>(0u);
  if (p.x < 0.0) {
    let idx = u32(clamp(p.y, 0.0, fh - 1.0));
    packed = border_irradiance[idx];
  } else if (p.x >= fw) {
    let idx = u32(clamp(p.y, 0.0, fh - 1.0));
    packed = border_irradiance[256u + idx];
  } else if (p.y < 0.0) {
    let idx = u32(clamp(p.x, 0.0, fw - 1.0));
    packed = border_irradiance[512u + idx];
  } else if (p.y >= fh) {
    let idx = u32(clamp(p.x, 0.0, fw - 1.0));
    packed = border_irradiance[1024u + idx];
  }
  let atten = exp(-uniforms.atten_sigma * max(0.0, dist));
  return scale_spec(unpack_spec(packed), atten);
}

const TAU: f32 = 6.28318530718;

struct Spectral8 {
  lo: vec4<f32>,
  hi: vec4<f32>,
};

fn unpack_spec(v: vec4<u32>) -> Spectral8 {
  var s: Spectral8;
  let a = unpack2x16float(v.x);
  let b = unpack2x16float(v.y);
  let c = unpack2x16float(v.z);
  let d = unpack2x16float(v.w);
  s.lo = vec4<f32>(a.x, a.y, b.x, b.y);
  s.hi = vec4<f32>(c.x, c.y, d.x, d.y);
  return s;
}

fn pack_spec(s: Spectral8) -> vec4<u32> {
  return vec4<u32>(
    pack2x16float(s.lo.xy),
    pack2x16float(s.lo.zw),
    pack2x16float(s.hi.xy),
    pack2x16float(s.hi.zw),
  );
}

fn zero_spec() -> Spectral8 {
  var s: Spectral8;
  s.lo = vec4<f32>(0.0);
  s.hi = vec4<f32>(0.0);
  return s;
}

fn add_spec(a: Spectral8, b: Spectral8) -> Spectral8 {
  var s: Spectral8;
  s.lo = a.lo + b.lo;
  s.hi = a.hi + b.hi;
  return s;
}

fn scale_spec(a: Spectral8, k: f32) -> Spectral8 {
  var s: Spectral8;
  s.lo = a.lo * k;
  s.hi = a.hi * k;
  return s;
}

fn mul_spec(a: Spectral8, b: Spectral8) -> Spectral8 {
  var s: Spectral8;
  s.lo = a.lo * b.lo;
  s.hi = a.hi * b.hi;
  return s;
}

fn sample_sdf_fast(pos: vec2<f32>) -> f32 {
  let max_coord = vec2<f32>(f32(uniforms.field_width - 1u), f32(uniforms.field_height - 1u));
  let p = vec2<i32>(clamp(pos, vec2<f32>(0.0), max_coord));
  return textureLoad(scene_sdf, p, 0).r;
}

fn pixel_to_cell_index(pos: vec2<f32>) -> u32 {
  let clamped = clamp(pos, vec2<f32>(0.0), vec2<f32>(f32(uniforms.field_width) - 0.001, f32(uniforms.field_height) - 0.001));
  let cx = u32(clamped.x) >> 1u;
  let cy = u32(clamped.y) >> 1u;
  return cy * 256u + cx;
}

fn sample_surface_radiance(pos: vec2<f32>, dist: f32) -> Spectral8 {
  let clamped = clamp(pos, vec2<f32>(0.0), vec2<f32>(f32(uniforms.field_width) - 0.001, f32(uniforms.field_height) - 0.001));
  let cell_idx = pixel_to_cell_index(clamped);
  let optics = scene_optics[cell_idx];
  let emit = unpack_spec(optics.emit_packed);
  let p_idx = u32(clamped.y) * uniforms.field_width + u32(clamped.x);
  let bounce = unpack_spec(prev_bounce[p_idx]);
  let atten = exp(-uniforms.atten_sigma * max(0.0, dist));
  return scale_spec(add_spec(emit, scale_spec(bounce, uniforms.bounce_gain)), atten);
}

var<workgroup> wg_rc_lo: array<vec4<f32>, 64>;
var<workgroup> wg_rc_hi: array<vec4<f32>, 64>;

fn read_upper_avg(ux: i32, uy: i32, dir: u32, upper_px: i32, upper_py: i32) -> Spectral8 {
  let cx = u32(clamp(ux, 0, upper_px - 1));
  let cy = u32(clamp(uy, 0, upper_py - 1));
  return unpack_spec(cascade_upper[(cy * u32(upper_px) + cx) * uniforms.angular_dirs + dir]);
}

fn merge_upper_cascade(origin: vec2<f32>, dir: u32) -> Spectral8 {
  let upper_spacing = uniforms.probe_spacing * 2u;
  let upper_px = i32(uniforms.probes_x / 2u);
  let upper_py = i32(uniforms.probes_y / 2u);

  let upper_coord = origin / f32(upper_spacing) - vec2<f32>(0.5);
  let i0 = vec2<i32>(floor(upper_coord));
  let f = fract(upper_coord);

  let s00 = read_upper_avg(i0.x, i0.y, dir, upper_px, upper_py);
  let s10 = read_upper_avg(i0.x + 1, i0.y, dir, upper_px, upper_py);
  let s01 = read_upper_avg(i0.x, i0.y + 1, dir, upper_px, upper_py);
  let s11 = read_upper_avg(i0.x + 1, i0.y + 1, dir, upper_px, upper_py);

  let wx0 = 1.0 - f.x;
  let wx1 = f.x;
  let wy0 = 1.0 - f.y;
  let wy1 = f.y;

  var merged = scale_spec(s00, wx0 * wy0);
  merged = add_spec(merged, scale_spec(s10, wx1 * wy0));
  merged = add_spec(merged, scale_spec(s01, wx0 * wy1));
  merged = add_spec(merged, scale_spec(s11, wx1 * wy1));
  return merged;
}

@compute @workgroup_size(64, 1, 1)
fn rc_trace_merge(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let total_rays = uniforms.probes_x * uniforms.probes_y * uniforms.angular_dirs;
  let ray_idx = id.x;
  var radiance = zero_spec();

  if (ray_idx < total_rays) {
    let dir = ray_idx % uniforms.angular_dirs;
    let probe_idx = ray_idx / uniforms.angular_dirs;
    let px = probe_idx % uniforms.probes_x;
    let py = probe_idx / uniforms.probes_x;

    let origin = (vec2<f32>(f32(px), f32(py)) + vec2<f32>(0.5)) * f32(uniforms.probe_spacing);
    let angle = (f32(dir) + 0.5) * (TAU / f32(uniforms.angular_dirs));
    let ray_dir = vec2<f32>(cos(angle), sin(angle));

    var visibility = 1.0;

    // Immediate solid check at probe origin prevents light leaking through walls.
    let d0 = sample_sdf_fast(origin);
    if (d0 <= 0.0) {
      radiance = sample_surface_radiance(origin, 0.0);
      visibility = 0.0;
    } else if (d0 < uniforms.t_max + 0.25) {
      var t = max(uniforms.t_min, d0 * 0.95);
      let t_end = uniforms.t_max;
      let max_steps = 8u + uniforms.cascade_index * 4u;
      for (var step = 0u; step < max_steps; step++) {
        if (t >= t_end) {
          break;
        }
        let p = origin + ray_dir * t;
        if (p.x < 0.0 || p.y < 0.0 || p.x >= f32(uniforms.field_width) || p.y >= f32(uniforms.field_height)) {
          radiance = sample_border_irradiance(p, t);
          visibility = 0.0;
          break;
        }
        let d = sample_sdf_fast(p);
        if (d <= 0.25) {
          radiance = sample_surface_radiance(p, t);
          visibility = 0.0;
          break;
        }
        t += max(0.95, d * 0.95);
      }
    }

    if (visibility > 0.0 && uniforms.cascade_index + 1u < uniforms.cascade_count) {
      radiance = add_spec(radiance, scale_spec(merge_upper_cascade(origin, dir), visibility));
    }
  }

  // Pre-average each probe's 4 consecutive angular directions in SLM before writing (4x fewer cascade reads downstream).
  wg_rc_lo[lid.x] = radiance.lo;
  wg_rc_hi[lid.x] = radiance.hi;
  workgroupBarrier();

  if ((lid.x & 3u) == 0u && ray_idx < total_rays) {
    var avg: Spectral8;
    avg.lo = (wg_rc_lo[lid.x] + wg_rc_lo[lid.x + 1u] + wg_rc_lo[lid.x + 2u] + wg_rc_lo[lid.x + 3u]) * 0.25;
    avg.hi = (wg_rc_hi[lid.x] + wg_rc_hi[lid.x + 1u] + wg_rc_hi[lid.x + 2u] + wg_rc_hi[lid.x + 3u]) * 0.25;
    cascade_out[ray_idx >> 2u] = pack_spec(avg);
  }
}

fn sample_cascade0_irradiance(pos: vec2<f32>) -> Spectral8 {
  let c0_px = uniforms.probes_x;
  let c0_py = uniforms.probes_y;
  let coord = pos / f32(uniforms.probe_spacing) - vec2<f32>(0.5);
  let i0 = vec2<i32>(floor(coord));
  let f = fract(coord);
  var out_spec = zero_spec();

  for (var dy = 0; dy <= 1; dy++) {
    let wy = select(1.0 - f.y, f.y, dy == 1);
    let cy = u32(clamp(i0.y + dy, 0, i32(c0_py) - 1));
    for (var dx = 0; dx <= 1; dx++) {
      let wx = select(1.0 - f.x, f.x, dx == 1);
      let cx = u32(clamp(i0.x + dx, 0, i32(c0_px) - 1));
      out_spec = add_spec(out_spec, scale_spec(unpack_spec(cascade_upper[cy * c0_px + cx]), wx * wy));
    }
  }
  return out_spec;
}

@compute @workgroup_size(8, 8)
fn rc_resolve(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.field_width || id.y >= uniforms.field_height) {
    return;
  }
  let p_idx = id.y * uniforms.field_width + id.x;
  let pos = vec2<f32>(f32(id.x) + 0.5, f32(id.y) + 0.5);
  let cell_idx = (id.y >> 1u) * 256u + (id.x >> 1u);
  let optics = scene_optics[cell_idx];
  let emit = unpack_spec(optics.emit_packed);
  var albedo = unpack_spec(optics.albedo_packed);
  albedo.lo = min(albedo.lo, vec4<f32>(uniforms.max_albedo));
  albedo.hi = min(albedo.hi, vec4<f32>(uniforms.max_albedo));

  let sdf = textureLoad(scene_sdf, vec2<i32>(id.xy), 0).r;
  var sample_pos = pos;
  if (sdf <= 0.0) {
    // On a solid wall/inscription pixel, step outward along the SDF normal so the front face
    // collects physical incident light without interior self-occlusion.
    let gx = textureLoad(scene_sdf, vec2<i32>(i32(min(id.x + 1u, uniforms.field_width - 1u)), i32(id.y)), 0).r -
             textureLoad(scene_sdf, vec2<i32>(max(i32(id.x) - 1, 0), i32(id.y)), 0).r;
    let gy = textureLoad(scene_sdf, vec2<i32>(i32(id.x), i32(min(id.y + 1u, uniforms.field_height - 1u))), 0).r -
             textureLoad(scene_sdf, vec2<i32>(i32(id.x), max(i32(id.y) - 1, 0)), 0).r;
    let g = vec2<f32>(gx, gy);
    let glen = length(g);
    if (glen > 1e-4) {
      sample_pos = clamp(
        pos + (g / glen) * (abs(sdf) + 1.75),
        vec2<f32>(0.5),
        vec2<f32>(f32(uniforms.field_width) - 0.5, f32(uniforms.field_height) - 0.5),
      );
    }
  }

  let irradiance = sample_cascade0_irradiance(sample_pos);
  let reflected = mul_spec(albedo, irradiance);

  var display_radiance: Spectral8;
  var bounce_radiance: Spectral8;
  if (sdf <= 0.0) {
    display_radiance = add_spec(emit, reflected);
    bounce_radiance = scale_spec(reflected, uniforms.bounce_gain);
  } else {
    // Non-solid Xuan air/substrate transmits incident field + Yin diffuse reflection when inverted.
    let yin_reflect = mul_spec(albedo, irradiance);
    display_radiance = add_spec(add_spec(emit, scale_spec(irradiance, 0.85)), yin_reflect);
    bounce_radiance = zero_spec();
  }

  radiance_spectral[p_idx] = pack_spec(display_radiance);
  next_bounce[p_idx] = pack_spec(bounce_radiance);
}
