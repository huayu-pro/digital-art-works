// General Relativity Schwarzschild Metric 64-Step RK4 Null Geodesic Lensing Shader
// Integrates d^2u/dphi^2 + u = (3/2) r_s u^2 (u = 1/r) per screen ray, captures event horizon
// (r <= r_s -> pure pine-soot light-absorbing void) and photon-sphere Einstein rings, and projects
// asymptotic sky rays onto the precessed 28-Mansions starfield & Northern Song Su Song graticule.

struct SchwarzschildUniform {
  viewport: vec2<u32>,
  star_count: u32,
  max_steps: u32,
  // metric_params = (rs, observer_r, fov_y_rad, scale_weight)
  metric_params: vec4<f32>,
  // camera_forward = (fx, fy, fz, exposure)
  camera_forward: vec4<f32>,
  // camera_right = (rx, ry, rz, aspect)
  camera_right: vec4<f32>,
  // camera_up = (ux, uy, uz, time_sec)
  camera_up: vec4<f32>,
  // bh_dir_and_dist = (bx, by, bz, bh_distance)
  bh_dir_and_dist: vec4<f32>,
  // sky_params = (lst_rad, obs_lat_rad, obliquity_rad, polarity)
  sky_params: vec4<f32>,
  // grid_and_logdepth = (grid_intensity, star_gain, log_c, inv_log_denom)
  grid_and_logdepth: vec4<f32>,
  // rk4_params = (h_min, h_max, escape_u, photon_ring_gain)
  rk4_params: vec4<f32>,
};

struct StarGpuRecord {
  dir_mag: vec4<f32>,
  color_meta: vec4<f32>,
};

struct GeodesicProbeResult {
  impact_b: f32,
  deflection_rad: f32,
  min_r_over_rs: f32,
  status: u32,
};

@group(0) @binding(0) var<uniform> uniforms: SchwarzschildUniform;
@group(0) @binding(1) var<storage, read> stars: array<StarGpuRecord>;
@group(0) @binding(2) var<storage, read> star_bins: array<vec2<u32>>;
@group(0) @binding(3) var<storage, read> star_indices: array<u32>;
@group(0) @binding(4) var<uniform> xiu_ra_boundaries: array<vec4<f32>, 7>;
@group(0) @binding(5) var<storage, read_write> field_spectral: array<vec4<u32>>;
@group(0) @binding(6) var color_out: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(7) var<storage, read> probe_b_in: array<f32>;
@group(0) @binding(8) var<storage, read_write> probe_out: array<GeodesicProbeResult>;
// Pre-baked equirectangular HDR celestial sphere (2048x1024 rgba16float) from 407 precessed
// stars + Northern Song Su Song equatorial/ecliptic/28-Xiu coordinate reticle.
@group(0) @binding(9) var sky_bake_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var celestial_sky: texture_2d<f32>;
@group(0) @binding(11) var sky_sampler: sampler;

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const INV_TAU: f32 = 0.15915494309;
const INV_PI: f32 = 0.31830988618;
const HALF_PI: f32 = 1.57079632679;
const STAR_BIN_RA: u32 = 64u;
const STAR_BIN_DEC: u32 = 32u;

const STATUS_ESCAPED: u32 = 0u;
const STATUS_CAPTURED: u32 = 1u;
const STATUS_PHOTON_RING: u32 = 2u;

const D65_0 = vec4<f32>(0.4998, 0.8668, 1.1592, 1.0769);
const D65_1 = vec4<f32>(0.9579, 0.8329, 0.7828, 0.6994);

const CINNABAR_0 = vec4<f32>(0.04, 0.04, 0.05, 0.07);
const CINNABAR_1 = vec4<f32>(0.16, 0.68, 0.82, 0.84);

const AZURITE_0 = vec4<f32>(0.18, 0.44, 0.56, 0.28);
const AZURITE_1 = vec4<f32>(0.11, 0.07, 0.06, 0.06);

const GOLD_0 = vec4<f32>(0.28, 0.31, 0.39, 0.68);
const GOLD_1 = vec4<f32>(0.86, 0.93, 0.95, 0.96);

const CIE_X_LO = vec4<f32>(0.001423, 0.108585, 0.057183, 0.090576);
const CIE_X_HI = vec4<f32>(0.408035, 0.303456, 0.028315, 0.000260);
const CIE_Y_LO = vec4<f32>(0.000216, 0.006716, 0.077874, 0.375669);
const CIE_Y_HI = vec4<f32>(0.393147, 0.133426, 0.012655, 0.000297);
const CIE_Z_LO = vec4<f32>(0.008936, 0.538355, 0.421671, 0.029675);
const CIE_Z_HI = vec4<f32>(0.000530, 0.000001, 0.000000, 0.000000);
const D65_WB = vec3<f32>(1.084866, 1.056832, 1.158018);

var<workgroup> wg_bh_dir: vec3<f32>;
var<workgroup> wg_cos_lst: f32;
var<workgroup> wg_sin_lst: f32;
var<workgroup> wg_tan_half_fov: f32;
var<workgroup> wg_inv_rs: f32;
var<workgroup> wg_u0: f32;
var<workgroup> wg_u0_lapse: f32;

struct GeodesicResult {
  status: u32,
  phi_final: f32,
  deflection_rad: f32,
  min_r_over_rs: f32,
};

// Core 64-step 4th-order Runge-Kutta integrator for Schwarzschild null geodesics:
//   du / dphi = v
//   dv / dphi = (3/2) r_s u^2 - u      (where u = 1 / r)
fn integrate_schwarzschild_geodesic(
  sin_alpha: f32,
  cos_alpha: f32,
  rs: f32,
  r_obs: f32,
  compute_deflection: bool,
) -> GeodesicResult {
  var out_r: GeodesicResult;
  out_r.status = STATUS_CAPTURED;
  out_r.phi_final = 0.0;
  out_r.deflection_rad = 0.0;
  out_r.min_r_over_rs = 0.0;

  let inv_rs = 1.0 / max(1e-6, rs);
  let u0 = 1.0 / max(r_obs, rs * 1.05);
  let lapse = sqrt(max(1e-6, 1.0 - rs * u0));

  if (sin_alpha <= 1e-4 && cos_alpha > 0.0) {
    return out_r;
  }
  if (sin_alpha <= 1e-4 && cos_alpha <= 0.0) {
    out_r.status = STATUS_ESCAPED;
    out_r.phi_final = 0.0;
    out_r.min_r_over_rs = r_obs * inv_rs;
    return out_r;
  }

  let alpha = select(0.0, atan2(sin_alpha, cos_alpha), compute_deflection);
  let half_rs = 1.5 * rs;
  let h_min = uniforms.rk4_params.x;
  let h_span = uniforms.rk4_params.y - h_min;
  let escape_u = uniforms.rk4_params.z;
  let max_steps = min(64u, uniforms.max_steps);

  var u = u0;
  var v = u0 * lapse * (cos_alpha / sin_alpha);
  var phi = 0.0;
  var max_u = u0;

  for (var step = 0u; step < max_steps; step++) {
    let weak = clamp(1.0 - half_rs * u, 0.0, 1.0);
    let h = h_min + h_span * (weak * weak);
    let h2 = 0.5 * h;

    let u_prev = u;
    let phi_prev = phi;

    let k1u = v;
    let k1v = (half_rs * u - 1.0) * u;

    let u2 = u + h2 * k1u;
    let v2 = v + h2 * k1v;
    let k2u = v2;
    let k2v = (half_rs * u2 - 1.0) * u2;

    let u3 = u + h2 * k2u;
    let v3 = v + h2 * k2v;
    let k3u = v3;
    let k3v = (half_rs * u3 - 1.0) * u3;

    let u4 = u + h * k3u;
    let v4 = v + h * k3v;
    let k4u = v4;
    let k4v = (half_rs * u4 - 1.0) * u4;

    let step_scale = h * (1.0 / 6.0);
    u = u + step_scale * (k1u + 2.0 * (k2u + k3u) + k4u);
    v = v + step_scale * (k1v + 2.0 * (k2v + k3v) + k4v);
    phi = phi + h;

    max_u = max(max_u, u);

    if (u >= inv_rs) {
      out_r.status = STATUS_CAPTURED;
      out_r.phi_final = phi;
      out_r.deflection_rad = phi - (PI - alpha);
      out_r.min_r_over_rs = 1.0;
      return out_r;
    }

    if (u <= escape_u && v < 0.0) {
      let denom = max(1e-9, u_prev - u);
      let frac = clamp((u_prev - escape_u) / denom, 0.0, 1.0);
      let phi_esc = phi_prev + frac * h;
      out_r.status = STATUS_ESCAPED;
      out_r.phi_final = phi_esc;
      out_r.deflection_rad = phi_esc - (PI - alpha);
      out_r.min_r_over_rs = 1.0 / max(1e-6, max_u * rs);
      return out_r;
    }
  }

  let captured = (u > (2.0 / 3.0) * inv_rs) && (v > 0.0);
  out_r.status = select(STATUS_PHOTON_RING, STATUS_CAPTURED, captured);
  out_r.phi_final = phi;
  out_r.deflection_rad = phi - (PI - alpha);
  out_r.min_r_over_rs = 1.0 / max(1e-6, max_u * rs);
  return out_r;
}

fn wrap_tau(a: f32) -> f32 {
  let m = a - TAU * floor(a * INV_TAU);
  return select(m, m + TAU, m < 0.0);
}

fn pack_spectrum(lo: vec4<f32>, hi: vec4<f32>) -> vec4<u32> {
  return vec4<u32>(
    pack2x16float(lo.xy),
    pack2x16float(lo.zw),
    pack2x16float(hi.xy),
    pack2x16float(hi.zw),
  );
}

fn unpack_spectrum_lo(v: vec4<u32>) -> vec4<f32> {
  let a = unpack2x16float(v.x);
  let b = unpack2x16float(v.y);
  return vec4<f32>(a.x, a.y, b.x, b.y);
}

fn unpack_spectrum_hi(v: vec4<u32>) -> vec4<f32> {
  let c = unpack2x16float(v.z);
  let d = unpack2x16float(v.w);
  return vec4<f32>(c.x, c.y, d.x, d.y);
}

fn spectral_to_linear_rec2020(lo: vec4<f32>, hi: vec4<f32>) -> vec3<f32> {
  let xyz = vec3<f32>(
    dot(lo, CIE_X_LO) + dot(hi, CIE_X_HI),
    dot(lo, CIE_Y_LO) + dot(hi, CIE_Y_HI),
    dot(lo, CIE_Z_LO) + dot(hi, CIE_Z_HI),
  ) * D65_WB;
  return max(
    vec3<f32>(0.0),
    mat3x3<f32>(
      vec3<f32>(1.71665119, -0.66668435, 0.01763986),
      vec3<f32>(-0.35567078, 1.61648124, -0.04277061),
      vec3<f32>(-0.25336628, 0.01576855, 0.94210312),
    ) * xyz,
  );
}

fn gamut_compress(rec2020: vec3<f32>) -> vec3<f32> {
  let luma = dot(rec2020, vec3<f32>(0.2126, 0.7152, 0.0722));
  let min_c = min(rec2020.r, min(rec2020.g, rec2020.b));
  if (min_c < 0.0) {
    let t = clamp(luma / max(luma - min_c, 1e-6), 0.0, 1.0);
    return mix(vec3<f32>(luma), rec2020, t);
  }
  return rec2020;
}

fn agx_contrast3(x: f32) -> f32 {
  let v = clamp(x, 0.0, 1.0);
  let v2 = v * v;
  let v4 = v2 * v2;
  return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
}

fn agx_filmic3(rec709: vec3<f32>) -> vec3<f32> {
  let inset = mat3x3<f32>(
    vec3<f32>(0.842479062253094, 0.0784335999999992, 0.0792237451477643),
    vec3<f32>(0.0423282422610123, 0.878468636469772, 0.0791661274605434),
    vec3<f32>(0.0423756549057051, 0.0784336, 0.879142973793104),
  ) * max(rec709, vec3<f32>(0.0));
  let logv = log2(max(inset, vec3<f32>(1e-10)));
  let norm = (logv - vec3<f32>(-12.47393)) / (4.026069 - (-12.47393));
  let mapped = vec3<f32>(agx_contrast3(norm.r), agx_contrast3(norm.g), agx_contrast3(norm.b));
  let outset = mat3x3<f32>(
    vec3<f32>(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
    vec3<f32>(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
    vec3<f32>(-0.0990297440797205, -0.0980377206830521, 1.19758576511639),
  ) * mapped;
  let lifted = clamp((outset - vec3<f32>(0.1)) / (1.0 - 0.1), vec3<f32>(0.0), vec3<f32>(1.0));
  return clamp(pow(lifted, vec3<f32>(1.5)), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_rec2020_to_srgb(rec2020: vec3<f32>, exposure: f32) -> vec3<f32> {
  let compressed = gamut_compress(rec2020 * exposure);
  let lin = clamp(
    mat3x3<f32>(
      vec3<f32>(1.6604910, -0.1245505, -0.0181508),
      vec3<f32>(-0.5876411, 1.1328999, -0.1005789),
      vec3<f32>(-0.0728499, -0.0083494, 1.1187297),
    ) * compressed,
    vec3<f32>(0.0),
    vec3<f32>(1.0),
  );
  let agx = agx_filmic3(lin);
  let s1 = sqrt(agx);
  let s2 = sqrt(s1);
  let s3 = sqrt(s2);
  let curve = clamp(0.662002687 * s1 + 0.684122060 * s2 - 0.323583601 * s3 - 0.022541147 * agx, vec3<f32>(0.0), vec3<f32>(1.0));
  return select(curve, agx * 12.92, agx <= vec3<f32>(0.0031308));
}

fn star_bv_spectrum_lo(bv: f32) -> vec4<f32> {
  let t = clamp((bv + 0.25) * 0.5, 0.0, 1.0);
  return mix(vec4<f32>(1.65, 1.48, 1.25, 1.02), vec4<f32>(0.22, 0.34, 0.56, 0.85), t);
}

fn star_bv_spectrum_hi(bv: f32) -> vec4<f32> {
  let t = clamp((bv + 0.25) * 0.5, 0.0, 1.0);
  return mix(vec4<f32>(0.82, 0.68, 0.55, 0.45), vec4<f32>(1.18, 1.45, 1.62, 1.72), t);
}

fn read_xiu_ra(idx: u32) -> f32 {
  let v = xiu_ra_boundaries[idx >> 2u];
  switch (idx & 3u) {
    case 0u: { return v.x; }
    case 1u: { return v.y; }
    case 2u: { return v.z; }
    default: { return v.w; }
  }
}

struct SkySpectral {
  lo: vec4<f32>,
  hi: vec4<f32>,
};

// Analytic 8-band spectral evaluation of the precessed 28-Mansions starfield & Su Song reticle
// at equatorial unit direction `eq_dir` (RA, Dec).
fn eval_equatorial_sky_spectral(eq_dir: vec3<f32>, ra: f32, dec: f32) -> SkySpectral {
  let cos_dec = max(0.08, cos(dec));
  var spec_lo = vec4<f32>(0.008, 0.011, 0.015, 0.013);
  var spec_hi = vec4<f32>(0.011, 0.010, 0.009, 0.008);

  let grid_gain = uniforms.grid_and_logdepth.x;
  if (grid_gain > 0.001) {
    let eq_line = exp(-dec * dec * 45000.0);

    let obliq = uniforms.sky_params.z;
    let ecl_normal = vec3<f32>(0.0, -sin(obliq), cos(obliq));
    let ecl_dist = abs(dot(eq_dir, ecl_normal));
    let ecl_line = exp(-ecl_dist * ecl_dist * 42000.0);

    let dec_cell = abs(fract((dec + HALF_PI) * (12.0 * INV_PI) + 0.5) - 0.5) * (PI / 12.0);
    let par_line = exp(-dec_cell * dec_cell * 65000.0);

    let xiu_coarse = u32(floor((ra * INV_TAU) * 28.0)) % 28u;
    var min_xiu_d = 10.0;
    for (var k = 0u; k < 5u; k++) {
      let idx = (xiu_coarse + 26u + k) % 28u;
      let b_ra = read_xiu_ra(idx);
      var diff = abs(ra - b_ra);
      diff = min(diff, TAU - diff) * cos_dec;
      min_xiu_d = min(min_xiu_d, diff);
    }
    let xiu_line = exp(-min_xiu_d * min_xiu_d * 52000.0);

    let ra_tick = abs(fract((ra * INV_TAU) * 24.0 + 0.5) - 0.5) * (TAU / 24.0) * cos_dec;
    let ra_line = exp(-ra_tick * ra_tick * 80000.0) * 0.45;

    let mesh_azurite = (par_line * 0.55 + xiu_line * 0.85 + ra_line) * grid_gain;
    spec_lo += AZURITE_0 * D65_0 * mesh_azurite;
    spec_hi += AZURITE_1 * D65_1 * mesh_azurite;

    spec_lo += CINNABAR_0 * D65_0 * (eq_line * 1.35 * grid_gain);
    spec_hi += CINNABAR_1 * D65_1 * (eq_line * 1.35 * grid_gain);

    spec_lo += GOLD_0 * D65_0 * (ecl_line * 1.15 * grid_gain);
    spec_hi += GOLD_1 * D65_1 * (ecl_line * 1.15 * grid_gain);
  }

  let ra_bin = min(STAR_BIN_RA - 1u, u32(floor((ra * INV_TAU) * f32(STAR_BIN_RA))));
  let dec_bin = min(STAR_BIN_DEC - 1u, u32(floor(((dec + HALF_PI) * INV_PI) * f32(STAR_BIN_DEC))));
  let bin = star_bins[dec_bin * STAR_BIN_RA + ra_bin];
  let star_gain = uniforms.grid_and_logdepth.y;

  let count = min(bin.y, 16u);
  for (var i = 0u; i < count; i++) {
    let s_idx = star_indices[bin.x + i];
    let st = stars[s_idx];
    let diff = eq_dir - st.dir_mag.xyz;
    let chord2 = dot(diff, diff);
    let psf = exp(-chord2 * 95000.0);
    if (psf > 0.002) {
      let flux = st.color_meta.z * star_gain * psf;
      spec_lo += star_bv_spectrum_lo(st.color_meta.x) * flux;
      spec_hi += star_bv_spectrum_hi(st.color_meta.x) * flux;
    }
  }

  var out_sky: SkySpectral;
  out_sky.lo = spec_lo;
  out_sky.hi = spec_hi;
  return out_sky;
}

// Pass 0 (Epoch-Update Only): Bake 407 precessed J2000->Date stars + Northern Song Su Song
// equatorial/ecliptic/28-Xiu coordinate reticle into a 2048x1024 HDR Rec.2020 celestial texture
// so 4K lensing rays perform hardware-bilinear anti-aliased sky lookups after 64-step RK4.
@compute @workgroup_size(16, 8)
fn bake_celestial_sky(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= uniforms.viewport.x || id.y >= uniforms.viewport.y) {
    return;
  }
  let dims = vec2<f32>(f32(uniforms.viewport.x), f32(uniforms.viewport.y));
  let uv = (vec2<f32>(f32(id.x) + 0.5, f32(id.y) + 0.5)) / dims;
  let ra = uv.x * TAU;
  let dec = uv.y * PI - HALF_PI;
  let c_dec = cos(dec);
  let eq_dir = vec3<f32>(c_dec * cos(ra), c_dec * sin(ra), sin(dec));

  let sky = eval_equatorial_sky_spectral(eq_dir, ra, dec);
  let rec2020 = spectral_to_linear_rec2020(sky.lo, sky.hi);
  textureStore(sky_bake_out, vec2<i32>(id.xy), vec4<f32>(rec2020, 1.0));
}

fn init_workgroup_lensing() {
  wg_bh_dir = normalize(uniforms.bh_dir_and_dist.xyz);
  wg_cos_lst = cos(uniforms.sky_params.x);
  wg_sin_lst = sin(uniforms.sky_params.x);
  wg_tan_half_fov = tan(uniforms.metric_params.z * 0.5);
  let rs = uniforms.metric_params.x;
  let r_obs = uniforms.metric_params.y;
  wg_inv_rs = 1.0 / max(1e-6, rs);
  wg_u0 = 1.0 / max(r_obs, rs * 1.05);
  wg_u0_lapse = wg_u0 * sqrt(max(1e-6, 1.0 - rs * wg_u0));
}

// Fast workgroup-precomputed variant of the identical 64-step RK4 integrator for 4K / field passes.
fn integrate_schwarzschild_geodesic_wg(sin_alpha: f32, cos_alpha: f32) -> GeodesicResult {
  var out_r: GeodesicResult;
  out_r.status = STATUS_CAPTURED;
  out_r.phi_final = 0.0;
  out_r.deflection_rad = 0.0;
  out_r.min_r_over_rs = 0.0;

  let rs = uniforms.metric_params.x;
  let inv_rs = wg_inv_rs;
  let u0 = wg_u0;

  if (sin_alpha <= 1e-4 && cos_alpha > 0.0) {
    return out_r;
  }
  if (sin_alpha <= 1e-4 && cos_alpha <= 0.0) {
    out_r.status = STATUS_ESCAPED;
    out_r.min_r_over_rs = uniforms.metric_params.y * inv_rs;
    return out_r;
  }

  let half_rs = 1.5 * rs;
  let h_min = uniforms.rk4_params.x;
  let h_span = uniforms.rk4_params.y - h_min;
  let escape_u = uniforms.rk4_params.z;
  let max_steps = min(64u, uniforms.max_steps);

  var u = u0;
  var v = wg_u0_lapse * (cos_alpha / sin_alpha);
  var phi = 0.0;
  var max_u = u0;

  for (var step = 0u; step < max_steps; step++) {
    let weak = clamp(1.0 - half_rs * u, 0.0, 1.0);
    let h = h_min + h_span * (weak * weak);
    let h2 = 0.5 * h;
    let u_prev = u;
    let phi_prev = phi;

    let k1u = v;
    let k1v = (half_rs * u - 1.0) * u;
    let u2 = u + h2 * k1u;
    let v2 = v + h2 * k1v;
    let k2u = v2;
    let k2v = (half_rs * u2 - 1.0) * u2;
    let u3 = u + h2 * k2u;
    let v3 = v + h2 * k2v;
    let k3u = v3;
    let k3v = (half_rs * u3 - 1.0) * u3;
    let u4 = u + h * k3u;
    let v4 = v + h * k3v;
    let k4u = v4;
    let k4v = (half_rs * u4 - 1.0) * u4;

    let step_scale = h * (1.0 / 6.0);
    u = u + step_scale * (k1u + 2.0 * (k2u + k3u) + k4u);
    v = v + step_scale * (k1v + 2.0 * (k2v + k3v) + k4v);
    phi = phi + h;
    max_u = max(max_u, u);

    if (u >= inv_rs) {
      out_r.status = STATUS_CAPTURED;
      out_r.phi_final = phi;
      out_r.min_r_over_rs = 1.0;
      return out_r;
    }
    if (u <= escape_u && v < 0.0) {
      let frac = clamp((u_prev - escape_u) / max(1e-9, u_prev - u), 0.0, 1.0);
      out_r.status = STATUS_ESCAPED;
      out_r.phi_final = phi_prev + frac * h;
      out_r.min_r_over_rs = 1.0 / max(1e-6, max_u * rs);
      return out_r;
    }
  }

  let captured = (u > (2.0 / 3.0) * inv_rs) && (v > 0.0);
  out_r.status = select(STATUS_PHOTON_RING, STATUS_CAPTURED, captured);
  out_r.phi_final = phi;
  out_r.min_r_over_rs = 1.0 / max(1e-6, max_u * rs);
  return out_r;
}

// Pass A: Render Schwarzschild-lensed celestial sphere into 8-band spectral radiance field
// (512x256) for seamless Radiance Cascades / Spectral Tonemap / RD-ASCII quantization.
@compute @workgroup_size(16, 8)
fn render_lensing_field(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32,
) {
  if (lidx == 0u) {
    init_workgroup_lensing();
  }
  workgroupBarrier();

  if (id.x >= uniforms.viewport.x || id.y >= uniforms.viewport.y) {
    return;
  }

  let dims = vec2<f32>(f32(uniforms.viewport.x), f32(uniforms.viewport.y));
  let uv = (vec2<f32>(f32(id.x) + 0.5, f32(id.y) + 0.5) / dims) * 2.0 - vec2<f32>(1.0);
  let rd = normalize(
    uniforms.camera_forward.xyz +
    uniforms.camera_right.xyz * (uv.x * uniforms.camera_right.w * wg_tan_half_fov) -
    uniforms.camera_up.xyz * (uv.y * wg_tan_half_fov),
  );

  let bh_dir = wg_bh_dir;
  let cos_alpha = clamp(dot(rd, bh_dir), -1.0, 1.0);
  let perp = rd - bh_dir * cos_alpha;
  let sin_alpha = length(perp);
  let e1 = -bh_dir;
  let e2 = select(uniforms.camera_right.xyz, perp / max(1e-6, sin_alpha), sin_alpha > 1e-5);

  let geo = integrate_schwarzschild_geodesic_wg(sin_alpha, cos_alpha);
  let scale_weight = clamp(uniforms.metric_params.w, 0.0, 1.0);

  var spec_lo = vec4<f32>(0.0);
  var spec_hi = vec4<f32>(0.0);
  if (geo.status != STATUS_CAPTURED) {
    let sky_dir = normalize(e1 * cos(geo.phi_final) + e2 * sin(geo.phi_final));
    let eq_dir = normalize(vec3<f32>(
      sky_dir.x * wg_cos_lst - sky_dir.y * wg_sin_lst,
      sky_dir.x * wg_sin_lst + sky_dir.y * wg_cos_lst,
      sky_dir.z,
    ));
    let ra = wrap_tau(atan2(eq_dir.y, eq_dir.x));
    let dec = asin(clamp(eq_dir.z, -1.0, 1.0));
    let sky = eval_equatorial_sky_spectral(eq_dir, ra, dec);

    let ring_d = abs(geo.min_r_over_rs - 1.5);
    let ring_att = 1.0 / (1.0 + ring_d * ring_d * 180.0);
    let ring_boost = uniforms.rk4_params.w * (ring_att + select(0.0, 1.5, geo.status == STATUS_PHOTON_RING));
    spec_lo = (sky.lo + GOLD_0 * D65_0 * ring_boost) * scale_weight;
    spec_hi = (sky.hi + GOLD_1 * D65_1 * ring_boost) * scale_weight;
  }

  let idx = id.y * uniforms.viewport.x + id.x;
  if (scale_weight < 0.999) {
    let prev = field_spectral[idx];
    field_spectral[idx] = pack_spectrum(unpack_spectrum_lo(prev) + spec_lo, unpack_spectrum_hi(prev) + spec_hi);
  } else {
    field_spectral[idx] = pack_spectrum(spec_lo, spec_hi);
  }
}

// Pass B: Native 4K (3840x2160) direct render pass (< 2.0 ms budget) running genuine 64-step RK4
// per ray followed by hardware-bilinear projection onto the precessed 28-Mansions & Su Song sky.
@compute @workgroup_size(16, 8)
fn render_lensing_4k(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32,
) {
  if (lidx == 0u) {
    init_workgroup_lensing();
  }
  workgroupBarrier();

  if (id.x >= uniforms.viewport.x || id.y >= uniforms.viewport.y) {
    return;
  }

  let dims = vec2<f32>(f32(uniforms.viewport.x), f32(uniforms.viewport.y));
  let uv = (vec2<f32>(f32(id.x) + 0.5, f32(id.y) + 0.5) / dims) * 2.0 - vec2<f32>(1.0);
  let rd = normalize(
    uniforms.camera_forward.xyz +
    uniforms.camera_right.xyz * (uv.x * uniforms.camera_right.w * wg_tan_half_fov) -
    uniforms.camera_up.xyz * (uv.y * wg_tan_half_fov),
  );

  let bh_dir = wg_bh_dir;
  let cos_alpha = clamp(dot(rd, bh_dir), -1.0, 1.0);
  let perp = rd - bh_dir * cos_alpha;
  let sin_alpha = length(perp);
  let e1 = -bh_dir;
  let e2 = select(uniforms.camera_right.xyz, perp / max(1e-6, sin_alpha), sin_alpha > 1e-5);

  let geo = integrate_schwarzschild_geodesic_wg(sin_alpha, cos_alpha);

  var rgb = vec3<f32>(0.0);
  if (geo.status != STATUS_CAPTURED) {
    let sky_dir = e1 * cos(geo.phi_final) + e2 * sin(geo.phi_final);
    let eq_dir = vec3<f32>(
      sky_dir.x * wg_cos_lst - sky_dir.y * wg_sin_lst,
      sky_dir.x * wg_sin_lst + sky_dir.y * wg_cos_lst,
      sky_dir.z,
    );
    let ra = wrap_tau(atan2(eq_dir.y, eq_dir.x));
    let dec = asin(clamp(eq_dir.z, -1.0, 1.0));
    let sky_uv = vec2<f32>(ra * INV_TAU, (dec + HALF_PI) * INV_PI);

    var rec2020 = textureSampleLevel(celestial_sky, sky_sampler, sky_uv, 0.0).rgb;
    let ring_d = abs(geo.min_r_over_rs - 1.5);
    let ring_att = 1.0 / (1.0 + ring_d * ring_d * 220.0);
    let ring_boost = uniforms.rk4_params.w * (ring_att + select(0.0, 1.5, geo.status == STATUS_PHOTON_RING));
    // Gold-leaf D65 Rec.2020 photon-ring radiance vector
    rec2020 += vec3<f32>(0.88, 0.72, 0.34) * ring_boost;
    rgb = linear_rec2020_to_srgb(rec2020, uniforms.camera_forward.w);

    let polarity = clamp(uniforms.sky_params.w, 0.0, 1.0);
    if (polarity > 0.0) {
      let inv_rgb = vec3<f32>(0.90, 0.86, 0.77) - rgb * 0.85;
      rgb = mix(rgb, clamp(inv_rgb, vec3<f32>(0.0), vec3<f32>(1.0)), polarity * 0.8);
    }
  }
  textureStore(color_out, vec2<i32>(id.xy), vec4<f32>(rgb, 1.0));
}

// Pass C: GPU numerical verification probe running the exact same 64-step RK4 integrator over
// an array of impact parameters `b` for automated Rust <-> WGSL cross-check of b_c = 3*sqrt(3)/2 * r_s.
@compute @workgroup_size(64, 1, 1)
fn verify_geodesic_batch(@builtin(global_invocation_id) id: vec3<u32>) {
  let count = uniforms.viewport.x;
  if (id.x >= count) {
    return;
  }
  let impact_b = probe_b_in[id.x];
  let rs = uniforms.metric_params.x;
  let r_obs = uniforms.metric_params.y;
  let u0 = 1.0 / max(r_obs, rs * 1.05);
  let lapse = sqrt(max(1e-6, 1.0 - rs * u0));
  let sin_alpha = clamp(impact_b * u0 * lapse, 0.0, 1.0);
  let cos_alpha = sqrt(max(0.0, 1.0 - sin_alpha * sin_alpha));

  let geo = integrate_schwarzschild_geodesic(sin_alpha, cos_alpha, rs, r_obs, true);
  var res: GeodesicProbeResult;
  res.impact_b = impact_b;
  res.deflection_rad = geo.deflection_rad;
  res.min_r_over_rs = geo.min_r_over_rs;
  res.status = geo.status;
  probe_out[id.x] = res;
}
