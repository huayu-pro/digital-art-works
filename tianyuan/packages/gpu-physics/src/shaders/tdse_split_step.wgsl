// 2D Time-Dependent Schrodinger Equation (TDSE) Split-Step Fourier Solver (256x256 complex grid)
// Solves: i * hbar * d(psi)/dt = (-(hbar^2 / 2m) * laplacian + V(x,y)) * psi
//   - Effective hbar read live from TIANYUAN-16 MMIO 0x2009 (TDSE_HBAR_EFF, Q8.8)
//   - Real-space potential V(x,y) projected live from screen ASCII architectural walls (0x3000..0x5FFF)
//   - Strictly unitary Newton-polished phase rotors + 2D Stockham FFT momentum kinetic propagator
//   - Born-Rule Measurement Collapse: PCG64 2D conditional inverse-CDF sampling + narrow Gaussian
//     projection + two-stage GPU parallel reduction strict renormalization to sum(|psi|^2 dA) = 1.0
//   - Optical & RD-ASCII coupling: |psi|^2 -> glyph density; arg(psi) -> stroke tilt + Azurite/Cinnabar dispersion

struct TdseUniform {
  grid_meta: vec4<u32>,       // (grid_size=256, step_index, flags, measure_seq)
  phys_params: vec4<f32>,     // (dt, hbar, mass, cell_area_dA)
  barrier_params: vec4<f32>,  // (wall_v0, epigraphy_v0, visual_gain, polarity)
  collapse_target: vec4<f32>, // (target_x, target_y, target_radius, collapse_sigma)
  born_random: vec4<f32>,     // (u_row, u_col, scale_weight, exposure)
  optics_size: vec4<u32>,     // (field_width=512, field_height=256, screen_cols=256, screen_rows=128)
  rd_params: vec4<f32>,       // (lambda_edge, lambda_rate, density_gamma, tilt_strength)
  reserved: vec4<f32>,
};

struct TdseCollapseState {
  x0: f32,
  y0: f32,
  region_prob: f32,
  total_norm: f32,
  inv_sqrt_norm: f32,
  nan_count: atomic<u32>,
  collapse_seq: u32,
  reserved: u32,
};

struct QuantizedCell {
  glyph_id: u32,
  angle_confidence: u32,
  fracture_seed: u32,
  cost: f32,
};

@group(0) @binding(0) var<uniform> uniforms: TdseUniform;
@group(0) @binding(1) var<storage, read_write> psi: array<vec2<f32>>;
@group(0) @binding(2) var<storage, read_write> potential_v: array<f32>;
@group(0) @binding(3) var<storage, read> vm_ram: array<u32>;
@group(0) @binding(4) var<storage, read_write> row_scratch: array<f32>;
@group(0) @binding(5) var<storage, read_write> collapse_state: TdseCollapseState;
@group(0) @binding(6) var tdse_field_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var tdse_field_in: texture_2d<f32>;
@group(0) @binding(8) var<storage, read_write> radiance_spectral: array<vec4<u32>>;
@group(0) @binding(9) var<storage, read_write> quantized: array<QuantizedCell>;
@group(0) @binding(10) var<storage, read> glyph_buckets: array<u32>;
@group(0) @binding(11) var<storage, read> glyph_fast: array<vec4<f32>>;

const N: u32 = 256u;
const HALF_N: u32 = 128u;
const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const DK: f32 = 6.28318530718 / 256.0;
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

fn df_add(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> {
  let s = a.x + b.x;
  let v = s - a.x;
  let e = (a.x - (s - v)) + (b.x - v);
  let t = (e + a.y) + b.y;
  let hi = s + t;
  let lo = t - (hi - s);
  return vec2<f32>(hi, lo);
}

fn df_mul_f32(a: f32, b: vec2<f32>) -> vec2<f32> {
  let p = a * b.x;
  let e = fma(a, b.x, -p);
  let t = fma(a, b.y, e);
  let hi = p + t;
  let lo = t - (hi - p);
  return vec2<f32>(hi, lo);
}

// FMA-compensated unitary phase rotor exp(i * angle) returning double-float (c_hi, c_lo, s_hi, s_lo).
// Eliminates asymmetric ULP shrinkage around |u|^2 = 1.0 even on approximate GPU SFU sin/cos units.
fn apply_unitary_phase(z: vec2<f32>, angle: f32) -> vec2<f32> {
  let c = cos(angle);
  let s = sin(angle);
  let cc = c * c;
  let cce = fma(c, c, -cc);
  let ss = s * s;
  let sse = fma(s, s, -ss);
  let sum = cc + ss;
  let v = sum - cc;
  let sum_e = (cc - (sum - v)) + (ss - v) + cce + sse;
  let err = (sum - 1.0) + sum_e;
  let u_re = vec2<f32>(c, -0.5 * err * c);
  let u_im = vec2<f32>(s, -0.5 * err * s);

  let m1 = df_mul_f32(z.x, u_re);
  let m2 = df_mul_f32(z.y, u_im);
  let re = df_add(m1, vec2<f32>(-m2.x, -m2.y));

  let m3 = df_mul_f32(z.x, u_im);
  let m4 = df_mul_f32(z.y, u_re);
  let im = df_add(m3, m4);
  return vec2<f32>(re.x + re.y, im.x + im.y);
}

fn read_ram_u16(addr: u32) -> u32 {
  let word = vm_ram[addr >> 1u];
  return (word >> ((addr & 1u) * 16u)) & 0xffffu;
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

fn in_collapse_region(x: u32, y: u32) -> bool {
  let r = uniforms.collapse_target.z;
  if (r >= 255.0) {
    return true;
  }
  let dx = f32(x) - uniforms.collapse_target.x;
  let dy = f32(y) - uniforms.collapse_target.y;
  return dx * dx + dy * dy <= r * r;
}

// ============================================================================
// Pass 0: Project Live TIANYUAN-16 Screen ASCII Architectural Walls -> V(x,y)
// Exact isotropic mapping: 256x128 8x16 cells -> 256x256 square quantum grid.
// ============================================================================
@compute @workgroup_size(8, 8)
fn tdse_potential_from_vm(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let vm_x = id.x;
  let vm_y = id.y >> 1u;
  let addr = (vm_y << 8u) | vm_x;
  let word = read_ram_u16(addr);

  var v = 0.0;
  if (addr >= 0x3000u && addr < 0x6000u) {
    let density = word & 0xffu;
    if (density >= 128u) {
      v = uniforms.barrier_params.x * (f32(density) / 255.0);
    }
  } else if (addr >= 0x6000u && addr < 0x7c00u && word > 0x20u && uniforms.barrier_params.y > 0.0) {
    v = uniforms.barrier_params.y;
  }
  potential_v[id.y * N + id.x] = v;
}

// ============================================================================
// Split-Step Operator A: Real-Space Half-Step Potential exp(-i V(x,y) dt / (2 hbar))
// ============================================================================
@compute @workgroup_size(8, 8)
fn tdse_half_potential(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let idx = id.y * N + id.x;
  let dt = uniforms.phys_params.x;
  let hbar = max(1e-4, uniforms.phys_params.y);
  let v = potential_v[idx];
  if (v == 0.0) {
    return;
  }
  let phase = -v * dt / (2.0 * hbar);
  psi[idx] = apply_unitary_phase(psi[idx], phase);
}

// ============================================================================
// Split-Step Operator B: Momentum-Space Full-Step Kinetic exp(-i hbar (kx^2 + ky^2) dt / (2m))
// Executed strictly between Forward 2D Stockham FFT and Inverse 2D Stockham FFT.
// ============================================================================
@compute @workgroup_size(8, 8)
fn tdse_kinetic_momentum(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let ikx = select(i32(id.x), i32(id.x) - 256, id.x >= HALF_N);
  let iky = select(i32(id.y), i32(id.y) - 256, id.y >= HALF_N);
  let kx = f32(ikx) * DK;
  let ky = f32(iky) * DK;
  let k2 = kx * kx + ky * ky;

  let dt = uniforms.phys_params.x;
  let hbar = uniforms.phys_params.y;
  let mass = max(1e-4, uniforms.phys_params.z);
  let phase = -hbar * k2 * dt / (2.0 * mass);

  let idx = id.y * N + id.x;
  psi[idx] = apply_unitary_phase(psi[idx], phase);
}

// ============================================================================
// Born-Rule Measurement Collapse Step 1: Marginal Row Probability Reduction
// ============================================================================
var<workgroup> wg_row_sum: array<f32, 128>;

@compute @workgroup_size(128, 1)
fn tdse_region_row_cdf(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let y = wg_id.x;
  let tid = lid.x;
  let row_base = y * N;

  var p0 = 0.0;
  if (in_collapse_region(tid, y)) {
    let z0 = psi[row_base + tid];
    if (!is_bad_f32(z0.x) && !is_bad_f32(z0.y)) {
      p0 = dot(z0, z0);
    }
  }
  var p1 = 0.0;
  let x1 = tid + HALF_N;
  if (in_collapse_region(x1, y)) {
    let z1 = psi[row_base + x1];
    if (!is_bad_f32(z1.x) && !is_bad_f32(z1.y)) {
      p1 = dot(z1, z1);
    }
  }
  wg_row_sum[tid] = p0 + p1;
  workgroupBarrier();

  for (var stride = 64u; stride > 0u; stride >>= 1u) {
    if (tid < stride) {
      wg_row_sum[tid] += wg_row_sum[tid + stride];
    }
    workgroupBarrier();
  }
  if (tid == 0u) {
    row_scratch[y] = wg_row_sum[0];
  }
}

// ============================================================================
// Born-Rule Measurement Collapse Step 2: Exact 2D Conditional Inverse-CDF Sampler
// Driven by deterministic PCG64 host uniforms (u_row, u_col) in [0, 1).
// ============================================================================
var<workgroup> wg_scan_a: array<f32, 256>;
var<workgroup> wg_scan_b: array<f32, 256>;
var<workgroup> wg_selected_y: u32;
var<workgroup> wg_region_mass: f32;

fn inclusive_scan_256(lane: u32) {
  // 8-step Hillis-Steele inclusive prefix sum across 256 elements (even count -> ends in wg_scan_a)
  for (var s = 0u; s < 8u; s++) {
    let offset = 1u << s;
    if ((s & 1u) == 0u) {
      let cur = wg_scan_a[lane];
      let add = select(0.0, wg_scan_a[lane - offset], lane >= offset);
      wg_scan_b[lane] = cur + add;
    } else {
      let cur = wg_scan_b[lane];
      let add = select(0.0, wg_scan_b[lane - offset], lane >= offset);
      wg_scan_a[lane] = cur + add;
    }
    workgroupBarrier();
  }
}

fn binary_search_cdf_256(threshold: f32) -> u32 {
  var lo = 0u;
  var hi = 255u;
  for (var step = 0u; step < 8u; step++) {
    let mid = (lo + hi) >> 1u;
    if (wg_scan_a[mid] < threshold) {
      lo = min(255u, mid + 1u);
    } else {
      hi = mid;
    }
  }
  return lo;
}

@compute @workgroup_size(256, 1)
fn tdse_born_sample_xy(@builtin(local_invocation_id) lid: vec3<u32>) {
  let lane = lid.x;

  // Stage A: Prefix sum of marginal row probabilities P(y)
  wg_scan_a[lane] = max(0.0, row_scratch[lane]);
  workgroupBarrier();
  inclusive_scan_256(lane);

  if (lane == 0u) {
    let total_r = wg_scan_a[255];
    wg_region_mass = total_r;
    if (total_r > 1e-18) {
      let u_row = clamp(uniforms.born_random.x, 0.0, 0.99999994);
      wg_selected_y = binary_search_cdf_256(u_row * total_r);
    } else {
      wg_selected_y = u32(clamp(round(uniforms.collapse_target.y), 0.0, 255.0));
    }
  }
  workgroupBarrier();

  // Stage B: Conditional CDF along selected row y0: P(x | y0)
  let y0 = wg_selected_y;
  var p_cell = 0.0;
  if (in_collapse_region(lane, y0)) {
    let z = psi[y0 * N + lane];
    if (!is_bad_f32(z.x) && !is_bad_f32(z.y)) {
      p_cell = dot(z, z);
    }
  }
  wg_scan_a[lane] = p_cell;
  workgroupBarrier();
  inclusive_scan_256(lane);

  if (lane == 0u) {
    let row_total = wg_scan_a[255];
    var x0 = u32(clamp(round(uniforms.collapse_target.x), 0.0, 255.0));
    if (wg_region_mass > 1e-18 && row_total > 1e-18) {
      let u_col = clamp(uniforms.born_random.y, 0.0, 0.99999994);
      x0 = binary_search_cdf_256(u_col * row_total);
    }
    collapse_state.x0 = f32(x0);
    collapse_state.y0 = f32(y0);
    collapse_state.region_prob = wg_region_mass * uniforms.phys_params.w;
    collapse_state.collapse_seq = uniforms.grid_meta.w;
  }
}

// ============================================================================
// Born-Rule Measurement Collapse Step 3: Narrow Gaussian Projection Operator
// Localizes wavefunction at sampled (x0, y0) to excite radially expanding de Broglie fringes.
// ============================================================================
@compute @workgroup_size(8, 8)
fn tdse_project_gaussian(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let x0 = collapse_state.x0;
  let y0 = collapse_state.y0;
  let sigma = max(1.25, uniforms.collapse_target.w);

  // Periodic minimum-image displacement
  var dx = f32(id.x) - x0;
  var dy = f32(id.y) - y0;
  if (dx > 128.0) { dx -= 256.0; }
  if (dx < -128.0) { dx += 256.0; }
  if (dy > 128.0) { dy -= 256.0; }
  if (dy < -128.0) { dy += 256.0; }

  let r2 = dx * dx + dy * dy;
  let g = exp(-0.5 * r2 / (sigma * sigma));
  let idx = id.y * N + id.x;

  // Read center phase to preserve coherence if target happened to sit near a nodal zero
  let cx = u32(clamp(round(x0), 0.0, 255.0));
  let cy = u32(clamp(round(y0), 0.0, 255.0));
  let z_center = psi[cy * N + cx];
  let c_norm = length(z_center);
  let ref_phase = select(vec2<f32>(1.0, 0.0), z_center / c_norm, c_norm > 1e-8);

  let z_old = psi[idx];
  let safe_old = select(vec2<f32>(0.0), z_old, !is_bad_f32(z_old.x) && !is_bad_f32(z_old.y));
  // Strict Gaussian Kraus projection onto localized position eigen-wavepacket
  psi[idx] = safe_old * g + ref_phase * (1e-4 * g);
}

// ============================================================================
// Two-Stage GPU Parallel Reduction: Exact Global Probability Norm & NaN Audit
// ============================================================================
var<workgroup> wg_norm: array<f32, 256>;
var<workgroup> wg_nans: array<u32, 256>;

@compute @workgroup_size(256, 1)
fn tdse_reduce_norm_stage1(
  @builtin(workgroup_id) wg_id: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let y = wg_id.x;
  let x = lid.x;
  let z = psi[y * N + x];
  let bad = is_bad_f32(z.x) || is_bad_f32(z.y);
  wg_norm[x] = select(dot(z, z), 0.0, bad);
  wg_nans[x] = select(0u, 1u, bad);
  workgroupBarrier();

  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (x < stride) {
      wg_norm[x] += wg_norm[x + stride];
      wg_nans[x] += wg_nans[x + stride];
    }
    workgroupBarrier();
  }
  if (x == 0u) {
    row_scratch[y] = wg_norm[0];
    row_scratch[N + y] = f32(wg_nans[0]);
  }
}

@compute @workgroup_size(256, 1)
fn tdse_reduce_norm_stage2(@builtin(local_invocation_id) lid: vec3<u32>) {
  let lane = lid.x;
  wg_norm[lane] = row_scratch[lane];
  wg_nans[lane] = u32(row_scratch[N + lane]);
  workgroupBarrier();

  for (var stride = 128u; stride > 0u; stride >>= 1u) {
    if (lane < stride) {
      wg_norm[lane] += wg_norm[lane + stride];
      wg_nans[lane] += wg_nans[lane + stride];
    }
    workgroupBarrier();
  }
  if (lane == 0u) {
    let total_norm = wg_norm[0] * uniforms.phys_params.w;
    let valid_norm = !is_bad_f32(total_norm) && total_norm > 1e-24;
    collapse_state.total_norm = total_norm;
    collapse_state.inv_sqrt_norm = select(1.0, inverseSqrt(total_norm), valid_norm);
    atomicStore(&collapse_state.nan_count, wg_nans[0]);
  }
}

@compute @workgroup_size(8, 8)
fn tdse_renormalize(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let idx = id.y * N + id.x;
  psi[idx] *= collapse_state.inv_sqrt_norm;
}

// ============================================================================
// Export 256x256 Quantum Field Texture: (|psi|^2, arg(psi), V(x,y), cos(arg))
// ============================================================================
@compute @workgroup_size(8, 8)
fn tdse_export_field(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= N || id.y >= N) {
    return;
  }
  let idx = id.y * N + id.x;
  let z = psi[idx];
  let bad = is_bad_f32(z.x) || is_bad_f32(z.y);
  let prob = select(dot(z, z), 0.0, bad);
  let phase = select(atan2(z.y, z.x), 0.0, bad || prob < 1e-20);
  let v = potential_v[idx];
  textureStore(tdse_field_out, vec2<i32>(id.xy), vec4<f32>(prob, phase, v, cos(phase)));
}

// ============================================================================
// Composite TDSE 8-Band Azurite / Cinnabar Phase Dispersion into OpticsPipeline
//   - |psi|^2 -> optical density / amplitude
//   - arg(psi) in [-pi, pi] -> Azurite (465nm) <-> Cinnabar (610nm) spectral dispersion
// ============================================================================
@compute @workgroup_size(16, 8)
fn composite_tdse_into_optics(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 512u || id.y >= 256u) {
    return;
  }
  let scale_w = clamp(uniforms.born_random.z, 0.0, 1.0);
  if (scale_w <= 1e-4) {
    return;
  }
  let qx = i32(id.x >> 1u);
  let qy = i32(id.y);
  let sample = textureLoad(tdse_field_in, vec2<i32>(qx, qy), 0);
  let prob = max(0.0, sample.r);
  let phase = sample.g;
  let barrier_v = sample.b;

  let gain = max(1.0, uniforms.barrier_params.z);
  let gamma = max(0.15, uniforms.rd_params.z);
  let polarity = clamp(uniforms.barrier_params.w, 0.0, 1.0);
  let amp = clamp(pow(prob * gain, gamma), 0.0, 1.0);

  // Micro-spectral dispersion: arg(psi) = +/-pi -> Azurite (CuCO3), arg(psi) = 0 -> Cinnabar (HgS)
  let u_disp = 0.5 + 0.5 * cos(phase);
  let v_quad = 0.5 + 0.5 * sin(phase);
  let disp0 = mix(AZURITE_0, CINNABAR_0, u_disp) + GOLD_0 * (0.14 * v_quad);
  let disp1 = mix(AZURITE_1, CINNABAR_1, u_disp) + GOLD_1 * (0.14 * v_quad);

  // Oriented phase-tilt micro-grating reinforces RD-ASCII slant alignment
  let tilt = 0.5 * phase;
  let perp = vec2<f32>(-sin(tilt), cos(tilt));
  let grating = 0.72 + 0.28 * cos(dot(vec2<f32>(f32(id.x), f32(id.y)), perp) * 1.45);

  let bg0 = mix(PAPER_0 * D65_0 * 0.90, INK_0 * D65_0 * 1.6, polarity);
  let bg1 = mix(PAPER_1 * D65_1 * 0.90, INK_1 * D65_1 * 1.6, polarity);
  let wave0 = disp0 * D65_0 * (0.35 + 1.85 * amp * grating);
  let wave1 = disp1 * D65_1 * (0.35 + 1.85 * amp * grating);

  var comp0 = mix(bg0, wave0, clamp(amp * 0.95, 0.0, 1.0));
  var comp1 = mix(bg1, wave1, clamp(amp * 0.95, 0.0, 1.0));

  // Architectural ASCII potential walls V(x,y) > 0 appear as crisp mineral ink barriers
  if (barrier_v > 0.05) {
    let w_alpha = clamp(barrier_v * 0.35, 0.0, 0.92);
    let wall0 = mix(INK_0 * D65_0 * 2.2, GOLD_0 * D65_0 * 0.65, polarity);
    let wall1 = mix(INK_1 * D65_1 * 2.2, GOLD_1 * D65_1 * 0.65, polarity);
    comp0 = mix(comp0, wall0, w_alpha);
    comp1 = mix(comp1, wall1, w_alpha);
  }

  let idx = id.y * 512u + id.x;
  let prev = radiance_spectral[idx];
  let prev0 = unpack_spectrum_lo(prev);
  let prev1 = unpack_spectrum_hi(prev);
  radiance_spectral[idx] = pack_spectrum(mix(prev0, comp0, scale_w), mix(prev1, comp1, scale_w));
}

// ============================================================================
// Direct Rate-Distortion ASCII Steering: |psi|^2 -> Density, arg(psi) -> Tilt Angle
// ============================================================================
@compute @workgroup_size(8, 8)
fn steer_tdse_rd_ascii(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= 256u || id.y >= 128u) {
    return;
  }
  let scale_w = clamp(uniforms.born_random.z, 0.0, 1.0);
  if (scale_w <= 0.15) {
    return;
  }
  let s0 = textureLoad(tdse_field_in, vec2<i32>(i32(id.x), i32(id.y * 2u)), 0);
  let s1 = textureLoad(tdse_field_in, vec2<i32>(i32(id.x), i32(id.y * 2u + 1u)), 0);
  let prob = 0.5 * (max(0.0, s0.r) + max(0.0, s1.r));
  let gain = max(1.0, uniforms.barrier_params.z);
  let gamma = max(0.15, uniforms.rd_params.z);
  let density = clamp(pow(prob * gain, gamma), 0.0, 1.0);
  if (density < 0.03) {
    return;
  }

  // Circular mean of complex phase arg(psi) across the 1x2 character cell
  let c_avg = cos(s0.g) * s0.r + cos(s1.g) * s1.r;
  let s_avg = sin(s0.g) * s0.r + sin(s1.g) * s1.r;
  let phase = atan2(s_avg, c_avg); // [-pi, pi]
  // Map full complex phase arg(psi) in [-pi, pi] bijectively to glyph stroke tilt in [-pi/2, pi/2]
  let tilt = 0.5 * phase * clamp(uniforms.rd_params.w, 0.25, 1.0);
  let ct = cos(tilt);
  let st = sin(tilt);
  let tensor = vec3<f32>(ct * ct, ct * st, st * st);

  // Higher |psi|^2 -> denser (darker in Yang / higher coverage) RD-ASCII character bucket
  let polarity = clamp(uniforms.barrier_params.w, 0.0, 1.0);
  let target_luma = mix(1.0 - density * 0.92, density * 0.92, polarity);
  let mb = u32(clamp(floor(target_luma * 16.0), 0.0, 15.0));
  let ab = u32((i32(round(tilt * 8.0 / PI)) % 8 + 8) % 8);
  let key = mb * 8u + ab;

  let pool_count = min(32u, glyph_buckets[SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE]);
  if (pool_count == 0u) {
    return;
  }
  let pool_base = SHELL_POOL_OFFSET + key * SHELL_POOL_STRIDE + 1u;

  let lambda_edge = uniforms.rd_params.x;
  let lambda_rate = uniforms.rd_params.y;
  var best_glyph = glyph_buckets[pool_base];
  var best_cost = 1e20;
  for (var i = 0u; i < pool_count; i++) {
    let g = glyph_buckets[pool_base + i];
    let tr = glyph_fast[(g << 3u) + 7u];
    let dt = tensor - tr.xyz;
    let cost = lambda_edge * dot(dt * dt, vec3<f32>(1.0, 2.0, 1.0)) + lambda_rate * tr.w;
    if (cost < best_cost) {
      best_cost = cost;
      best_glyph = g;
    }
  }

  let cell_idx = id.y * 256u + id.x;
  var q = quantized[cell_idx];
  q.glyph_id = best_glyph;
  let angle_q = u32(clamp(tilt / PI + 0.5, 0.0, 1.0) * 65535.0);
  let conf = u32(clamp(scale_w * density, 0.0, 1.0) * 255.0);
  q.angle_confidence = angle_q | (conf << 16u);
  q.cost = best_cost;
  quantized[cell_idx] = q;
}
