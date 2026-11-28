// Round 11 one-shot Xuan-paper bake (512 x 512, rgba8unorm):
//   R = fibre micro-height   G = fibre direction   B = capillary porosity   A = warm pulp tonality
// Deterministic from `seed`; baked once at init, never in the render loop.
struct BakeUniform {
  size: u32,
  seed: u32,
  _pad0: u32,
  _pad1: u32,
};

@group(0) @binding(0) var<uniform> u: BakeUniform;
@group(0) @binding(1) var out_tex: texture_storage_2d<rgba8unorm, write>;

fn wrap_unit(v: f32) -> f32 {
  return fract(v + 1.0);
}

fn hash2(ix: i32, iy: i32, seed: u32) -> f32 {
  var h = (bitcast<u32>(ix) * 0x8da6b343u) ^ (bitcast<u32>(iy) * 0xd8163841u) ^ (seed * 0x9e3779b1u);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  h = h ^ (h >> 15u);
  return f32(h) / 4294967296.0;
}

fn fade(t: f32) -> f32 {
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

fn value_noise(x: f32, y: f32, period: i32, seed: u32) -> f32 {
  let x0 = i32(floor(x));
  let y0 = i32(floor(y));
  let fx = fade(x - floor(x));
  let fy = fade(y - floor(y));
  let xx0 = ((x0 % period) + period) % period;
  let yy0 = ((y0 % period) + period) % period;
  let xx1 = (xx0 + 1) % period;
  let yy1 = (yy0 + 1) % period;
  let c00 = hash2(xx0, yy0, seed);
  let c10 = hash2(xx1, yy0, seed);
  let c01 = hash2(xx0, yy1, seed);
  let c11 = hash2(xx1, yy1, seed);
  return mix(mix(c00, c10, fx), mix(c01, c11, fx), fy);
}

fn fbm(u: f32, v: f32, octaves: u32, base_period: i32, seed: u32) -> f32 {
  var sum = 0.0;
  var norm = 0.0;
  var amp = 1.0;
  var period = base_period;
  for (var o = 0u; o < octaves; o++) {
    sum += value_noise(u * f32(period), v * f32(period), period, seed + o * 0x9e37u) * amp;
    norm += amp;
    amp *= 0.5;
    period = period * 2;
  }
  return select(0.0, sum / norm, norm > 0.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.size || id.y >= u.size) {
    return;
  }
  let size_f = f32(u.size);
  let uv = (vec2<f32>(f32(id.x), f32(id.y)) + 0.5) / size_f;

  // Cloud flocculence (isotropic) + anisotropic vertical "拉丝" fibre.
  let cloud = fbm(uv.x, uv.y, 4u, 3, u.seed);
  let stretched = wrap_unit(uv.y * 16.0);
  let dir = value_noise(uv.x * 5.0, stretched * 5.0, 5, u.seed + 7u);
  let micro = value_noise(uv.x * 64.0, uv.y * 64.0, 64, u.seed + 19u);
  let height = clamp(0.55 * cloud + 0.30 * dir + 0.15 * micro, 0.0, 1.0);

  // Smooth direction field from the cloud gradient.
  let e = 1.0 / size_f;
  let dx = fbm(wrap_unit(uv.x + e), uv.y, 4u, 3, u.seed) - fbm(wrap_unit(uv.x - e), uv.y, 4u, 3, u.seed);
  let dy = fbm(uv.x, wrap_unit(uv.y + e), 4u, 3, u.seed) - fbm(uv.x, wrap_unit(uv.y - e), 4u, 3, u.seed);
  let direction = fract(atan2(dy, dx) / 6.28318530718 + 0.5);

  // Ridged capillary pore channels.
  let raw = fbm(uv.x, uv.y, 5u, 6, u.seed + 3u);
  let porosity = clamp(1.0 - abs(2.0 * raw - 1.0), 0.0, 1.0);
  let warmth = clamp(0.5 + 0.5 * fbm(uv.x * 0.5, uv.y * 0.5, 3u, 2, u.seed + 11u), 0.0, 1.0);

  textureStore(
    out_tex,
    vec2<i32>(id.xy),
    vec4<f32>(height, direction, porosity, warmth),
  );
}