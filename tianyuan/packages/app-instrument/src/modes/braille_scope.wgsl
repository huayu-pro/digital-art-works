// Round 08 GPU Character-Matrix Scientific Instrument HUD & 4-Scope Braille Rasterizer.
// Renders 4-edge Vernier calipers, 4 real-time 60 FPS Braille (U+2800..U+28FF) oscilloscopes,
// bare-metal memory/disassembly/register overlays, and Song-block terminal directly on GPU.

struct HudUniform {
  grid_size: vec4<u32>,      // (256, 128, mode: 1..4, scope2_mode: 0=auto|1=mpm|2=tdse)
  cursor_and_pc: vec4<u32>,  // (cursor_x, cursor_y, pc, frame_index)
  term_and_flags: vec4<u32>, // (term_anim_rows: 0..8, selected_bit, flags, bp_count)
  scale_and_w: vec4<f32>,    // (log10_scale, so4_w_slice, mpm_weight, tdse_weight)
  scope_layout: vec4<u32>,   // (scope_x0=221, scope_inner_w=32, reserved, reserved)
};

struct QuantizedCell {
  glyph_id: u32,
  angle_confidence: u32,
  fracture_seed: u32,
  cost: f32,
};

struct WearCell {
  wear: f32,
  fracture_seed: f32,
  padding: vec2<f32>,
};

struct ScopeState {
  entropy_hist: array<f32, 64>,
  rd_cost_hist: array<f32, 64>,
  pcm_norm: array<f32, 64>,
  spectrum_8: array<f32, 8>,
  spectrum_peak_8: array<f32, 8>,
  fft_8: array<f32, 8>,
  tdse_samples: array<vec2<f32>, 32>,
  mpm_stress: vec4<f32>,     // (stress_mag, shear_or_dmg, dir_x, dir_y)
  scalar_metrics: vec4<f32>, // (latest_H, latest_RD, pcm_rms, max_psi_amp)
  hist_head: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

// Pass A (hud_telemetry_reduce) bindings
@group(0) @binding(0) var<uniform> hud: HudUniform;
@group(0) @binding(1) var<storage, read> quantized_ro: array<QuantizedCell>;
@group(0) @binding(2) var<storage, read> radiance_spectral: array<vec4<u32>>;
@group(0) @binding(3) var mpm_field_tex: texture_2d<f32>;
@group(0) @binding(4) var mpm_material_tex: texture_2d<f32>;
@group(0) @binding(5) var<storage, read> tdse_psi: array<vec2<f32>>;
@group(0) @binding(6) var<storage, read> audio_pcm: array<f32>;
@group(0) @binding(7) var<storage, read_write> scope_state: ScopeState;

// Pass B (hud_compose_cells) bindings
@group(0) @binding(8) var<storage, read> scope_state_ro: ScopeState;
@group(0) @binding(9) var<storage, read> hud_cells: array<u32>;
@group(0) @binding(10) var<storage, read_write> quantized_rw: array<QuantizedCell>;
@group(0) @binding(11) var<storage, read_write> wear_rw: array<WearCell>;

const BRAILLE_BASE: u32 = 128u;
const SCREEN_W: u32 = 256u;
const SCREEN_H: u32 = 128u;
const FIELD_W: u32 = 512u;
const FIELD_H: u32 = 256u;
const SCOPE_X0: u32 = 221u;
const SCOPE_W: u32 = 32u;

var<workgroup> wg_hist: array<atomic<u32>, 64>;
var<workgroup> wg_ent: array<f32, 64>;
var<workgroup> wg_cost: array<f32, 64>;
var<workgroup> wg_spec: array<array<f32, 8>, 64>;
var<workgroup> wg_pcm: array<f32, 64>;
var<workgroup> wg_fft: array<f32, 64>;
var<workgroup> wg_psi_mag: array<f32, 64>;

fn unpack_band_energy(packed: vec4<u32>) -> array<f32, 8> {
  let b01 = unpack2x16float(packed.x);
  let b23 = unpack2x16float(packed.y);
  let b45 = unpack2x16float(packed.z);
  let b67 = unpack2x16float(packed.w);
  return array<f32, 8>(b01.x, b01.y, b23.x, b23.y, b45.x, b45.y, b67.x, b67.y);
}

@compute @workgroup_size(64, 1)
fn hud_telemetry_reduce(@builtin(local_invocation_id) lid: vec3<u32>) {
  let lane = lid.x;
  atomicStore(&wg_hist[lane], 0u);
  wg_cost[lane] = 0.0;
  wg_pcm[lane] = 0.0;
  wg_fft[lane] = 0.0;
  wg_psi_mag[lane] = 0.0;
  for (var b = 0u; b < 8u; b++) {
    wg_spec[lane][b] = 0.0;
  }
  workgroupBarrier();

  let cx = min(SCREEN_W - 1u, hud.cursor_and_pc.x);
  let cy = min(SCREEN_H - 1u, hud.cursor_and_pc.y);

  // 1. Local 16x16 neighborhood Shannon Entropy H(X) & Rate-Distortion cost J
  let win_x0 = clamp(i32(cx) - 8, 0, i32(SCREEN_W) - 16);
  let win_y0 = clamp(i32(cy) - 8, 0, i32(SCREEN_H) - 16);
  var local_cost = 0.0;
  for (var k = 0u; k < 4u; k++) {
    let idx_in_win = lane * 4u + k;
    let lx = idx_in_win & 15u;
    let ly = idx_in_win >> 4u;
    let cell_addr = u32(win_y0 + i32(ly)) * SCREEN_W + u32(win_x0 + i32(lx));
    let q = quantized_ro[cell_addr];
    let bin = (q.glyph_id * 2654435761u) >> 26u;
    atomicAdd(&wg_hist[bin & 63u], 1u);
    local_cost += clamp(q.cost, 0.0, 4.0);
  }
  wg_cost[lane] = local_cost;

  // 2. 8-band visible spectrum (380-730 nm) around cursor in 512x256 spectral field
  let fx0 = clamp(i32(cx * 2u) - 4, 0, i32(FIELD_W) - 8);
  let fy0 = clamp(i32(cy * 2u) - 4, 0, i32(FIELD_H) - 8);
  let sx_f = u32(fx0 + i32(lane & 7u));
  let sy_f = u32(fy0 + i32(lane >> 3u));
  let spec = unpack_band_energy(radiance_spectral[sy_f * FIELD_W + sx_f]);
  for (var b = 0u; b < 8u; b++) {
    wg_spec[lane][b] = max(0.0, spec[b]);
  }

  // 3. Raw FDTD PCM waveform peak & 8-band DFT energy across 128 samples
  let s_a = audio_pcm[lane * 2u];
  let s_b = audio_pcm[lane * 2u + 1u];
  wg_pcm[lane] = max(abs(s_a), abs(s_b));

  // 8 bands x 8 chunks of 16 samples = 64 threads
  let band_idx = lane >> 3u;
  let chunk_idx = lane & 7u;
  let k_bins = array<f32, 8>(1.0, 2.0, 4.0, 7.0, 12.0, 20.0, 32.0, 48.0);
  let freq_k = k_bins[band_idx];
  var re_acc = 0.0;
  var im_acc = 0.0;
  let base_n = chunk_idx * 16u;
  for (var i = 0u; i < 16u; i++) {
    let n = f32(base_n + i);
    let ang = 6.2831853 * freq_k * n / 128.0;
    let s = audio_pcm[base_n + i];
    re_acc += s * cos(ang);
    im_acc -= s * sin(ang);
  }
  wg_fft[lane] = sqrt(re_acc * re_acc + im_acc * im_acc) / 16.0;

  // 4. TDSE wavefunction amplitude in 8x8 patch around cursor
  let qx = clamp(i32(cx) - 4 + i32(lane & 7u), 0, 255);
  let qy = clamp(i32(cy * 2u) - 4 + i32(lane >> 3u), 0, 255);
  let psi_val = tdse_psi[u32(qy) * 256u + u32(qx)];
  wg_psi_mag[lane] = length(psi_val);
  workgroupBarrier();

  // Shannon entropy term on bin `lane`
  let cnt = f32(atomicLoad(&wg_hist[lane]));
  let p = cnt / 256.0;
  wg_ent[lane] = select(0.0, -p * log2(p), cnt > 0.0);
  workgroupBarrier();

  // Tree reductions over 64 lanes
  for (var stride = 32u; stride > 0u; stride >>= 1u) {
    if (lane < stride) {
      wg_ent[lane] += wg_ent[lane + stride];
      wg_cost[lane] += wg_cost[lane + stride];
      wg_pcm[lane] = max(wg_pcm[lane], wg_pcm[lane + stride]);
      wg_psi_mag[lane] = max(wg_psi_mag[lane], wg_psi_mag[lane + stride]);
      for (var b = 0u; b < 8u; b++) {
        wg_spec[lane][b] += wg_spec[lane + stride][b];
      }
    }
    workgroupBarrier();
  }

  // Write normalized PCM & TDSE phase samples across lanes 0..63
  let pcm_peak = max(0.015, wg_pcm[0]);
  scope_state.pcm_norm[lane] = clamp(0.5 * (s_a + s_b) / pcm_peak, -1.0, 1.0);
  if (lane < 32u) {
    let psi_scale = max(1e-4, wg_psi_mag[0]);
    let s_idx = lane * 2u;
    let p_x = clamp(i32(cx) - 4 + i32(s_idx & 7u), 0, 255);
    let p_y = clamp(i32(cy * 2u) - 4 + i32(s_idx >> 3u), 0, 255);
    scope_state.tdse_samples[lane] = tdse_psi[u32(p_y) * 256u + u32(p_x)] / psi_scale;
  }

  if (lane < 8u) {
    var fft_sum = 0.0;
    let f_base = lane * 8u;
    for (var c = 0u; c < 8u; c++) {
      fft_sum += wg_fft[f_base + c];
    }
    let prev_fft = scope_state.fft_8[lane];
    scope_state.fft_8[lane] = mix(prev_fft, clamp(fft_sum * 0.45, 0.0, 1.0), 0.45);

    let band_mean = wg_spec[0][lane] / 64.0;
    let prev_spec = scope_state.spectrum_8[lane];
    let smoothed = mix(prev_spec, band_mean, 0.35);
    scope_state.spectrum_8[lane] = smoothed;
    scope_state.spectrum_peak_8[lane] = max(smoothed, scope_state.spectrum_peak_8[lane] * 0.985);
  }

  if (lane == 0u) {
    let head = scope_state.hist_head & 63u;
    let entropy = wg_ent[0];
    let mean_rd = wg_cost[0] / 256.0;
    scope_state.entropy_hist[head] = entropy;
    scope_state.rd_cost_hist[head] = mean_rd;
    scope_state.hist_head = (head + 1u) & 63u;

    // Sample MLS-MPM Cauchy stress tensor & material shear at cursor
    let mx = clamp(i32(cx >> 1u), 0, 127);
    let my = clamp(i32(cy), 0, 127);
    let mf = textureLoad(mpm_field_tex, vec2<i32>(mx, my), 0);
    let mm = textureLoad(mpm_material_tex, vec2<i32>(mx, my), 0);
    scope_state.mpm_stress = vec4<f32>(mm.z, max(mm.y, mm.w), mf.z, mf.w);
    scope_state.scalar_metrics = vec4<f32>(entropy, mean_rd, pcm_peak, wg_psi_mag[0]);
  }
}

fn braille_bit(sx: u32, sy: u32) -> u32 {
  let row = sy & 3u;
  if ((sx & 1u) == 0u) {
    if (row == 0u) { return 0x01u; }
    if (row == 1u) { return 0x02u; }
    if (row == 2u) { return 0x04u; }
    return 0x40u;
  }
  if (row == 0u) { return 0x08u; }
  if (row == 1u) { return 0x10u; }
  if (row == 2u) { return 0x20u; }
  return 0x80u;
}

fn raster_scope1_entropy_rd(lx: u32, ly: u32) -> vec2<u32> {
  var mask = 0u;
  var style = 3u;
  let head = scope_state_ro.hist_head;
  for (var py = 0u; py < 4u; py++) {
    let sy = ly * 4u + py;
    for (var px = 0u; px < 2u; px++) {
      let sx = lx * 2u + px;
      let idx_prev = (head + select(0u, sx - 1u, sx > 0u)) & 63u;
      let idx_cur = (head + sx) & 63u;

      let h0 = clamp(scope_state_ro.entropy_hist[idx_prev] / 5.5, 0.0, 1.0);
      let h1 = clamp(scope_state_ro.entropy_hist[idx_cur] / 5.5, 0.0, 1.0);
      let yh0 = 33.0 - h0 * 30.0;
      let yh1 = 33.0 - h1 * 30.0;
      let hit_h = f32(sy) >= min(yh0, yh1) - 0.85 && f32(sy) <= max(yh0, yh1) + 0.85;

      let r0 = clamp(scope_state_ro.rd_cost_hist[idx_prev] / 1.25, 0.0, 1.0);
      let r1 = clamp(scope_state_ro.rd_cost_hist[idx_cur] / 1.25, 0.0, 1.0);
      let yr0 = 33.0 - r0 * 30.0;
      let yr1 = 33.0 - r1 * 30.0;
      let hit_r = f32(sy) >= min(yr0, yr1) - 0.75 && f32(sy) <= max(yr0, yr1) + 0.75;

      let hit_grid = (sy == 34u || sy == 17u) && ((sx & 3u) == 0u);
      if (hit_h || hit_r || hit_grid) {
        mask |= braille_bit(px, py);
        if (hit_h) {
          style = 4u;
        } else if (hit_r && style != 4u) {
          style = 5u;
        }
      }
    }
  }
  return vec2<u32>(BRAILLE_BASE + mask, style);
}

fn raster_scope2_stress_or_psi(lx: u32, ly: u32) -> vec2<u32> {
  var mask = 0u;
  var style = 3u;
  let show_tdse = (hud.grid_size.w == 2u) || (hud.grid_size.w == 0u && hud.scale_and_w.w >= hud.scale_and_w.z);
  let stress = scope_state_ro.mpm_stress;
  let d_len = length(stress.zw);
  let dir = select(vec2<f32>(1.0, 0.0), stress.zw / max(1e-5, d_len), d_len > 1e-4);
  let a = 6.5 + 10.5 * tanh(stress.x * 2.5);
  let b = max(2.8, a * (1.0 - 0.62 * clamp(stress.y, 0.0, 1.0)));

  for (var py = 0u; py < 4u; py++) {
    let sy = f32(ly * 4u + py);
    for (var px = 0u; px < 2u; px++) {
      let sx = f32(lx * 2u + px);
      let dx = sx - 31.5;
      let dy = sy - 17.5;
      let hit_axis = (abs(dx) < 0.55 && (u32(sy) % 3u == 0u)) || (abs(dy) < 0.55 && (u32(sx) % 3u == 0u));

      var hit_primary = false;
      var hit_secondary = false;
      if (!show_tdse) {
        let u = dx * dir.x + dy * dir.y;
        let v = -dx * dir.y + dy * dir.x;
        let ell = sqrt((u / a) * (u / a) + (v / b) * (v / b));
        hit_primary = abs(ell - 1.0) < 0.14;
        hit_secondary = abs(v) < 0.75 && abs(u) <= a;
      } else {
        let norm_x = dx / 15.0;
        let norm_y = dy / 15.0;
        let ring = abs(sqrt(norm_x * norm_x + norm_y * norm_y) - 1.0) < 0.08;
        hit_secondary = ring;
        for (var k = 0u; k < 32u; k++) {
          let z = scope_state_ro.tdse_samples[k];
          let zx = 31.5 + z.x * 14.5;
          let zy = 17.5 - z.y * 14.5;
          if (abs(sx - zx) <= 0.9 && abs(sy - zy) <= 0.9) {
            hit_primary = true;
          }
        }
      }

      if (hit_primary || hit_secondary || hit_axis) {
        mask |= braille_bit(px, py);
        if (hit_primary) {
          style = select(4u, 5u, show_tdse);
        } else if (hit_secondary && style == 3u) {
          style = 6u;
        }
      }
    }
  }
  return vec2<u32>(BRAILLE_BASE + mask, style);
}

fn raster_scope3_fdtd_audio(lx: u32, ly: u32) -> vec2<u32> {
  var mask = 0u;
  var style = 3u;
  for (var py = 0u; py < 4u; py++) {
    let sy = ly * 4u + py;
    for (var px = 0u; px < 2u; px++) {
      let sx = lx * 2u + px;
      if (sy <= 17u) {
        let s0 = scope_state_ro.pcm_norm[select(0u, sx - 1u, sx > 0u)];
        let s1 = scope_state_ro.pcm_norm[sx];
        let y0 = 8.5 - s0 * 7.5;
        let y1 = 8.5 - s1 * 7.5;
        let hit_wave = f32(sy) >= min(y0, y1) - 0.8 && f32(sy) <= max(y0, y1) + 0.8;
        let hit_mid = sy == 8u && ((sx & 3u) == 0u);
        if (hit_wave || hit_mid) {
          mask |= braille_bit(px, py);
          if (hit_wave) { style = 4u; }
        }
      } else if (sy == 18u) {
        if ((sx & 1u) == 0u) {
          mask |= braille_bit(px, py);
        }
      } else {
        let bar = sx >> 3u;
        let local_x = sx & 7u;
        if (local_x >= 1u && local_x <= 6u) {
          let level = clamp(scope_state_ro.fft_8[bar], 0.0, 1.0);
          let top_y = 35.0 - level * 15.0;
          if (f32(sy) >= top_y) {
            mask |= braille_bit(px, py);
            style = select(5u, 6u, f32(sy) < top_y + 1.5);
          }
        }
      }
    }
  }
  return vec2<u32>(BRAILLE_BASE + mask, style);
}

fn raster_scope4_spectral(lx: u32, ly: u32) -> vec2<u32> {
  var mask = 0u;
  var style = 3u;
  var max_band = 0.05;
  for (var b = 0u; b < 8u; b++) {
    max_band = max(max_band, scope_state_ro.spectrum_peak_8[b]);
  }
  let inv_max = 1.0 / max_band;

  for (var py = 0u; py < 4u; py++) {
    let sy = ly * 4u + py;
    for (var px = 0u; px < 2u; px++) {
      let sx = lx * 2u + px;
      let bar = sx >> 3u;
      let local_x = sx & 7u;
      if (local_x >= 1u && local_x <= 6u) {
        let val = clamp(scope_state_ro.spectrum_8[bar] * inv_max, 0.0, 1.0);
        let peak = clamp(scope_state_ro.spectrum_peak_8[bar] * inv_max, 0.0, 1.0);
        let top_y = 34.0 - val * 31.0;
        let peak_y = 34.0 - peak * 31.0;
        let in_bar = f32(sy) >= top_y && sy <= 34u;
        let is_peak = abs(f32(sy) - peak_y) < 0.75;
        if (in_bar || is_peak) {
          mask |= braille_bit(px, py);
          if (bar <= 2u) {
            style = 5u;
          } else if (bar <= 4u) {
            style = 6u;
          } else {
            style = 4u;
          }
        }
      } else if (sy == 35u) {
        mask |= braille_bit(px, py);
      }
    }
  }
  return vec2<u32>(BRAILLE_BASE + mask, style);
}

@compute @workgroup_size(8, 8)
fn hud_compose_cells(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= SCREEN_W || id.y >= SCREEN_H) {
    return;
  }
  let mode = hud.grid_size.z;
  if (mode == 1u) {
    return;
  }
  let cx = id.x;
  let cy = id.y;
  let addr = cy * SCREEN_W + cx;

  var out_glyph = 0xffffu;
  var out_style = 0u;

  if (mode == 2u && cx >= SCOPE_X0 && cx < SCOPE_X0 + SCOPE_W) {
    let lx = cx - SCOPE_X0;
    if (cy >= 3u && cy <= 11u) {
      let res = raster_scope1_entropy_rd(lx, cy - 3u);
      out_glyph = res.x;
      out_style = res.y;
    } else if (cy >= 14u && cy <= 22u) {
      let res = raster_scope2_stress_or_psi(lx, cy - 14u);
      out_glyph = res.x;
      out_style = res.y;
    } else if (cy >= 105u && cy <= 113u) {
      let res = raster_scope3_fdtd_audio(lx, cy - 105u);
      out_glyph = res.x;
      out_style = res.y;
    } else if (cy >= 116u && cy <= 124u) {
      let res = raster_scope4_spectral(lx, cy - 116u);
      out_glyph = res.x;
      out_style = res.y;
    }
  }

  let packed = hud_cells[addr];
  let cpu_glyph = packed & 0xffffu;
  let cpu_style = (packed >> 16u) & 0xffu;
  if (cpu_glyph != 0xffffu) {
    out_glyph = cpu_glyph;
  }
  if (cpu_style != 0u && cpu_style != 0xffu) {
    out_style = cpu_style;
  }

  if (out_glyph != 0xffffu) {
    var q = quantized_rw[addr];
    q.glyph_id = out_glyph;
    quantized_rw[addr] = q;
  }
  if (out_style != 0u) {
    var w = wear_rw[addr];
    w.wear = 0.0;
    w.padding = vec2<f32>(0.0, f32(out_style));
    wear_rw[addr] = w;
  }
}
