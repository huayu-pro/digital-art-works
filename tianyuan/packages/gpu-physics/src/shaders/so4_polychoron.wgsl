// 4D SO(4) Higher-Dimensional Polychoron Real-Time Hyperplane Slicing & Stereographic SDF Shader
// Zhu Shijie's 《四元玉鉴》 4-variable space unified with TIANYUAN-16 MMIO 0x2001..0x2007 and
// Round 02-03 8-band Spectral Radiance Cascades + Rate-Distortion ASCII pipeline.

struct So4Uniform {
  viewport: vec2<u32>,
  shape_id: u32,
  flags: u32,
  // base_angles_lo = (xy, xz, xw, yz)
  base_angles_lo: vec4<f32>,
  // base_angles_hi = (yw, zw, omega_time_scale, w_slice_bias)
  base_angles_hi: vec4<f32>,
  // geom_params = (radius, tube_radius, stereo_radius, projection_blend)
  geom_params: vec4<f32>,
  // camera_pos = (x, y, z, fov_y_rad)
  camera_pos: vec4<f32>,
  // camera_target = (x, y, z, scale_weight)
  camera_target: vec4<f32>,
  // log_depth_params = (log_c, z_far, inv_log_denom, polarity)
  log_depth_params: vec4<f32>,
  // material_params = (primary_mat_id, accent_mat_id, emission_gain, time_sec)
  material_params: vec4<f32>,
};

struct SceneCellOptics {
  emit_packed: vec4<u32>,
  albedo_packed: vec4<u32>,
  flags: u32,
  glyph_id: u32,
  wear: f32,
  fracture_seed: u32,
};

@group(0) @binding(0) var<storage, read> vm_ram: array<u32>;
@group(0) @binding(1) var<uniform> uniforms: So4Uniform;
@group(0) @binding(2) var<storage, read_write> field_spectral: array<vec4<u32>>;
@group(0) @binding(3) var gbuffer_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var color_out: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(5) var<storage, read_write> scene_optics: array<SceneCellOptics>;
@group(0) @binding(6) var gbuffer_in: texture_2d<f32>;

// MMIO addresses 0x2001..0x2007 (signed Q4.12 fixed point)
const MMIO_SO4_OMEGA_XY: u32 = 0x2001u;
const MMIO_SO4_OMEGA_XZ: u32 = 0x2002u;
const MMIO_SO4_OMEGA_XW: u32 = 0x2003u;
const MMIO_SO4_OMEGA_YZ: u32 = 0x2004u;
const MMIO_SO4_OMEGA_YW: u32 = 0x2005u;
const MMIO_SO4_OMEGA_ZW: u32 = 0x2006u;
const MMIO_SO4_W_SLICE: u32 = 0x2007u;

// 8-band physical mineral reflectance curves (380..730 nm, packages/shared-abi/src/spectra.ts)
const D65_0 = vec4<f32>(0.4998, 0.8668, 1.1592, 1.0769);
const D65_1 = vec4<f32>(0.9579, 0.8329, 0.7828, 0.6994);

const PAPER_0 = vec4<f32>(0.76, 0.81, 0.85, 0.88);
const PAPER_1 = vec4<f32>(0.90, 0.91, 0.91, 0.90);

const INK_0 = vec4<f32>(0.025, 0.024, 0.024, 0.025);
const INK_1 = vec4<f32>(0.027, 0.029, 0.031, 0.033);

const CINNABAR_0 = vec4<f32>(0.04, 0.04, 0.05, 0.07);
const CINNABAR_1 = vec4<f32>(0.16, 0.68, 0.82, 0.84);

const AZURITE_0 = vec4<f32>(0.18, 0.44, 0.56, 0.28);
const AZURITE_1 = vec4<f32>(0.11, 0.07, 0.06, 0.06);

const GOLD_0 = vec4<f32>(0.28, 0.31, 0.39, 0.68);
const GOLD_1 = vec4<f32>(0.86, 0.93, 0.95, 0.96);

// Inline CIE 1931 2-deg observer row vectors (6 hardware dot products, zero dynamic indexing)
const CIE_X_LO = vec4<f32>(0.001423, 0.108585, 0.057183, 0.090576);
const CIE_X_HI = vec4<f32>(0.408035, 0.303456, 0.028315, 0.000260);
const CIE_Y_LO = vec4<f32>(0.000216, 0.006716, 0.077874, 0.375669);
const CIE_Y_HI = vec4<f32>(0.393147, 0.133426, 0.012655, 0.000297);
const CIE_Z_LO = vec4<f32>(0.008936, 0.538355, 0.421671, 0.029675);
const CIE_Z_HI = vec4<f32>(0.000530, 0.000001, 0.000000, 0.000000);
const D65_WB = vec3<f32>(1.084866, 1.056832, 1.158018);

var<workgroup> wg_so4_inv: mat4x4<f32>;
var<workgroup> wg_w_slice: f32;
var<workgroup> wg_cam_fwd: vec3<f32>;
var<workgroup> wg_cam_right: vec3<f32>;
var<workgroup> wg_cam_up: vec3<f32>;
var<workgroup> wg_ro4: vec4<f32>;

fn read_mmio_q4_12(addr: u32) -> f32 {
  let packed = vm_ram[addr >> 1u];
  let raw = (packed >> ((addr & 1u) * 16u)) & 0xffffu;
  let signed_val = (bitcast<i32>(raw << 16u)) >> 16;
  return f32(signed_val) * (1.0 / 4096.0);
}

// 6 elementary 4D SO(4) orthogonal rotation plane matrices (column-major WGSL mat4x4).
fn rot4_xy(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(c, s, 0.0, 0.0),
    vec4<f32>(-s, c, 0.0, 0.0),
    vec4<f32>(0.0, 0.0, 1.0, 0.0),
    vec4<f32>(0.0, 0.0, 0.0, 1.0),
  );
}

fn rot4_xz(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(c, 0.0, s, 0.0),
    vec4<f32>(0.0, 1.0, 0.0, 0.0),
    vec4<f32>(-s, 0.0, c, 0.0),
    vec4<f32>(0.0, 0.0, 0.0, 1.0),
  );
}

fn rot4_xw(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(c, 0.0, 0.0, s),
    vec4<f32>(0.0, 1.0, 0.0, 0.0),
    vec4<f32>(0.0, 0.0, 1.0, 0.0),
    vec4<f32>(-s, 0.0, 0.0, c),
  );
}

fn rot4_yz(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(1.0, 0.0, 0.0, 0.0),
    vec4<f32>(0.0, c, s, 0.0),
    vec4<f32>(0.0, -s, c, 0.0),
    vec4<f32>(0.0, 0.0, 0.0, 1.0),
  );
}

fn rot4_yw(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(1.0, 0.0, 0.0, 0.0),
    vec4<f32>(0.0, c, 0.0, s),
    vec4<f32>(0.0, 0.0, 1.0, 0.0),
    vec4<f32>(0.0, -s, 0.0, c),
  );
}

fn rot4_zw(theta: f32) -> mat4x4<f32> {
  let c = cos(theta);
  let s = sin(theta);
  return mat4x4<f32>(
    vec4<f32>(1.0, 0.0, 0.0, 0.0),
    vec4<f32>(0.0, 1.0, 0.0, 0.0),
    vec4<f32>(0.0, 0.0, c, s),
    vec4<f32>(0.0, 0.0, -s, c),
  );
}

fn init_workgroup_so4() {
  let dt = uniforms.base_angles_hi.z;
  let a_xy = uniforms.base_angles_lo.x + read_mmio_q4_12(MMIO_SO4_OMEGA_XY) * dt;
  let a_xz = uniforms.base_angles_lo.y + read_mmio_q4_12(MMIO_SO4_OMEGA_XZ) * dt;
  let a_xw = uniforms.base_angles_lo.z + read_mmio_q4_12(MMIO_SO4_OMEGA_XW) * dt;
  let a_yz = uniforms.base_angles_lo.w + read_mmio_q4_12(MMIO_SO4_OMEGA_YZ) * dt;
  let a_yw = uniforms.base_angles_hi.x + read_mmio_q4_12(MMIO_SO4_OMEGA_YW) * dt;
  let a_zw = uniforms.base_angles_hi.y + read_mmio_q4_12(MMIO_SO4_OMEGA_ZW) * dt;

  let r = rot4_zw(a_zw) * rot4_yw(a_yw) * rot4_yz(a_yz) * rot4_xw(a_xw) * rot4_xz(a_xz) * rot4_xy(a_xy);
  wg_so4_inv = transpose(r);
  wg_w_slice = read_mmio_q4_12(MMIO_SO4_W_SLICE) + uniforms.base_angles_hi.w;

  let ro = uniforms.camera_pos.xyz;
  let fwd = normalize(uniforms.camera_target.xyz - ro);
  let right = normalize(cross(fwd, vec3<f32>(0.0, 1.0, 0.0)));
  let up = cross(right, fwd);
  if ((uniforms.flags & 1u) != 0u) {
    // Kooima generalized off-axis perspective: fixed world-space screen basis
    // (Right = +X, Up = +Y, Normal = +Z), eye position `ro` shifts off-axis.
    wg_cam_fwd = vec3<f32>(0.0, 0.0, -1.0);
    wg_cam_right = vec3<f32>(1.0, 0.0, 0.0);
    wg_cam_up = vec3<f32>(0.0, 1.0, 0.0);
  } else {
    wg_cam_fwd = fwd;
    wg_cam_right = right;
    wg_cam_up = up;
  }
  wg_ro4 = wg_so4_inv * vec4<f32>(ro, wg_w_slice);
}

// 5-comparator descending sort network for exact B4/F4 24-cell symmetry folding.
fn sort_desc4(v_in: vec4<f32>) -> vec4<f32> {
  let a = max(v_in.x, v_in.y);
  let b = min(v_in.x, v_in.y);
  let c = max(v_in.z, v_in.w);
  let d = min(v_in.z, v_in.w);
  let a2 = max(a, c);
  let c2 = min(a, c);
  let b2 = max(b, d);
  let d2 = min(b, d);
  return vec4<f32>(a2, max(b2, c2), min(b2, c2), d2);
}

// 1) 4D Tesseract (8-cell, 16V / 32E) exact 1-skeleton SDF (supports S^3 stereographic geodesic edges).
fn sdf_tesseract_4d(p: vec4<f32>, radius: f32, tube_r: f32, stereo_blend: f32) -> f32 {
  let half_extent = radius * 0.5;
  let ap = abs(p);
  let q = ap - vec4<f32>(half_extent);
  let m = min(q, vec4<f32>(0.0));
  let m2 = m * m;
  let max_m2 = max(max(m2.x, m2.y), max(m2.z, m2.w));
  let d_euclid = sqrt(max(0.0, dot(q, q) - max_m2)) - tube_r;
  if (stereo_blend < 0.001) {
    return d_euclid;
  }
  // Exact geodesic edge projection onto S^3(radius) for stereographic mode.
  let a = sort_desc4(ap);
  let nearest = vec4<f32>(half_extent, half_extent, half_extent, min(a.w, half_extent));
  let nearest_s3 = normalize(nearest) * radius;
  let d_s3 = length(a - nearest_s3) - tube_r;
  return mix(d_euclid, d_s3, stereo_blend);
}

// 2) 4D 24-Cell (Icositetrachoron, self-dual, 24V / 96E) exact B4/F4 symmetry-folded SDF.
fn sdf_24cell_4d(p: vec4<f32>, radius: f32, tube_r: f32, stereo_blend: f32) -> f32 {
  let a = sort_desc4(abs(p));
  let k = radius * 0.70710678;
  let t = clamp((k - a.y + a.z) / (2.0 * k), 0.0, 0.5);
  let nearest_flat = vec4<f32>(k, k * (1.0 - t), k * t, 0.0);
  var nearest = nearest_flat;
  if (stereo_blend > 0.001) {
    let inv_len = inverseSqrt(max(1e-8, dot(nearest_flat, nearest_flat)));
    let nearest_s3 = nearest_flat * (radius * inv_len);
    nearest = mix(nearest_flat, nearest_s3, stereo_blend);
  }
  return length(a - nearest) - tube_r;
}

// 3) 4D Clifford Torus exact SDF: (sqrt(x^2+y^2) - R)^2 + (sqrt(z^2+w^2) - R)^2 = r^2.
fn sdf_clifford_torus_4d(p: vec4<f32>, major_r: f32, minor_r: f32) -> f32 {
  let d1 = length(p.xy) - major_r;
  let d2 = length(p.zw) - major_r;
  return sqrt(d1 * d1 + d2 * d2) - minor_r;
}

fn eval_shape_4d(p4: vec4<f32>, stereo_blend: f32) -> vec2<f32> {
  let radius = uniforms.geom_params.x;
  let tube_r = uniforms.geom_params.y;
  switch (uniforms.shape_id) {
    case 0u: {
      return vec2<f32>(sdf_tesseract_4d(p4, radius, tube_r, stereo_blend), 0.0);
    }
    case 1u: {
      return vec2<f32>(sdf_24cell_4d(p4, radius, tube_r, stereo_blend), 1.0);
    }
    case 2u: {
      // Major radius = radius / sqrt(2) places the Clifford Torus centerline exactly on S^3(radius).
      return vec2<f32>(sdf_clifford_torus_4d(p4, radius * 0.70710678, max(tube_r * 2.2, 0.12)), 2.0);
    }
    default: {
      let d_cell = sdf_24cell_4d(p4, radius, tube_r, stereo_blend);
      let d_torus = sdf_clifford_torus_4d(p4, radius * 0.70710678, max(tube_r * 1.35, 0.085));
      return select(vec2<f32>(d_torus, 2.0), vec2<f32>(d_cell, 1.0), d_cell <= d_torus);
    }
  }
}

struct SdfSample {
  dist: f32,
  w_coord: f32,
  part_id: f32,
};

// Map 3D point q -> 4D rotated space via hyperplane slice (blend=0) or S^3(radius) stereographic lift (blend=1).
fn eval_polychoron_3d(q: vec3<f32>, rot_inv: mat4x4<f32>, w_slice: f32) -> SdfSample {
  let radius = uniforms.geom_params.x;
  let stereo_s = max(0.45, uniforms.geom_params.z);
  let stereo_blend = clamp(uniforms.geom_params.w, 0.0, 1.0);

  var p4: vec4<f32>;
  var step_scale = 1.0;
  if (stereo_blend < 0.001) {
    p4 = rot_inv * vec4<f32>(q, w_slice);
  } else {
    let q2 = dot(q, q);
    let s2 = stereo_s * stereo_s;
    let inv_denom = 1.0 / (q2 + s2);
    // Unit S^3 inverse stereographic lift scaled directly to circumsphere radius S^3(radius).
    let u4 = vec4<f32>(q * (2.0 * stereo_s * inv_denom), (q2 - s2) * inv_denom);
    let p_stereo = u4 * radius + vec4<f32>(0.0, 0.0, 0.0, w_slice * 0.12);
    let p4_world = select(mix(vec4<f32>(q, w_slice), p_stereo, stereo_blend), p_stereo, stereo_blend > 0.999);
    p4 = rot_inv * p4_world;
    // Exact inverse conformal Jacobian: (q^2 + s^2) / (2 * s * radius)
    let jac_inv = (q2 + s2) / (2.0 * stereo_s * radius);
    step_scale = mix(1.0, clamp(jac_inv * 0.78, 0.35, 1.35), stereo_blend);
  }

  let ev = eval_shape_4d(p4, stereo_blend);
  var out_s: SdfSample;
  out_s.dist = ev.x * step_scale;
  out_s.w_coord = p4.w;
  out_s.part_id = ev.y;
  return out_s;
}

fn calc_normal_3d(q: vec3<f32>, rot_inv: mat4x4<f32>, w_slice: f32) -> vec3<f32> {
  let e = 0.003;
  let k0 = vec3<f32>(1.0, -1.0, -1.0);
  let k1 = vec3<f32>(-1.0, -1.0, 1.0);
  let k2 = vec3<f32>(-1.0, 1.0, -1.0);
  let k3 = vec3<f32>(1.0, 1.0, 1.0);
  let n =
    k0 * eval_polychoron_3d(q + k0 * e, rot_inv, w_slice).dist +
    k1 * eval_polychoron_3d(q + k1 * e, rot_inv, w_slice).dist +
    k2 * eval_polychoron_3d(q + k2 * e, rot_inv, w_slice).dist +
    k3 * eval_polychoron_3d(q + k3 * e, rot_inv, w_slice).dist;
  return normalize(n + vec3<f32>(1e-6));
}

fn intersect_bounding_sphere(ro: vec3<f32>, rd: vec3<f32>, bound_r: f32) -> vec2<f32> {
  let b = dot(ro, rd);
  let c = dot(ro, ro) - bound_r * bound_r;
  let disc = b * b - c;
  if (disc < 0.0) {
    return vec2<f32>(1.0, -1.0);
  }
  let sq = sqrt(disc);
  return vec2<f32>(max(0.05, -b - sq), -b + sq);
}

fn encode_log_depth(z: f32) -> f32 {
  let log_c = uniforms.log_depth_params.x;
  let inv_denom = uniforms.log_depth_params.z;
  return clamp(log2(max(1.0, log_c * max(0.0, z) + 1.0)) * inv_denom, 0.0, 1.0);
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

fn mineral_reflectance_lo(mat_id: u32) -> vec4<f32> {
  switch (mat_id) {
    case 1u: { return PAPER_0; }
    case 2u: { return CINNABAR_0; }
    case 3u: { return AZURITE_0; }
    case 4u: { return GOLD_0; }
    default: { return INK_0; }
  }
}

fn mineral_reflectance_hi(mat_id: u32) -> vec4<f32> {
  switch (mat_id) {
    case 1u: { return PAPER_1; }
    case 2u: { return CINNABAR_1; }
    case 3u: { return AZURITE_1; }
    case 4u: { return GOLD_1; }
    default: { return INK_1; }
  }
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

fn agx_contrast(x: f32) -> f32 {
  let v = clamp(x, 0.0, 1.0);
  let v2 = v * v;
  let v4 = v2 * v2;
  return 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
}

fn agx_filmic(rec709: vec3<f32>) -> vec3<f32> {
  let inset = mat3x3<f32>(
    vec3<f32>(0.842479062253094, 0.0784335999999992, 0.0792237451477643),
    vec3<f32>(0.0423282422610123, 0.878468636469772, 0.0791661274605434),
    vec3<f32>(0.0423756549057051, 0.0784336, 0.879142973793104),
  ) * max(rec709, vec3<f32>(0.0));
  let logv = log2(max(inset, vec3<f32>(1e-10)));
  let norm = (logv - vec3<f32>(-12.47393)) / (4.026069 - (-12.47393));
  let mapped = vec3<f32>(agx_contrast(norm.r), agx_contrast(norm.g), agx_contrast(norm.b));
  let outset = mat3x3<f32>(
    vec3<f32>(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
    vec3<f32>(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
    vec3<f32>(-0.0990297440797205, -0.0980377206830521, 1.19758576511639),
  ) * mapped;
  let lifted = clamp((outset - vec3<f32>(0.1)) / (1.0 - 0.1), vec3<f32>(0.0), vec3<f32>(1.0));
  return clamp(pow(lifted, vec3<f32>(1.5)), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linear_to_srgb3(v: vec3<f32>) -> vec3<f32> {
  let c = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
  // Exact piecewise sRGB transfer via fast sqrt chain (error < 0.002 vs pow(x, 1/2.4))
  let s1 = sqrt(c);
  let s2 = sqrt(s1);
  let s3 = sqrt(s2);
  let curve = clamp(0.662002687 * s1 + 0.684122060 * s2 - 0.323583601 * s3 - 0.022541147 * c, vec3<f32>(0.0), vec3<f32>(1.0));
  return select(curve, c * 12.92, c <= vec3<f32>(0.0031308));
}

fn spectral_to_srgb(lo: vec4<f32>, hi: vec4<f32>, exposure: f32) -> vec3<f32> {
  let xyz = vec3<f32>(
    dot(lo, CIE_X_LO) + dot(hi, CIE_X_HI),
    dot(lo, CIE_Y_LO) + dot(hi, CIE_Y_HI),
    dot(lo, CIE_Z_LO) + dot(hi, CIE_Z_HI),
  ) * D65_WB;
  let rec2020 = mat3x3<f32>(
      vec3<f32>(1.71665119, -0.66668435, 0.01763986),
      vec3<f32>(-0.35567078, 1.61648124, -0.04277061),
      vec3<f32>(-0.25336628, 0.01576855, 0.94210312),
    ) * xyz * exposure;
  let compressed = gamut_compress(rec2020);
  let rec709 = mat3x3<f32>(
    vec3<f32>(1.6604910, -0.1245505, -0.0181508),
    vec3<f32>(-0.5876411, 1.1328999, -0.1005789),
    vec3<f32>(-0.0728499, -0.0083494, 1.1187297),
  ) * compressed;
  return linear_to_srgb3(agx_filmic(rec709));
}

struct TraceHit {
  hit: bool,
  has_glow: bool,
  t: f32,
  normal: vec3<f32>,
  spec_lo: vec4<f32>,
  spec_hi: vec4<f32>,
};

fn trace_so4_ray(pixel: vec2<u32>, max_steps: u32) -> TraceHit {
  let dims = vec2<f32>(f32(uniforms.viewport.x), f32(uniforms.viewport.y));
  let uv = (vec2<f32>(f32(pixel.x) + 0.5, f32(pixel.y) + 0.5) / dims) * 2.0 - vec2<f32>(1.0);
  let aspect = dims.x / max(1.0, dims.y);
  let tan_half_fov = tan(uniforms.camera_pos.w * 0.5);

  let ro = uniforms.camera_pos.xyz;
  var rd: vec3<f32>;
  if ((uniforms.flags & 1u) != 0u) {
    // Robert Kooima off-axis virtual screen plane anchored at camera_target.xyz
    let screen_half_h = max(0.25, abs(ro.z - uniforms.camera_target.z) * tan_half_fov);
    let screen_pt = uniforms.camera_target.xyz + vec3<f32>(
      uv.x * aspect * screen_half_h,
      -uv.y * screen_half_h,
      0.0,
    );
    rd = normalize(screen_pt - ro);
  } else {
    rd = normalize(
      wg_cam_fwd + wg_cam_right * (uv.x * aspect * tan_half_fov) - wg_cam_up * (uv.y * tan_half_fov),
    );
  }

  var result: TraceHit;
  result.hit = false;
  result.has_glow = false;
  result.t = uniforms.log_depth_params.y;
  result.normal = vec3<f32>(0.0, 0.0, 1.0);
  result.spec_lo = vec4<f32>(0.0);
  result.spec_hi = vec4<f32>(0.0);

  let radius = uniforms.geom_params.x;
  let tube_r = uniforms.geom_params.y;
  let stereo_blend = clamp(uniforms.geom_params.w, 0.0, 1.0);
  // Tight analytic bounding sphere around the 4D polytope / stereographic S^3 hull.
  let bound_r = mix(radius, max(radius, uniforms.geom_params.z * 0.92), stereo_blend) + tube_r * 2.5;
  let span = intersect_bounding_sphere(ro, rd, bound_r);
  if (span.y <= span.x) {
    return result;
  }

  var t = span.x;
  let t_max = span.y;
  var hit_w = 0.0;
  var hit_part = 0.0;
  var min_dist = 1e6;

  if (stereo_blend < 0.001) {
    // Fast exact linear-ray hyperplane-slice march: 0 matrix multiplies inside the loop!
    let rd4 = wg_so4_inv * vec4<f32>(rd, 0.0);
    for (var step = 0u; step < max_steps; step++) {
      let p4 = wg_ro4 + rd4 * t;
      let ev = eval_shape_4d(p4, 0.0);
      min_dist = min(min_dist, ev.x);
      if (ev.x < 0.0035) {
        result.hit = true;
        result.t = t;
        hit_w = p4.w;
        hit_part = ev.y;
        break;
      }
      t += max(0.0035, ev.x);
      if (t > t_max) {
        break;
      }
    }
  } else {
    // Stereographic S^3(radius) conformal sphere-tracing
    for (var step = 0u; step < max_steps; step++) {
      let q = ro + rd * t;
      let s = eval_polychoron_3d(q, wg_so4_inv, wg_w_slice);
      min_dist = min(min_dist, s.dist);
      if (s.dist < 0.004) {
        result.hit = true;
        result.t = t;
        hit_w = s.w_coord;
        hit_part = s.part_id;
        break;
      }
      t += max(0.004, s.dist);
      if (t > t_max) {
        break;
      }
    }
  }

  let scale_weight = clamp(uniforms.camera_target.w, 0.0, 1.0);
  let polarity = clamp(uniforms.log_depth_params.w, 0.0, 1.0);
  let emit_gain = uniforms.material_params.z * scale_weight;

  if (result.hit) {
    let hit_pos = ro + rd * result.t;
    let n = calc_normal_3d(hit_pos, wg_so4_inv, wg_w_slice);
    result.normal = n;

    let light_dir = normalize(vec3<f32>(0.55, 0.72, 0.42));
    let fresnel = clamp(1.0 - max(0.0, dot(n, -rd)), 0.0, 1.0);
    let rim = fresnel * fresnel;
    let ndotl = max(0.0, dot(n, light_dir));
    let w_phase = clamp(0.5 + 0.5 * (hit_w / (1.0 + abs(hit_w))), 0.0, 1.0);

    let mat_primary = u32(uniforms.material_params.x);
    let mat_accent = u32(uniforms.material_params.y);
    let p_lo = mineral_reflectance_lo(mat_primary);
    let p_hi = mineral_reflectance_hi(mat_primary);
    let a_lo = mineral_reflectance_lo(mat_accent);
    let a_hi = mineral_reflectance_hi(mat_accent);

    let blend = clamp(w_phase * 0.65 + select(0.0, 0.35, hit_part > 1.5), 0.0, 1.0);
    let refl_lo = mix(p_lo, a_lo, blend);
    let refl_hi = mix(p_hi, a_hi, blend);

    let shade = (0.30 + 1.15 * ndotl + 0.85 * rim) * emit_gain;
    let pol_scale = mix(1.0, 0.78, polarity);
    result.spec_lo = refl_lo * D65_0 * (shade * pol_scale);
    result.spec_hi = refl_hi * D65_1 * (shade * pol_scale);
  } else if (min_dist < 0.045) {
    let g = 1.0 - min_dist * (1.0 / 0.045);
    let halo = g * g * g * 0.24 * emit_gain;
    result.has_glow = true;
    result.spec_lo = AZURITE_0 * D65_0 * halo;
    result.spec_hi = AZURITE_1 * D65_1 * halo;
  }

  return result;
}

// Pass A: Render 4D SO(4) polychoron into 8-band spectral buffer + (normal.xyz, log_depth) G-buffer.
@compute @workgroup_size(16, 8)
fn render_so4_field(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32,
) {
  if (lidx == 0u) {
    init_workgroup_so4();
  }
  workgroupBarrier();

  if (id.x >= uniforms.viewport.x || id.y >= uniforms.viewport.y) {
    return;
  }

  let hit = trace_so4_ray(id.xy, 30u);
  let idx = id.y * uniforms.viewport.x + id.x;
  let log_z = select(1.0, encode_log_depth(hit.t), hit.hit);

  field_spectral[idx] = pack_spectrum(hit.spec_lo, hit.spec_hi);
  textureStore(gbuffer_out, vec2<i32>(id.xy), vec4<f32>(hit.normal, log_z));
}

// Pass B: Inject 4D polychoron surface normals, log-depth, and 8-band mineral spectra directly
// into Round 02-03 `SceneCellOptics` (256x128) for Radiance Cascades & RD-ASCII quantization.
// Supports both 512x256 (OPTICS_FIELD) and 1024x512 (4K 4x4 sub-cell supersampled) optical fields.
@compute @workgroup_size(8, 8)
fn inject_so4_into_optics(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 256u || id.y >= 128u) {
    return;
  }
  let cell_idx = id.y * 256u + id.x;
  let fw = uniforms.viewport.x;
  let fh = uniforms.viewport.y;
  let sx = max(1u, fw / 256u);
  let sy = max(1u, fh / 128u);
  let fx0 = id.x * sx;
  let fy0 = id.y * sy;
  let fx1 = min(fw - 1u, fx0 + sx - 1u);
  let fy1 = min(fh - 1u, fy0 + sy - 1u);

  let g00 = textureLoad(gbuffer_in, vec2<i32>(i32(fx0), i32(fy0)), 0);
  let g10 = textureLoad(gbuffer_in, vec2<i32>(i32(fx1), i32(fy0)), 0);
  let g01 = textureLoad(gbuffer_in, vec2<i32>(i32(fx0), i32(fy1)), 0);
  let g11 = textureLoad(gbuffer_in, vec2<i32>(i32(fx1), i32(fy1)), 0);

  let min_depth = min(min(g00.w, g10.w), min(g01.w, g11.w));
  if (min_depth >= 0.999) {
    return;
  }

  let s00 = field_spectral[fy0 * fw + fx0];
  let s10 = field_spectral[fy0 * fw + fx1];
  let s01 = field_spectral[fy1 * fw + fx0];
  let s11 = field_spectral[fy1 * fw + fx1];

  let avg_lo = (unpack_spectrum_lo(s00) + unpack_spectrum_lo(s10) + unpack_spectrum_lo(s01) + unpack_spectrum_lo(s11)) * 0.25;
  let avg_hi = (unpack_spectrum_hi(s00) + unpack_spectrum_hi(s10) + unpack_spectrum_hi(s01) + unpack_spectrum_hi(s11)) * 0.25;

  var existing = scene_optics[cell_idx];
  let prev_emit_lo = unpack_spectrum_lo(existing.emit_packed);
  let prev_emit_hi = unpack_spectrum_hi(existing.emit_packed);
  let prev_alb_lo = unpack_spectrum_lo(existing.albedo_packed);
  let prev_alb_hi = unpack_spectrum_hi(existing.albedo_packed);

  let mat_id = u32(uniforms.material_params.x);
  let poly_alb_lo = mineral_reflectance_lo(mat_id) * 0.70;
  let poly_alb_hi = mineral_reflectance_hi(mat_id) * 0.70;
  let weight = clamp(uniforms.camera_target.w, 0.0, 1.0);

  existing.emit_packed = pack_spectrum(prev_emit_lo + avg_lo * 1.4, prev_emit_hi + avg_hi * 1.4);
  existing.albedo_packed = pack_spectrum(
    clamp(mix(prev_alb_lo, poly_alb_lo, weight), vec4<f32>(0.0), vec4<f32>(0.75)),
    clamp(mix(prev_alb_hi, poly_alb_hi, weight), vec4<f32>(0.0), vec4<f32>(0.75)),
  );
  existing.flags |= 3u;
  scene_optics[cell_idx] = existing;
}

// Pass C: Native 4K (3840x2160) direct spectral-tonemapped render pass (< 2.0 ms budget).
@compute @workgroup_size(16, 8)
fn render_so4_4k(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32,
) {
  if (lidx == 0u) {
    init_workgroup_so4();
  }
  workgroupBarrier();

  if (id.x >= uniforms.viewport.x || id.y >= uniforms.viewport.y) {
    return;
  }

  let hit = trace_so4_ray(id.xy, 16u);
  let polarity = clamp(uniforms.log_depth_params.w, 0.0, 1.0);

  var rgb = mix(vec3<f32>(0.04, 0.038, 0.035), vec3<f32>(0.86, 0.82, 0.72), 1.0 - polarity);
  if (hit.hit || hit.has_glow) {
    rgb = spectral_to_srgb(hit.spec_lo, hit.spec_hi, 0.95);
  }
  let log_z = select(1.0, encode_log_depth(hit.t), hit.hit);
  textureStore(color_out, vec2<i32>(id.xy), vec4<f32>(rgb, log_z));
}
