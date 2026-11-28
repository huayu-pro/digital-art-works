// WebGPU MLS-MPM Continuum Mechanics Engine (Hu et al., SIGGRAPH 2018)
// 131,072 particles | 128x128 Eulerian grid | Fixed-point atomic<i32> P2G (FIXED_SCALE = 65536.0)
// Exact analytical 2x2 SVD | Dual coexisting materials:
//   Material 0: Viscoelastic non-Newtonian pine-soot ink (Weakly Compressible Tait EOS + Cross shear-thinning)
//   Material 1: Brittle stone / Ge-ware porcelain (Fixed Corotated Neo-Hookean + Von Mises / tensile fracture softening)
// High-throughput GPU architecture: 8x8 grid of 16x16 tiles (64 tiles) with 18x18 on-chip SLM halos
// for both P2G (20x reduction in global L3 atomics) and G2P (1-cycle SLM velocity gathers).

struct MpmParticle {
  pos_vel: vec4<f32>, // (x, y, vx, vy) in grid coordinates [0, 128)
  c_mat: vec4<f32>,   // column-major 2x2 APIC affine velocity matrix (C00, C10, C01, C11)
  f_mat: vec4<f32>,   // column-major 2x2 deformation gradient (F00, F10, F01, F11)
  mass: f32,
  vol0: f32,
  damage: f32,        // Mat 1 irreversible brittle fracture D in [0, 1]; Mat 0 shear-thinning intensity
  mat_id: u32,        // 0 = pine-soot ink, 1 = brittle stone/porcelain
};

struct MpmGridAuxAtomic {
  stress_dx_fp: atomic<i32>,
  stress_dy_fp: atomic<i32>,
  mat1_mass_fp: atomic<i32>,
  damage_mass_fp: atomic<i32>,
  ink_shear_fp: atomic<i32>,
  _pad0: atomic<i32>,
  _pad1: atomic<i32>,
  _pad2: atomic<i32>,
};

struct MpmGridCell {
  vel_mass: vec4<f32>,   // (vx, vy, mass, vorticity)
  stress_mat: vec4<f32>, // (stress_dx, stress_dy, stone_frac, damage_frac)
};

struct MpmUniform {
  grid_particle: vec4<u32>,   // (grid_size=128, particle_count=131072, step_index, flags)
  time_gravity: vec4<f32>,    // (dt, inv_dx, gravity_x, gravity_y)
  ink_params: vec4<f32>,      // (tait_bulk_B, tait_gamma=7.0, rest_density, cross_eta0)
  ink_cross: vec4<f32>,       // (cross_eta_inf, cross_lambda, cross_m, ink_elastic_mu)
  stone_params: vec4<f32>,    // (youngs_E, poisson_nu, mu_lame, lambda_lame)
  fracture_params: vec4<f32>, // (von_mises_yield, tensile_fracture, softening_rate, residual_stiffness)
  impulse_params: vec4<f32>,  // (impulse_x, impulse_y, impulse_vx, impulse_vy)
  bounds_scale: vec4<f32>,    // (impulse_radius, boundary_margin, scale_weight, polarity)
};

struct MpmStats {
  nan_count: atomic<u32>,
  oob_count: atomic<u32>,
  max_speed_fp: atomic<u32>,
  active_count: atomic<u32>,
  fractured_count: atomic<u32>,
  particle_mass_fp: atomic<u32>,
  grid_mass_fp: atomic<u32>,
  ink_shear_max_fp: atomic<u32>,
};

// 64-tile (8x8 grid of 16x16 cell tiles) counting-bin metadata (768 bytes)
struct MpmTileMeta {
  counts: array<atomic<u32>, 64>,
  offsets: array<u32, 64>,
  cursors: array<atomic<u32>, 64>,
};

struct SceneCellOptics {
  emit_packed: vec4<u32>,
  albedo_packed: vec4<u32>,
  flags: u32,
  glyph_id: u32,
  wear: f32,
  fracture_seed: u32,
};

struct QuantizedCell {
  glyph_id: u32,
  angle_confidence: u32,
  fracture_seed: u32,
  cost: f32,
};

@group(0) @binding(0) var<uniform> uniforms: MpmUniform;
@group(0) @binding(1) var<storage, read_write> particles: array<MpmParticle>;
@group(0) @binding(2) var<storage, read_write> grid_hot: array<atomic<i32>>;
@group(0) @binding(3) var<storage, read_write> grid_resolved: array<MpmGridCell>;
@group(0) @binding(4) var<storage, read_write> stats: MpmStats;
@group(0) @binding(5) var<storage, read> vm_ram: array<u32>;
@group(0) @binding(6) var mpm_field_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var mpm_material_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var mpm_field_in: texture_2d<f32>;
@group(0) @binding(9) var mpm_material_in: texture_2d<f32>;
@group(0) @binding(10) var<storage, read_write> radiance_spectral: array<vec4<u32>>;
@group(0) @binding(11) var<storage, read_write> scene_optics: array<SceneCellOptics>;
@group(0) @binding(12) var<storage, read_write> quantized: array<QuantizedCell>;
@group(0) @binding(13) var<storage, read> glyph_buckets: array<u32>;
@group(0) @binding(14) var<storage, read> glyph_fast: array<vec4<f32>>;
@group(0) @binding(15) var<storage, read_write> grid_aux: array<MpmGridAuxAtomic>;
@group(0) @binding(16) var<storage, read> particles_ro: array<MpmParticle>;
@group(0) @binding(17) var<storage, read> grid_resolved_ro: array<MpmGridCell>;
@group(0) @binding(18) var<storage, read_write> tile_meta: MpmTileMeta;
@group(0) @binding(19) var<storage, read_write> sorted_pid: array<u32>;
@group(0) @binding(20) var<storage, read> sorted_pid_ro: array<u32>;

const FIXED_SCALE: f32 = 65536.0;
const INV_FIXED_SCALE: f32 = 1.0 / 65536.0;
const MASS_STATS_SCALE: f32 = 4096.0;
const GRID_N: u32 = 128u;
const TILE_HALO_W: u32 = 18u;
const TILE_HALO_CELLS: u32 = 324u; // 18 x 18
const TILE_CHUNKS: u32 = 8u;       // 8 workgroups of 64 threads per tile
const PI: f32 = 3.14159265359;
const SHELL_POOL_OFFSET: u32 = 8320u;
const SHELL_POOL_STRIDE: u32 = 128u;

// Canonical 8-band mineral reflectance & D65 illuminant (AGENT.md §4)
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

fn is_bad_f32(v: f32) -> bool {
  return (bitcast<u32>(v) & 0x7f800000u) == 0x7f800000u;
}

fn is_bad_vec4(v: vec4<f32>) -> bool {
  return is_bad_f32(v.x) || is_bad_f32(v.y) || is_bad_f32(v.z) || is_bad_f32(v.w);
}

fn unpack_mat2(v: vec4<f32>) -> mat2x2<f32> {
  return mat2x2<f32>(vec2<f32>(v.x, v.y), vec2<f32>(v.z, v.w));
}

fn pack_mat2(m: mat2x2<f32>) -> vec4<f32> {
  return vec4<f32>(m[0].x, m[0].y, m[1].x, m[1].y);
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

fn read_ram_u16(addr: u32) -> u32 {
  let word = vm_ram[addr >> 1u];
  return (word >> ((addr & 1u) * 16u)) & 0xffffu;
}

fn particle_tile_id(pos_raw: vec2<f32>) -> u32 {
  if (is_bad_f32(pos_raw.x) || is_bad_f32(pos_raw.y)) {
    return 0u;
  }
  let pos = clamp(pos_raw, vec2<f32>(1.5), vec2<f32>(f32(GRID_N) - 2.5));
  let base_i = vec2<i32>(floor(pos - vec2<f32>(0.5)));
  let c = clamp(base_i + vec2<i32>(1), vec2<i32>(0), vec2<i32>(i32(GRID_N) - 1));
  return (u32(c.y >> 4) << 3u) | u32(c.x >> 4);
}

// Analytical 2x2 Singular Value Decomposition: F = U * diag(sigma) * V^T
// Polar decomposition F = R * S (R in SO(2), S symmetric), followed by exact eigendecomposition of S.
// Guarantees det(U) = det(V) = +1, sigma.x >= sigma.y, and sigma.x * sigma.y = det(F).
struct Svd2x2 {
  u: mat2x2<f32>,
  sigma: vec2<f32>,
  v: mat2x2<f32>,
  r: mat2x2<f32>,
};

fn svd2x2(F: mat2x2<f32>) -> Svd2x2 {
  let f00 = F[0].x;
  let f10 = F[0].y;
  let f01 = F[1].x;
  let f11 = F[1].y;

  let rx = f00 + f11;
  let ry = f10 - f01;
  let r2 = rx * rx + ry * ry;
  let has_r = r2 > 1e-24;
  let inv_r = select(0.0, inverseSqrt(r2), has_r);
  let cr = select(1.0, rx * inv_r, has_r);
  let sr = select(0.0, ry * inv_r, has_r);
  let R = mat2x2<f32>(vec2<f32>(cr, sr), vec2<f32>(-sr, cr));

  let s00 = cr * f00 + sr * f10;
  let s01 = cr * f01 + sr * f11;
  let s11 = -sr * f01 + cr * f11;

  let diff = s00 - s11;
  let two_s01 = 2.0 * s01;
  var theta = 0.0;
  if (abs(diff) + abs(two_s01) > 1e-12) {
    theta = 0.5 * atan2(two_s01, diff);
  }
  let cv = cos(theta);
  let sv = sin(theta);
  var V = mat2x2<f32>(vec2<f32>(cv, sv), vec2<f32>(-sv, cv));

  let cv2 = cv * cv;
  let sv2 = sv * sv;
  let two_cs = 2.0 * cv * sv;
  var sig1 = cv2 * s00 + two_cs * s01 + sv2 * s11;
  var sig2 = sv2 * s00 - two_cs * s01 + cv2 * s11;
  var U = R * V;

  if (sig1 < sig2) {
    let q = mat2x2<f32>(vec2<f32>(0.0, 1.0), vec2<f32>(-1.0, 0.0));
    U = U * q;
    V = V * q;
    let tmp = sig1;
    sig1 = sig2;
    sig2 = tmp;
  }

  var res: Svd2x2;
  res.u = U;
  res.sigma = vec2<f32>(sig1, sig2);
  res.v = V;
  res.r = R;
  return res;
}

fn polar_rot2x2(F: mat2x2<f32>) -> mat2x2<f32> {
  let rx = F[0].x + F[1].y;
  let ry = F[0].y - F[1].x;
  let r2 = rx * rx + ry * ry;
  let has_r = r2 > 1e-24;
  let inv_r = select(0.0, inverseSqrt(r2), has_r);
  let cr = select(1.0, rx * inv_r, has_r);
  let sr = select(0.0, ry * inv_r, has_r);
  return mat2x2<f32>(vec2<f32>(cr, sr), vec2<f32>(-sr, cr));
}

fn clamp_fp(val: f32, limit: f32) -> i32 {
  return i32(round(clamp(val, -limit, limit)));
}

// ============================================================================
// Pass 1a: Clear 128x128 fixed-point grid atomics, tile histograms, and stats
// ============================================================================
@compute @workgroup_size(8, 8)
fn mpm_clear_grid(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= GRID_N || id.y >= GRID_N) {
    return;
  }
  let idx = id.y * GRID_N + id.x;
  let hbase = idx * 3u;
  atomicStore(&grid_hot[hbase + 0u], 0);
  atomicStore(&grid_hot[hbase + 1u], 0);
  atomicStore(&grid_hot[hbase + 2u], 0);

  atomicStore(&grid_aux[idx].stress_dx_fp, 0);
  atomicStore(&grid_aux[idx].stress_dy_fp, 0);
  atomicStore(&grid_aux[idx].mat1_mass_fp, 0);
  atomicStore(&grid_aux[idx].damage_mass_fp, 0);
  atomicStore(&grid_aux[idx].ink_shear_fp, 0);

  if (idx < 64u) {
    atomicStore(&tile_meta.counts[idx], 0u);
    atomicStore(&tile_meta.cursors[idx], 0u);
  }
  if (idx == 0u) {
    atomicStore(&stats.nan_count, 0u);
    atomicStore(&stats.oob_count, 0u);
    atomicStore(&stats.max_speed_fp, 0u);
    atomicStore(&stats.active_count, 0u);
    atomicStore(&stats.fractured_count, 0u);
    atomicStore(&stats.particle_mass_fp, 0u);
    atomicStore(&stats.grid_mass_fp, 0u);
    atomicStore(&stats.ink_shear_max_fp, 0u);
  }
}

// ============================================================================
// Pass 1b: 64-Tile Counting Sort (Count -> Prefix Sum -> Scatter)
// ============================================================================
var<workgroup> wg_tile_hist: array<atomic<u32>, 64>;
var<workgroup> wg_tile_base: array<u32, 64>;

@compute @workgroup_size(128, 1)
fn mpm_bin_count(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let lane = lid.x;
  if (lane < 64u) {
    atomicStore(&wg_tile_hist[lane], 0u);
  }
  workgroupBarrier();

  let pid = gid.x;
  if (pid < uniforms.grid_particle.y) {
    let tid = particle_tile_id(particles_ro[pid].pos_vel.xy);
    atomicAdd(&wg_tile_hist[tid], 1u);
  }
  workgroupBarrier();

  if (lane < 64u) {
    let c = atomicLoad(&wg_tile_hist[lane]);
    if (c > 0u) {
      atomicAdd(&tile_meta.counts[lane], c);
    }
  }
}

var<workgroup> wg_prefix_a: array<u32, 64>;
var<workgroup> wg_prefix_b: array<u32, 64>;

@compute @workgroup_size(64, 1)
fn mpm_bin_prefix(@builtin(local_invocation_id) lid: vec3<u32>) {
  let lane = lid.x;
  wg_prefix_a[lane] = atomicLoad(&tile_meta.counts[lane]);
  workgroupBarrier();

  for (var s = 0u; s < 6u; s++) {
    let off = 1u << s;
    if ((s & 1u) == 0u) {
      wg_prefix_b[lane] = wg_prefix_a[lane] + select(0u, wg_prefix_a[lane - off], lane >= off);
    } else {
      wg_prefix_a[lane] = wg_prefix_b[lane] + select(0u, wg_prefix_b[lane - off], lane >= off);
    }
    workgroupBarrier();
  }

  let excl = select(0u, wg_prefix_a[lane - 1u], lane > 0u);
  tile_meta.offsets[lane] = excl;
  atomicStore(&tile_meta.cursors[lane], excl);
}

@compute @workgroup_size(128, 1)
fn mpm_bin_scatter(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let lane = lid.x;
  if (lane < 64u) {
    atomicStore(&wg_tile_hist[lane], 0u);
  }
  workgroupBarrier();

  let pid = gid.x;
  let valid = pid < uniforms.grid_particle.y;
  var tid = 0u;
  var local_off = 0u;
  if (valid) {
    tid = particle_tile_id(particles_ro[pid].pos_vel.xy);
    local_off = atomicAdd(&wg_tile_hist[tid], 1u);
  }
  workgroupBarrier();

  if (lane < 64u) {
    let c = atomicLoad(&wg_tile_hist[lane]);
    wg_tile_base[lane] = select(0u, atomicAdd(&tile_meta.cursors[lane], c), c > 0u);
  }
  workgroupBarrier();

  if (valid) {
    sorted_pid[wg_tile_base[tid] + local_off] = pid;
  }
}

// ============================================================================
// Pass 2: Tile-Coalesced On-Chip SLM Fixed-Point P2G (FIXED_SCALE = 65536.0)
// Dispatched as (TILE_CHUNKS=8, 64 tiles): each workgroup scatters into a 3.8 KB
// 18x18 SLM halo and flushes once to global L3 (~20x fewer global atomics).
// ============================================================================
var<workgroup> sm_hot: array<atomic<i32>, 972>; // 324 cells * 3 (mass, px, py)

@compute @workgroup_size(64, 1)
fn mpm_p2g(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let tile_id = wg_id.y;
  let chunk = wg_id.x;
  let lane = lid.x;
  let count = atomicLoad(&tile_meta.counts[tile_id]);
  let start = tile_meta.offsets[tile_id];
  let end = start + count;
  let chunk_start = start + chunk * 64u;
  let active_chunk = (count > 0u) && (chunk_start < end);

  // Zero 18x18x3 SLM tile halo unconditionally (uniform control flow for workgroupBarrier)
  for (var k = lane; k < 972u; k += 64u) {
    atomicStore(&sm_hot[k], 0);
  }
  workgroupBarrier();

  let tx = i32(tile_id & 7u);
  let ty = i32(tile_id >> 3u);
  let origin_x = tx * 16 - 1;
  let origin_y = ty * 16 - 1;

  let dt = uniforms.time_gravity.x;
  let stride = TILE_CHUNKS * 64u;

  if (active_chunk) {
    for (var idx = chunk_start + lane; idx < end; idx += stride) {
    let pid = sorted_pid_ro[idx];
    let p = particles_ro[pid];
    if (
      is_bad_vec4(p.pos_vel) ||
      is_bad_vec4(p.c_mat) ||
      is_bad_vec4(p.f_mat) ||
      is_bad_f32(p.mass) ||
      is_bad_f32(p.damage)
    ) {
      continue;
    }

    let pos = clamp(p.pos_vel.xy, vec2<f32>(1.5), vec2<f32>(f32(GRID_N) - 2.5));
    let vel = p.pos_vel.zw;
    let C = unpack_mat2(p.c_mat);
    let F = unpack_mat2(p.f_mat);
    let mass = max(1e-4, p.mass);
    let vol0 = max(1e-4, p.vol0);

    var tau = mat2x2<f32>(vec2<f32>(0.0), vec2<f32>(0.0));
    var sigma_cauchy = mat2x2<f32>(vec2<f32>(0.0), vec2<f32>(0.0));
    var ink_shear_rate = 0.0;

    if (p.mat_id == 0u) {
      // Material 0: Viscoelastic Non-Newtonian Pine-Soot Ink (Tait EOS + Cross shear-thinning)
      let bulk_B = uniforms.ink_params.x;
      let gamma_tait = uniforms.ink_params.y;
      let eta0 = uniforms.ink_params.w;
      let eta_inf = uniforms.ink_cross.x;
      let cross_lambda = uniforms.ink_cross.y;
      let cross_m = uniforms.ink_cross.z;
      let ink_ve_mu = uniforms.ink_cross.w;

      let J = clamp(F[0].x * F[1].y - F[1].x * F[0].y, 0.25, 4.0);
      let inv_j = clamp(1.0 / J, 0.45, 2.0);
      let j2 = inv_j * inv_j;
      let j4 = j2 * j2;
      let j_pow = select(pow(inv_j, gamma_tait), j4 * j2 * inv_j, abs(gamma_tait - 7.0) < 1e-4);
      let pressure = max(-bulk_B * 0.06, bulk_B * (j_pow - 1.0));

      let d00 = C[0].x;
      let d11 = C[1].y;
      let d01 = 0.5 * (C[0].y + C[1].x);
      let tr_d = d00 + d11;
      let dev00 = d00 - 0.5 * tr_d;
      let dev11 = d11 - 0.5 * tr_d;

      ink_shear_rate = sqrt(max(0.0, 2.0 * (d00 * d00 + 2.0 * d01 * d01 + d11 * d11)));
      let cross_denom = 1.0 + pow(max(0.0, cross_lambda * ink_shear_rate), cross_m);
      let eta_app = eta_inf + (eta0 - eta_inf) / cross_denom;

      let visc_sigma = mat2x2<f32>(
        vec2<f32>(2.0 * eta_app * dev00, 2.0 * eta_app * d01),
        vec2<f32>(2.0 * eta_app * d01, 2.0 * eta_app * dev11),
      );

      let R = polar_rot2x2(F);
      let ve_tau = (2.0 * ink_ve_mu) * ((F - R) * transpose(F));
      let ve_trace = 0.5 * (ve_tau[0].x + ve_tau[1].y);
      let ve_dev = mat2x2<f32>(
        vec2<f32>(ve_tau[0].x - ve_trace, ve_tau[0].y),
        vec2<f32>(ve_tau[1].x, ve_tau[1].y - ve_trace),
      );

      sigma_cauchy = mat2x2<f32>(
        vec2<f32>(-pressure + visc_sigma[0].x, visc_sigma[0].y),
        vec2<f32>(visc_sigma[1].x, -pressure + visc_sigma[1].y),
      ) + ve_dev * (1.0 / J);
      tau = sigma_cauchy * J;
    } else {
      // Material 1: Brittle Stone Carving / Ge-Ware Porcelain (Fixed Corotated Neo-Hookean + Mode-I Softening)
      let R = polar_rot2x2(F);
      let J = clamp(F[0].x * F[1].y - F[1].x * F[0].y, 0.25, 4.0);
      let mu0 = uniforms.stone_params.z;
      let lam0 = uniforms.stone_params.w;
      let residual = uniforms.fracture_params.w;
      let damage = clamp(p.damage, 0.0, 1.0);
      let intact = max(residual, 1.0 - damage);

      let mu_eff = mu0 * intact;
      let lam_eff = select(lam0 * mix(0.45, 1.0, intact), lam0 * intact, J > 1.0);
      let hydro = lam_eff * (J - 1.0) * J;
      let dev_tau = (2.0 * mu_eff) * ((F - R) * transpose(F));
      tau = mat2x2<f32>(
        vec2<f32>(dev_tau[0].x + hydro, dev_tau[0].y),
        vec2<f32>(dev_tau[1].x, dev_tau[1].y + hydro),
      );
      sigma_cauchy = tau * (1.0 / J);
    }

    let Q = tau * (-4.0 * dt * vol0) + C * mass;
    let mv = mass * vel;

    let base_i = vec2<i32>(floor(pos - vec2<f32>(0.5)));
    let fx = pos - vec2<f32>(base_i);
    let wx = vec3<f32>(
      0.5 * (1.5 - fx.x) * (1.5 - fx.x),
      0.75 - (fx.x - 1.0) * (fx.x - 1.0),
      0.5 * (fx.x - 0.5) * (fx.x - 0.5),
    );
    let wy = vec3<f32>(
      0.5 * (1.5 - fx.y) * (1.5 - fx.y),
      0.75 - (fx.y - 1.0) * (fx.y - 1.0),
      0.5 * (fx.y - 0.5) * (fx.y - 0.5),
    );

    let m_scale = mass * FIXED_SCALE;
    let total_m_fp = i32(round(m_scale));
    let outer_m_sum =
      i32(round(wx.x * wy.x * m_scale)) + i32(round(wx.y * wy.x * m_scale)) + i32(round(wx.z * wy.x * m_scale)) +
      i32(round(wx.x * wy.y * m_scale)) + i32(round(wx.z * wy.y * m_scale)) +
      i32(round(wx.x * wy.z * m_scale)) + i32(round(wx.y * wy.z * m_scale)) + i32(round(wx.z * wy.z * m_scale));
    let m11 = total_m_fp - outer_m_sum;

    let lx0 = u32(base_i.x - origin_x);
    let ly0 = u32(base_i.y - origin_y);

    // Scatter all 9 quadratic B-spline nodes into on-chip 3.8 KB SLM halo (zero global L3 atomics!)
    for (var oy = 0u; oy < 3u; oy++) {
      let wy_v = select(select(wy.x, wy.y, oy == 1u), wy.z, oy == 2u);
      let dy = f32(oy) - fx.y;
      let row_s = (ly0 + oy) * TILE_HALO_W;
      for (var ox = 0u; ox < 3u; ox++) {
        let wx_v = select(select(wx.x, wx.y, ox == 1u), wx.z, ox == 2u);
        let w = wx_v * wy_v;
        let m_fp = select(i32(round(w * m_scale)), m11, ox == 1u && oy == 1u);
        let dpos = vec2<f32>(f32(ox) - fx.x, dy);
        let momentum = w * (mv + Q * dpos);
        let sbase = (row_s + lx0 + ox) * 3u;
        atomicAdd(&sm_hot[sbase + 0u], m_fp);
        atomicAdd(&sm_hot[sbase + 1u], clamp_fp(momentum.x * FIXED_SCALE, 4194304.0));
        atomicAdd(&sm_hot[sbase + 2u], clamp_fp(momentum.y * FIXED_SCALE, 4194304.0));
      }
    }

    // Sub-sampled (25% = 32,768 uniform particles) cold visual aux field export
    if ((idx & 3u) == 0u) {
      let cx = u32(clamp(base_i.x + 1, 0, i32(GRID_N) - 1));
      let cy = u32(clamp(base_i.y + 1, 0, i32(GRID_N) - 1));
      let center_cell = cy * GRID_N + cx;
      let s_dx = clamp((sigma_cauchy[0].x - sigma_cauchy[1].y) * mass * 4.0, -32.0, 32.0);
      let s_dy = clamp((sigma_cauchy[0].y + sigma_cauchy[1].x) * mass * 4.0, -32.0, 32.0);
      atomicAdd(&grid_aux[center_cell].stress_dx_fp, clamp_fp(s_dx * 1024.0, 262144.0));
      atomicAdd(&grid_aux[center_cell].stress_dy_fp, clamp_fp(s_dy * 1024.0, 262144.0));
      if (p.mat_id != 0u) {
        atomicAdd(&grid_aux[center_cell].mat1_mass_fp, total_m_fp * 4);
        if (p.damage > 1e-4) {
          atomicAdd(&grid_aux[center_cell].damage_mass_fp, i32(round(p.damage * m_scale * 4.0)));
        }
      } else {
        atomicAdd(&grid_aux[center_cell].ink_shear_fp, clamp_fp(ink_shear_rate * mass * 1024.0, 262144.0));
      }
    }
    }
  }
  workgroupBarrier();

  // Flush non-zero SLM halo cells once to global L3 grid_hot
  if (active_chunk) {
    for (var c = lane; c < TILE_HALO_CELLS; c += 64u) {
      let sbase = c * 3u;
      let m_fp = atomicLoad(&sm_hot[sbase + 0u]);
      let px_fp = atomicLoad(&sm_hot[sbase + 1u]);
      let py_fp = atomicLoad(&sm_hot[sbase + 2u]);
      if (m_fp != 0 || px_fp != 0 || py_fp != 0) {
        let lx = i32(c % TILE_HALO_W);
        let ly = i32(c / TILE_HALO_W);
        let gx = clamp(origin_x + lx, 0, i32(GRID_N) - 1);
        let gy = clamp(origin_y + ly, 0, i32(GRID_N) - 1);
        let gbase = (u32(gy) * GRID_N + u32(gx)) * 3u;
        atomicAdd(&grid_hot[gbase + 0u], m_fp);
        atomicAdd(&grid_hot[gbase + 1u], px_fp);
        atomicAdd(&grid_hot[gbase + 2u], py_fp);
      }
    }
  }
}

// ============================================================================
// Pass 3a: Grid Velocity Update, Boundary & VM Wall Collision, Mass Reduction
// ============================================================================
var<workgroup> wg_grid_mass_fp: array<u32, 64>;

@compute @workgroup_size(8, 8)
fn mpm_grid_update(
  @builtin(global_invocation_id) id: vec3<u32>,
  @builtin(local_invocation_index) lidx: u32,
) {
  let in_bounds = id.x < GRID_N && id.y < GRID_N;
  var cell_mass_u32 = 0u;

  if (in_bounds) {
    let idx = id.y * GRID_N + id.x;
    let hbase = idx * 3u;
    let m_fp = max(0, atomicLoad(&grid_hot[hbase + 0u]));
    cell_mass_u32 = u32(m_fp);

    let mass = f32(m_fp) * INV_FIXED_SCALE;
    var vel = vec2<f32>(0.0);
    var stress_dx = 0.0;
    var stress_dy = 0.0;
    var stone_frac = 0.0;
    var damage_frac = 0.0;

    if (mass > 1e-6) {
      let inv_m = 1.0 / mass;
      let px = f32(atomicLoad(&grid_hot[hbase + 1u])) * INV_FIXED_SCALE;
      let py = f32(atomicLoad(&grid_hot[hbase + 2u])) * INV_FIXED_SCALE;
      let dt = uniforms.time_gravity.x;
      vel = vec2<f32>(px, py) * inv_m + uniforms.time_gravity.zw * dt;

      let imp_r_signed = uniforms.bounds_scale.x;
      let imp_r = abs(imp_r_signed);
      if (imp_r > 0.01) {
        let d = vec2<f32>(f32(id.x), f32(id.y)) - uniforms.impulse_params.xy;
        let dist2 = dot(d, d);
        let r2 = imp_r * imp_r;
        if (dist2 < r2) {
          let w_imp = exp(-2.5 * dist2 / r2);
          if (imp_r_signed > 0.0) {
            vel += uniforms.impulse_params.zw * (w_imp * dt * 12.0);
          } else {
            // Round 13 墨境聚气: a negative radius turns the brush impulse into
            // an inward suction toward the pointer (gather), cleared on release.
            vel -= d * (w_imp * dt * 6.0);
          }
        }
      }

      if ((uniforms.grid_particle.w & 1u) != 0u) {
        let vm_x = min(255u, id.x * 2u);
        let vm_y = min(127u, id.y);
        let vm_addr = (vm_y << 8u) | vm_x;
        if (vm_addr >= 0x3000u && vm_addr < 0x6000u) {
          let word = read_ram_u16(vm_addr);
          if ((word & 0xffu) >= 128u) {
            vel *= 0.15;
          }
        }
      }

      let margin = uniforms.bounds_scale.y;
      let max_b = f32(GRID_N) - 1.0 - margin;
      let gx = f32(id.x);
      let gy = f32(id.y);
      if (gx < margin && vel.x < 0.0) { vel.x = 0.0; }
      if (gx > max_b && vel.x > 0.0) { vel.x = 0.0; }
      if (gy < margin && vel.y < 0.0) { vel.y = 0.0; }
      if (gy > max_b && vel.y > 0.0) { vel.y = 0.0; }

      let speed = length(vel);
      let max_v = 0.45 / max(dt, 1e-5);
      if (speed > max_v) {
        vel *= max_v / speed;
      }

      let raw_sdx = f32(atomicLoad(&grid_aux[idx].stress_dx_fp)) * (1.0 / 1024.0);
      let raw_sdy = f32(atomicLoad(&grid_aux[idx].stress_dy_fp)) * (1.0 / 1024.0);
      stress_dx = raw_sdx * inv_m;
      stress_dy = raw_sdy * inv_m;

      let mat1_m = f32(max(0, atomicLoad(&grid_aux[idx].mat1_mass_fp))) * INV_FIXED_SCALE;
      let dmg_m = f32(max(0, atomicLoad(&grid_aux[idx].damage_mass_fp))) * INV_FIXED_SCALE;
      let shear_m = f32(max(0, atomicLoad(&grid_aux[idx].ink_shear_fp))) * (1.0 / 256.0);
      stone_frac = clamp(mat1_m * inv_m, 0.0, 1.0);
      damage_frac = select(
        clamp(shear_m * inv_m * 0.05, 0.0, 1.0),
        clamp(dmg_m / max(mat1_m, 1e-5), 0.0, 1.0),
        stone_frac > 0.35,
      );
    }

    var cell: MpmGridCell;
    cell.vel_mass = vec4<f32>(vel.x, vel.y, mass, 0.0);
    cell.stress_mat = vec4<f32>(stress_dx, stress_dy, stone_frac, damage_frac);
    grid_resolved[idx] = cell;
  }

  wg_grid_mass_fp[lidx] = cell_mass_u32;
  workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (lidx < stride) {
      wg_grid_mass_fp[lidx] += wg_grid_mass_fp[lidx + stride];
    }
    workgroupBarrier();
  }
  if (lidx == 0u && wg_grid_mass_fp[0] > 0u) {
    atomicAdd(&stats.grid_mass_fp, (wg_grid_mass_fp[0] + 8u) >> 4u);
  }
}

// ============================================================================
// Pass 3b: Export Density, Vorticity & Maximum Principal Stress Direction Textures
// ============================================================================
@compute @workgroup_size(8, 8)
fn mpm_export_field(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= GRID_N || id.y >= GRID_N) {
    return;
  }
  let x = i32(id.x);
  let y = i32(id.y);
  let xm = u32(max(0, x - 1));
  let xp = u32(min(i32(GRID_N) - 1, x + 1));
  let ym = u32(max(0, y - 1));
  let yp = u32(min(i32(GRID_N) - 1, y + 1));

  let c_mid = grid_resolved[id.y * GRID_N + id.x];
  let c_l = grid_resolved[id.y * GRID_N + xm];
  let c_r = grid_resolved[id.y * GRID_N + xp];
  let c_d = grid_resolved[ym * GRID_N + id.x];
  let c_u = grid_resolved[yp * GRID_N + id.x];

  let dvydx = 0.5 * (c_r.vel_mass.y - c_l.vel_mass.y);
  let dvxdy = 0.5 * (c_u.vel_mass.x - c_d.vel_mass.x);
  let vorticity = dvydx - dvxdy;

  let s_vec =
    c_mid.stress_mat.xy * 0.40 +
    (c_l.stress_mat.xy + c_r.stress_mat.xy + c_d.stress_mat.xy + c_u.stress_mat.xy) * 0.15;
  let stress_mag = 0.5 * length(s_vec);
  var dir = vec2<f32>(1.0, 0.0);
  if (stress_mag > 1e-5) {
    let theta_max = 0.5 * atan2(s_vec.y, s_vec.x);
    dir = vec2<f32>(cos(theta_max), sin(theta_max));
  } else {
    let v_len = length(c_mid.vel_mass.xy);
    if (v_len > 1e-4) {
      dir = c_mid.vel_mass.xy / v_len;
    }
  }

  let density = c_mid.vel_mass.z;
  let stone_frac = c_mid.stress_mat.z;
  let dmg_or_shear = c_mid.stress_mat.w;
  let damage = select(0.0, dmg_or_shear, stone_frac > 0.35);
  let shear_ratio = select(dmg_or_shear, 0.0, stone_frac > 0.35);

  grid_resolved[id.y * GRID_N + id.x].vel_mass.w = vorticity;
  textureStore(mpm_field_out, vec2<i32>(id.xy), vec4<f32>(density, vorticity, dir.x, dir.y));
  textureStore(mpm_material_out, vec2<i32>(id.xy), vec4<f32>(stone_frac, damage, stress_mag, shear_ratio));
}

// ============================================================================
// Pass 4: Tile-Cached SLM G2P Advection, Deformation Update, SVD Fracture & Stats
// Caches 18x18 grid velocities once in 2.6 KB on-chip SLM -> 1-cycle gathers.
// ============================================================================
var<workgroup> sm_vel: array<vec2<f32>, 324>;
var<workgroup> wg_nan: array<u32, 64>;
var<workgroup> wg_oob: array<u32, 64>;
var<workgroup> wg_act: array<u32, 64>;
var<workgroup> wg_frac: array<u32, 64>;
var<workgroup> wg_mass_fp: array<u32, 64>;
var<workgroup> wg_max_spd: array<u32, 64>;
var<workgroup> wg_max_shr: array<u32, 64>;

@compute @workgroup_size(64, 1)
fn mpm_g2p(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let tile_id = wg_id.y;
  let chunk = wg_id.x;
  let lane = lid.x;
  let count = atomicLoad(&tile_meta.counts[tile_id]);
  let start = tile_meta.offsets[tile_id];
  let end = start + count;
  let chunk_start = start + chunk * 64u;
  let active_chunk = (count > 0u) && (chunk_start < end);

  let tx = i32(tile_id & 7u);
  let ty = i32(tile_id >> 3u);
  let origin_x = tx * 16 - 1;
  let origin_y = ty * 16 - 1;

  // Cooperative load of 18x18 velocity halo into 2.6 KB on-chip SLM (uniform control flow)
  for (var c = lane; c < TILE_HALO_CELLS; c += 64u) {
    let lx = i32(c % TILE_HALO_W);
    let ly = i32(c / TILE_HALO_W);
    let gx = u32(clamp(origin_x + lx, 0, i32(GRID_N) - 1));
    let gy = u32(clamp(origin_y + ly, 0, i32(GRID_N) - 1));
    sm_vel[c] = grid_resolved_ro[gy * GRID_N + gx].vel_mass.xy;
  }
  workgroupBarrier();

  var l_nan = 0u;
  var l_oob = 0u;
  var l_act = 0u;
  var l_frac = 0u;
  var l_mass_fp = 0u;
  var l_spd_fp = 0u;
  var l_shr_fp = 0u;

  let dt = uniforms.time_gravity.x;
  let margin = uniforms.bounds_scale.y;
  let lo_b = margin - 0.5;
  let hi_b = f32(GRID_N) - 0.5 - margin;
  let stride = TILE_CHUNKS * 64u;

  if (active_chunk) {
    for (var idx = chunk_start + lane; idx < end; idx += stride) {
    let pid = sorted_pid_ro[idx];
    var p = particles[pid];
    if (
      is_bad_vec4(p.pos_vel) ||
      is_bad_vec4(p.c_mat) ||
      is_bad_vec4(p.f_mat) ||
      is_bad_f32(p.mass) ||
      is_bad_f32(p.damage)
    ) {
      l_nan += 1u;
      continue;
    }

    let pos = clamp(p.pos_vel.xy, vec2<f32>(1.5), vec2<f32>(f32(GRID_N) - 2.5));
    let base_i = vec2<i32>(floor(pos - vec2<f32>(0.5)));
    let fx = pos - vec2<f32>(base_i);
    let wx = vec3<f32>(
      0.5 * (1.5 - fx.x) * (1.5 - fx.x),
      0.75 - (fx.x - 1.0) * (fx.x - 1.0),
      0.5 * (fx.x - 0.5) * (fx.x - 0.5),
    );
    let wy = vec3<f32>(
      0.5 * (1.5 - fx.y) * (1.5 - fx.y),
      0.75 - (fx.y - 1.0) * (fx.y - 1.0),
      0.5 * (fx.y - 0.5) * (fx.y - 0.5),
    );

    let lx0 = u32(base_i.x - origin_x);
    let ly0 = u32(base_i.y - origin_y);
    let r0 = ly0 * TILE_HALO_W + lx0;
    let r1 = r0 + TILE_HALO_W;
    let r2 = r1 + TILE_HALO_W;

    let dx0 = -fx.x; let dx1 = 1.0 - fx.x; let dx2 = 2.0 - fx.x;
    let dy0 = -fx.y; let dy1 = 1.0 - fx.y; let dy2 = 2.0 - fx.y;

    var new_v = vec2<f32>(0.0);
    var c0 = vec2<f32>(0.0);
    var c1 = vec2<f32>(0.0);

    // 1-cycle SLM 3x3 velocity gathers
    var gv = sm_vel[r0 + 0u]; var w = wx.x * wy.x; new_v += w * gv; c0 += (w * dx0) * gv; c1 += (w * dy0) * gv;
    gv = sm_vel[r0 + 1u]; w = wx.y * wy.x; new_v += w * gv; c0 += (w * dx1) * gv; c1 += (w * dy0) * gv;
    gv = sm_vel[r0 + 2u]; w = wx.z * wy.x; new_v += w * gv; c0 += (w * dx2) * gv; c1 += (w * dy0) * gv;
    gv = sm_vel[r1 + 0u]; w = wx.x * wy.y; new_v += w * gv; c0 += (w * dx0) * gv; c1 += (w * dy1) * gv;
    gv = sm_vel[r1 + 1u]; w = wx.y * wy.y; new_v += w * gv; c0 += (w * dx1) * gv; c1 += (w * dy1) * gv;
    gv = sm_vel[r1 + 2u]; w = wx.z * wy.y; new_v += w * gv; c0 += (w * dx2) * gv; c1 += (w * dy1) * gv;
    gv = sm_vel[r2 + 0u]; w = wx.x * wy.z; new_v += w * gv; c0 += (w * dx0) * gv; c1 += (w * dy2) * gv;
    gv = sm_vel[r2 + 1u]; w = wx.y * wy.z; new_v += w * gv; c0 += (w * dx1) * gv; c1 += (w * dy2) * gv;
    gv = sm_vel[r2 + 2u]; w = wx.z * wy.z; new_v += w * gv; c0 += (w * dx2) * gv; c1 += (w * dy2) * gv;

    let new_C = mat2x2<f32>(c0 * 4.0, c1 * 4.0);
    let new_pos = clamp(p.pos_vel.xy + dt * new_v, vec2<f32>(lo_b), vec2<f32>(hi_b));

    let I_plus_dtC = mat2x2<f32>(
      vec2<f32>(1.0 + dt * new_C[0].x, dt * new_C[0].y),
      vec2<f32>(dt * new_C[1].x, 1.0 + dt * new_C[1].y),
    );
    var new_F = I_plus_dtC * unpack_mat2(p.f_mat);
    var damage = p.damage;

    if (p.mat_id == 0u) {
      // Material 0: Viscoelastic shear-thinning relaxation (polar-exact identity)
      let d00 = new_C[0].x;
      let d11 = new_C[1].y;
      let d01 = 0.5 * (new_C[0].y + new_C[1].x);
      let gamma_dot = sqrt(max(0.0, 2.0 * (d00 * d00 + 2.0 * d01 * d01 + d11 * d11)));
      l_shr_fp = max(l_shr_fp, u32(clamp(gamma_dot * 1024.0, 0.0, 4000000000.0)));

      let eta0 = uniforms.ink_params.w;
      let eta_inf = uniforms.ink_cross.x;
      let cross_lambda = uniforms.ink_cross.y;
      let cross_m = uniforms.ink_cross.z;
      let eta_app = eta_inf + (eta0 - eta_inf) / (1.0 + pow(max(0.0, cross_lambda * gamma_dot), cross_m));
      let eta_ratio = clamp(eta_app / max(eta0, 1e-4), 0.02, 1.0);

      let det_f = new_F[0].x * new_F[1].y - new_F[1].x * new_F[0].y;
      let J_clamped = clamp(det_f, 0.55, 1.85);
      let iso_s = sqrt(J_clamped);
      let relax = clamp(dt * (2.5 / eta_ratio), 0.0, 0.92);
      let R = polar_rot2x2(new_F);
      let scale_fix = select(1.0, sqrt(J_clamped / max(1e-4, abs(det_f))), det_f < 0.55 || det_f > 1.85);
      new_F = new_F * ((1.0 - relax) * scale_fix) + R * (relax * iso_s);
      damage = 1.0 - eta_ratio;
    } else {
      // Material 1: Brittle Stone / Porcelain Von Mises & Principal Tensile Fracture via exact svd2x2(F)
      let svd = svd2x2(new_F);
      let s1 = clamp(svd.sigma.x, 0.45, 2.15);
      let s2 = clamp(svd.sigma.y, 0.45, 2.15);
      let J = clamp(s1 * s2, 0.25, 4.0);
      let mu0 = uniforms.stone_params.z;
      let lam0 = uniforms.stone_params.w;
      let vm_yield = uniforms.fracture_params.x;
      let tensile_crit = uniforms.fracture_params.y;
      let soften_rate = uniforms.fracture_params.z;

      let hydro = lam0 * (J - 1.0) * J;
      let c_sig1 = (2.0 * mu0 * (s1 - 1.0) * s1 + hydro) / J;
      let c_sig2 = (2.0 * mu0 * (s2 - 1.0) * s2 + hydro) / J;
      let tensile_max = max(max(c_sig1, c_sig2), 0.0);
      let von_mises = sqrt(max(0.0, c_sig1 * c_sig1 - c_sig1 * c_sig2 + c_sig2 * c_sig2));

      let ex_t = max(0.0, (tensile_max - tensile_crit) / max(tensile_crit, 1e-4));
      let ex_vm = max(0.0, (von_mises - vm_yield) / max(vm_yield, 1e-4));
      let excess = max(ex_t, ex_vm);

      var p_s1 = s1;
      var p_s2 = s2;
      if (excess > 0.0) {
        damage = clamp(damage + soften_rate * min(excess, 2.0), 0.0, 1.0);
        let release = clamp(damage * 0.65, 0.0, 0.92);
        p_s1 = mix(s1, min(s1, 1.0), release);
        p_s2 = mix(s2, min(s2, 1.0), release);
      }
      let U_sig = mat2x2<f32>(svd.u[0] * p_s1, svd.u[1] * p_s2);
      new_F = U_sig * transpose(svd.v);
      if (damage > 0.05) {
        l_frac += 1u;
      }
    }

    let out_pv = vec4<f32>(new_pos.x, new_pos.y, new_v.x, new_v.y);
    let out_c = pack_mat2(new_C);
    let out_f = pack_mat2(new_F);

    if (is_bad_vec4(out_pv) || is_bad_vec4(out_c) || is_bad_vec4(out_f) || is_bad_f32(damage)) {
      l_nan += 1u;
    } else {
      p.pos_vel = out_pv;
      p.c_mat = out_c;
      p.f_mat = out_f;
      p.damage = damage;
      particles[pid] = p;

      if (new_pos.x < 0.0 || new_pos.x >= f32(GRID_N) || new_pos.y < 0.0 || new_pos.y >= f32(GRID_N)) {
        l_oob += 1u;
      } else {
        l_act += 1u;
      }
      l_mass_fp += u32(round(p.mass * MASS_STATS_SCALE));
      l_spd_fp = max(l_spd_fp, u32(clamp(length(new_v) * FIXED_SCALE, 0.0, 4000000000.0)));
    }
    }
  }

  wg_nan[lane] = l_nan;
  wg_oob[lane] = l_oob;
  wg_act[lane] = l_act;
  wg_frac[lane] = l_frac;
  wg_mass_fp[lane] = l_mass_fp;
  wg_max_spd[lane] = l_spd_fp;
  wg_max_shr[lane] = l_shr_fp;
  workgroupBarrier();

  for (var s = 32u; s > 0u; s >>= 1u) {
    if (lane < s) {
      wg_nan[lane] += wg_nan[lane + s];
      wg_oob[lane] += wg_oob[lane + s];
      wg_act[lane] += wg_act[lane + s];
      wg_frac[lane] += wg_frac[lane + s];
      wg_mass_fp[lane] += wg_mass_fp[lane + s];
      wg_max_spd[lane] = max(wg_max_spd[lane], wg_max_spd[lane + s]);
      wg_max_shr[lane] = max(wg_max_shr[lane], wg_max_shr[lane + s]);
    }
    workgroupBarrier();
  }

  if (lane == 0u) {
    if (wg_nan[0] > 0u) { atomicAdd(&stats.nan_count, wg_nan[0]); }
    if (wg_oob[0] > 0u) { atomicAdd(&stats.oob_count, wg_oob[0]); }
    if (wg_act[0] > 0u) { atomicAdd(&stats.active_count, wg_act[0]); }
    if (wg_frac[0] > 0u) { atomicAdd(&stats.fractured_count, wg_frac[0]); }
    if (wg_mass_fp[0] > 0u) { atomicAdd(&stats.particle_mass_fp, wg_mass_fp[0]); }
    if (wg_max_spd[0] > 0u) { atomicMax(&stats.max_speed_fp, wg_max_spd[0]); }
    if (wg_max_shr[0] > 0u) { atomicMax(&stats.ink_shear_max_fp, wg_max_shr[0]); }
  }
}

// ============================================================================
// Pass 5a: Inject Brittle Stone Fracture Wear into OpticsPipeline SceneCellOptics
// ============================================================================
@compute @workgroup_size(8, 8)
fn inject_mpm_scene_optics(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 256u || id.y >= 128u) {
    return;
  }
  let scale_w = clamp(uniforms.bounds_scale.z, 0.0, 1.0);
  if (scale_w <= 1e-4) {
    return;
  }
  let gcoord = vec2<i32>(i32(id.x >> 1u), i32(id.y));
  let field = textureLoad(mpm_field_in, gcoord, 0);
  let mat = textureLoad(mpm_material_in, gcoord, 0);
  let density = field.r;
  let stone_frac = mat.r;
  let damage = mat.g;

  if (density < 0.08) {
    return;
  }
  let cell_idx = id.y * 256u + id.x;
  var cell = scene_optics[cell_idx];
  if (stone_frac > 0.35 && damage > 0.12) {
    cell.wear = clamp(cell.wear + damage * scale_w * 0.75, 0.0, 1.0);
    cell.flags |= 8u;
  }
  scene_optics[cell_idx] = cell;
}

// ============================================================================
// Pass 5b: Composite 8-Band Mineral Radiance of Flowing Ink & Fractured Stone
// ============================================================================
@compute @workgroup_size(16, 8)
fn composite_mpm_into_optics(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 512u || id.y >= 256u) {
    return;
  }
  let scale_w = clamp(uniforms.bounds_scale.z, 0.0, 1.0);
  if (scale_w <= 1e-4) {
    return;
  }
  // Bilinear sample across 128x128 Euler grid so fluid & fractured stone show silky filaments, never blocky 4x2 bricks.
  let fx = clamp((f32(id.x) + 0.5) * 0.25 - 0.5, 0.0, f32(GRID_N - 1u));
  let fy = clamp((f32(id.y) + 0.5) * 0.5 - 0.5, 0.0, f32(GRID_N - 1u));
  let x0 = i32(floor(fx));
  let y0 = i32(floor(fy));
  let x1 = min(x0 + 1, i32(GRID_N) - 1);
  let y1 = min(y0 + 1, i32(GRID_N) - 1);
  let tx = fx - f32(x0);
  let ty = fy - f32(y0);

  let f00 = textureLoad(mpm_field_in, vec2<i32>(x0, y0), 0);
  let f10 = textureLoad(mpm_field_in, vec2<i32>(x1, y0), 0);
  let f01 = textureLoad(mpm_field_in, vec2<i32>(x0, y1), 0);
  let f11 = textureLoad(mpm_field_in, vec2<i32>(x1, y1), 0);
  let field = mix(mix(f00, f10, tx), mix(f01, f11, tx), ty);

  let m00 = textureLoad(mpm_material_in, vec2<i32>(x0, y0), 0);
  let m10 = textureLoad(mpm_material_in, vec2<i32>(x1, y0), 0);
  let m01 = textureLoad(mpm_material_in, vec2<i32>(x0, y1), 0);
  let m11 = textureLoad(mpm_material_in, vec2<i32>(x1, y1), 0);
  let mat = mix(mix(m00, m10, tx), mix(m01, m11, tx), ty);

  let density = field.r;
  let vorticity = field.g;
  let dir = normalize(field.ba + vec2<f32>(1e-5, 0.0));
  let stone_frac = mat.r;
  let damage = mat.g;
  let stress_mag = mat.b;
  let shear_thin = mat.a;
  let polarity = clamp(uniforms.bounds_scale.w, 0.0, 1.0);

  let idx = id.y * 512u + id.x;
  let prev = radiance_spectral[idx];
  let prev0 = unpack_spectrum_lo(prev);
  let prev1 = unpack_spectrum_hi(prev);

  let perp = vec2<f32>(-dir.y, dir.x);
  let p_uv = vec2<f32>(f32(id.x), f32(id.y));
  let filament = 0.5 + 0.5 * cos(dot(p_uv, perp) * 1.15 + vorticity * 0.85);
  let edge_band = smoothstep(0.06, 0.35, density) * (1.0 - smoothstep(0.6, 2.2, density) * 0.45);
  let part_cov = clamp(smoothstep(0.05, 0.85, density * 0.42) * (0.35 + 0.65 * filament + stone_frac * 0.35), 0.0, 1.0);

  // Day (polarity=0): warm Xuan paper surround so continuum RD-ASCII strokes read crisply;
  // Night (polarity=1): preserve courtyard/stars underneath with translucent azurite-gold ink veins, never an opaque white brick.
  let day_bg0 = PAPER_0 * D65_0 * 0.55;
  let day_bg1 = PAPER_1 * D65_1 * 0.55;
  let bg0 = mix(mix(prev0, day_bg0, 0.65), prev0, polarity);
  let bg1 = mix(mix(prev1, day_bg1, 0.65), prev1, polarity);

  let night_ink_glow = (0.18 + 0.45 * filament * edge_band + 0.30 * shear_thin);
  let ink0 = mix(INK_0 * D65_0 * (0.45 + 0.35 * filament), (AZURITE_0 * 0.75 + GOLD_0 * (0.35 * shear_thin)) * D65_0 * night_ink_glow, polarity);
  let ink1 = mix(INK_1 * D65_1 * (0.45 + 0.35 * filament), (AZURITE_1 * 0.75 + GOLD_1 * (0.35 * shear_thin)) * D65_1 * night_ink_glow, polarity);

  let crack_vein = clamp(damage * (0.45 + 0.55 * filament) + stress_mag * 0.015, 0.0, 1.0);
  let stone_day_mul = mix(0.45, 0.12, polarity);
  let stone_base0 = mix(PAPER_0 * stone_day_mul + AZURITE_0 * mix(0.25, 0.35, polarity), GOLD_0 * 0.90 + CINNABAR_0 * 0.65, crack_vein) * D65_0;
  let stone_base1 = mix(PAPER_1 * stone_day_mul + AZURITE_1 * mix(0.25, 0.35, polarity), GOLD_1 * 0.90 + CINNABAR_1 * 0.65, crack_vein) * D65_1;

  let mat0 = mix(ink0, stone_base0, stone_frac);
  let mat1 = mix(ink1, stone_base1, stone_frac);
  let comp0 = mix(bg0, mat0, part_cov);
  let comp1 = mix(bg1, mat1, part_cov);

  radiance_spectral[idx] = pack_spectrum(mix(prev0, comp0, scale_w), mix(prev1, comp1, scale_w));
}

// ============================================================================
// Pass 5c: Direct Rate-Distortion ASCII Orientation Steering from Principal Stress
// ============================================================================
@compute @workgroup_size(8, 8)
fn steer_mpm_rd_ascii(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 256u || id.y >= 128u) {
    return;
  }
  let scale_w = clamp(uniforms.bounds_scale.z, 0.0, 1.0);
  if (scale_w <= 0.15) {
    return;
  }
  let gcoord = vec2<i32>(i32(id.x >> 1u), i32(id.y));
  let field = textureLoad(mpm_field_in, gcoord, 0);
  let mat = textureLoad(mpm_material_in, gcoord, 0);
  let density = field.r;
  if (density < 0.06) {
    return;
  }

  let dir = normalize(field.ba + vec2<f32>(1e-5, 0.0));
  let angle = atan2(dir.y, dir.x);
  let tensor = vec3<f32>(dir.x * dir.x, dir.x * dir.y, dir.y * dir.y);
  let mean_target = clamp(1.0 - clamp(density * 0.24 * (1.0 - mat.a * 0.55), 0.05, 0.94), 0.02, 0.98);
  let mb = u32(clamp(floor(mean_target * 16.0), 0.0, 15.0));
  let ab = u32((i32(round(angle * 8.0 / PI)) % 8 + 8) % 8);
  let key = mb * 8u + ab;

  let pool_count = min(32u, glyph_buckets[SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE]);
  if (pool_count == 0u) {
    return;
  }
  let pool_base = SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE + 1u;

  var best_glyph = glyph_buckets[pool_base];
  var best_cost = 1e20;
  for (var i = 0u; i < pool_count; i++) {
    let g = glyph_buckets[pool_base + i];
    let tr = glyph_fast[(g << 3u) + 7u];
    let dt = tensor - tr.xyz;
    let cost = dot(dt * dt, vec3<f32>(1.0, 2.0, 1.0)) + 0.003 * tr.w;
    if (cost < best_cost) {
      best_cost = cost;
      best_glyph = g;
    }
  }

  let cell_idx = id.y * 256u + id.x;
  var q = quantized[cell_idx];
  q.glyph_id = best_glyph;
  let angle_q = u32(clamp(angle / PI + 0.5, 0.0, 1.0) * 65535.0);
  let conf = u32(clamp(scale_w * clamp(density * 0.5 + mat.g, 0.0, 1.0), 0.0, 1.0) * 255.0);
  q.angle_confidence = angle_q | (conf << 16u);
  q.cost = best_cost;
  quantized[cell_idx] = q;
}
