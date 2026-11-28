//! Pure Rust WASM SIMD128 2D FDTD Acoustic Solver & 《管子·地员》 Twelve-Lu Generator.
//!
//! Strictly zero DOM / Browser / Web API dependencies (`WebAssembly.Module.imports(mod).length == 0`).

pub mod fdtd_simd;
pub mod lu12;

use core::mem::MaybeUninit;
use core::sync::atomic::{AtomicBool, Ordering};
use fdtd_simd::FdtdAcousticGrid;
use tianyuan_shared_abi::acoustic::{FDTD_GRID_CELLS, FDTD_PHYSICS_RATE_HZ};

static mut GLOBAL_GRID: MaybeUninit<Box<FdtdAcousticGrid>> = MaybeUninit::uninit();
static INITIALIZED: AtomicBool = AtomicBool::new(false);

#[inline]
unsafe fn grid_mut() -> &'static mut FdtdAcousticGrid {
    if !INITIALIZED.load(Ordering::Acquire) {
        let grid = FdtdAcousticGrid::new(48_000.0);
        unsafe {
            let slot = &raw mut GLOBAL_GRID;
            (*slot).write(grid);
        }
        INITIALIZED.store(true, Ordering::Release);
    }
    unsafe {
        let slot = &raw mut GLOBAL_GRID;
        (*slot).assume_init_mut().as_mut()
    }
}

#[inline]
unsafe fn grid_ref() -> &'static FdtdAcousticGrid {
    unsafe { grid_mut() }
}

#[no_mangle]
pub extern "C" fn fdtd_init(output_sample_rate: f32) {
    unsafe {
        if !INITIALIZED.load(Ordering::Acquire) {
            let grid = FdtdAcousticGrid::new(output_sample_rate);
            let slot = &raw mut GLOBAL_GRID;
            (*slot).write(grid);
            INITIALIZED.store(true, Ordering::Release);
        } else {
            let g = grid_mut();
            g.set_output_sample_rate(output_sample_rate);
            g.clear_pressure();
        }
    }
}

#[no_mangle]
pub extern "C" fn fdtd_set_wave_c_q88(q88: u32) {
    unsafe { grid_mut().set_wave_c_q88(q88 as u16) };
}

#[no_mangle]
pub extern "C" fn fdtd_set_damping_q88(q88: u32) {
    unsafe { grid_mut().set_damping_q88(q88 as u16) };
}

#[no_mangle]
pub extern "C" fn fdtd_set_ears(lx: f32, ly: f32, rx: f32, ry: f32) {
    unsafe { grid_mut().set_ears(lx, ly, rx, ry) };
}

#[no_mangle]
pub extern "C" fn fdtd_set_master_gain(gain: f32) {
    if gain.is_finite() && gain >= 0.0 {
        unsafe { grid_mut().master_gain = gain.min(16.0) };
    }
}

#[no_mangle]
pub extern "C" fn fdtd_trigger_excitation(control: u32, position: u32, channel: u32) {
    unsafe {
        let g = grid_mut();
        g.excitations.trigger_packed(
            channel as usize,
            control as u16,
            position as u16,
            tianyuan_shared_abi::acoustic::FDTD_GRID_WIDTH,
            tianyuan_shared_abi::acoustic::FDTD_GRID_HEIGHT,
            tianyuan_shared_abi::acoustic::FDTD_PML_LAYERS,
            FDTD_PHYSICS_RATE_HZ,
        );
    }
}

#[no_mangle]
pub extern "C" fn fdtd_set_wall_cell(idx: u32, reflectance: f32) {
    unsafe { grid_mut().set_wall_cell(idx as usize, reflectance) };
}

#[no_mangle]
pub extern "C" fn fdtd_mark_walls_dirty() {
    unsafe { grid_mut().mark_walls_dirty() };
}

#[no_mangle]
pub extern "C" fn fdtd_clear_walls() {
    unsafe { grid_mut().clear_walls() };
}

#[no_mangle]
pub extern "C" fn fdtd_clear_pressure() {
    unsafe { grid_mut().clear_pressure() };
}

#[no_mangle]
pub extern "C" fn fdtd_render_block(frames: u32) {
    unsafe { grid_mut().render_block(frames as usize) };
}

#[no_mangle]
pub extern "C" fn fdtd_write_preview() {
    unsafe { grid_mut().write_downsampled_preview() };
}

#[no_mangle]
pub extern "C" fn fdtd_out_left_ptr() -> *const f32 {
    unsafe { grid_ref().out_left.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_out_right_ptr() -> *const f32 {
    unsafe { grid_ref().out_right.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_preview_ptr() -> *const f32 {
    unsafe { grid_ref().preview_field.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_wall_ptr() -> *mut f32 {
    unsafe { grid_mut().wall_reflectance.0.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_wall_len() -> u32 {
    FDTD_GRID_CELLS as u32
}

#[no_mangle]
pub extern "C" fn fdtd_lu12_freqs_ptr() -> *const f64 {
    unsafe { grid_ref().excitations.table.freqs_hz.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_effective_lambda() -> f32 {
    unsafe { grid_ref().lambda }
}

#[no_mangle]
pub extern "C" fn fdtd_damping_gamma() -> f32 {
    unsafe { grid_ref().damping_gamma }
}

#[no_mangle]
pub extern "C" fn fdtd_active_voices() -> u32 {
    unsafe { grid_ref().excitations.active_count() as u32 }
}

#[no_mangle]
pub extern "C" fn fdtd_rms_left() -> f32 {
    unsafe { grid_ref().last_rms_l }
}

#[no_mangle]
pub extern "C" fn fdtd_rms_right() -> f32 {
    unsafe { grid_ref().last_rms_r }
}

#[no_mangle]
pub extern "C" fn fdtd_peak_abs() -> f32 {
    unsafe { grid_ref().last_peak_abs }
}

#[no_mangle]
pub extern "C" fn fdtd_push_external_pcm(sample: f32, x: u32, y: u32) {
    unsafe { grid_mut().push_external_pcm_sample(sample, x as u16, y as u16) };
}

#[no_mangle]
pub extern "C" fn fdtd_step_once() {
    unsafe { grid_mut().step_physics() };
}

#[no_mangle]
pub extern "C" fn fdtd_set_coupled_edges(mask: u32) {
    unsafe { grid_mut().coupled_edges = (mask & 0x0f) as u8 };
}

#[no_mangle]
pub extern "C" fn fdtd_extract_edge(edge: u32) -> u32 {
    unsafe { grid_mut().extract_edge(edge) as u32 }
}

#[no_mangle]
pub extern "C" fn fdtd_inject_edge(edge: u32, len: u32, offset: i32) {
    unsafe { grid_mut().inject_edge(edge, len as usize, offset) };
}

#[no_mangle]
pub extern "C" fn fdtd_edge_out_p_ptr() -> *const f32 {
    unsafe { grid_ref().edge_out_p.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_edge_out_vn_ptr() -> *const f32 {
    unsafe { grid_ref().edge_out_vn.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_edge_in_p_ptr() -> *mut f32 {
    unsafe { grid_mut().edge_in_p.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_edge_in_vn_ptr() -> *mut f32 {
    unsafe { grid_mut().edge_in_vn.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_sample_bilinear(x: f32, y: f32) -> f32 {
    unsafe { grid_ref().sample_bilinear(x, y) }
}

/// Round 12 batched door/wall mask command. `kind`: 0 = door, 1 = wall.
/// Returns 1 when the sequence was accepted, 0 when stale/duplicate.
#[no_mangle]
pub extern "C" fn fdtd_apply_r12_mask(kind: u32, word_index: u32, bits: u32, seq: u32) -> u32 {
    let accepted =
        unsafe { grid_mut().apply_r12_mask_command(kind, word_index, bits as u16, seq as u16) };
    u32::from(accepted)
}

/// Full-resolution `p_curr` pointer (`FDTD_GRID_CELLS` f32 values).
#[no_mangle]
pub extern "C" fn fdtd_pressure_ptr() -> *const f32 {
    unsafe { grid_ref().p_curr.0.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_pressure_len() -> u32 {
    FDTD_GRID_CELLS as u32
}

/// Direct discrete-cell pressure probe.
#[no_mangle]
pub extern "C" fn fdtd_probe_cell(x: u32, y: u32) -> f32 {
    unsafe { grid_ref().probe_cell(x as usize, y as usize) }
}

/// Rebuild and expose the particle occupancy mask.
#[no_mangle]
pub extern "C" fn fdtd_write_occupancy(threshold: f32) {
    unsafe { grid_mut().write_occupancy(threshold) }
}

#[no_mangle]
pub extern "C" fn fdtd_occupancy_ptr() -> *const u8 {
    unsafe { grid_ref().occupancy.as_ptr() }
}

#[no_mangle]
pub extern "C" fn fdtd_r12_mask_sequence() -> u32 {
    unsafe { grid_ref().r12_mask_sequence as u32 }
}


#[cfg(test)]
mod physics_tests {
    use core::f64::consts::TAU;
    use std::time::Instant;

    use tianyuan_shared_abi::acoustic::{
        FDTD_CFL_MAX, FDTD_GRID_CELLS, FDTD_GRID_HEIGHT, FDTD_GRID_WIDTH, FDTD_PHYSICS_RATE_HZ,
        INST_BIANZHONG_CEGU, INST_BIANZHONG_ZHENGGU, INST_DIRAC_IMPULSE, INST_GUQIN_PLUCK,
    };

    use crate::fdtd_simd::FdtdAcousticGrid;
    use crate::lu12::{generate_lu12_table, generate_sanfen_sunyi_ratios, Lu12Table};

    /// Pure-Rust in-place Radix-2 Cooley-Tukey FFT for exact spectral modal verification.
    fn fft_magnitude(real_signal: &[f64]) -> Vec<f64> {
        let n = real_signal.len();
        assert!(n.is_power_of_two());
        let mut re = Vec::with_capacity(n);
        let mut im = vec![0.0_f64; n];
        for (i, &x) in real_signal.iter().enumerate() {
            // Hann window for sharp spectral peak separation.
            let w = 0.5 * (1.0 - (TAU * (i as f64) / ((n - 1) as f64)).cos());
            re.push(x * w);
        }

        // Bit-reversal permutation.
        let mut j = 0usize;
        for i in 1..n {
            let mut bit = n >> 1;
            while j & bit != 0 {
                j ^= bit;
                bit >>= 1;
            }
            j ^= bit;
            if i < j {
                re.swap(i, j);
                im.swap(i, j);
            }
        }

        let mut len = 2;
        while len <= n {
            let half = len >> 1;
            let ang = -TAU / (len as f64);
            let wlen_re = ang.cos();
            let wlen_im = ang.sin();
            for i in (0..n).step_by(len) {
                let mut w_re = 1.0_f64;
                let mut w_im = 0.0_f64;
                for k in 0..half {
                    let u_re = re[i + k];
                    let u_im = im[i + k];
                    let v_re = re[i + k + half] * w_re - im[i + k + half] * w_im;
                    let v_im = re[i + k + half] * w_im + im[i + k + half] * w_re;
                    re[i + k] = u_re + v_re;
                    im[i + k] = u_im + v_im;
                    re[i + k + half] = u_re - v_re;
                    im[i + k + half] = u_im - v_im;
                    let next_re = w_re * wlen_re - w_im * wlen_im;
                    w_im = w_re * wlen_im + w_im * wlen_re;
                    w_re = next_re;
                }
            }
            len <<= 1;
        }

        (0..=(n / 2))
            .map(|k| (re[k] * re[k] + im[k] * im[k]).sqrt())
            .collect()
    }

    fn parabolic_peak_hz(spectrum: &[f64], bin_hz: f64, f_min: f64, f_max: f64) -> f64 {
        let lo = ((f_min / bin_hz).floor() as usize).max(1);
        let hi = ((f_max / bin_hz).ceil() as usize).min(spectrum.len() - 2);
        let mut best_bin = lo;
        let mut best_val = -1.0_f64;
        for b in lo..=hi {
            if spectrum[b] > best_val {
                best_val = spectrum[b];
                best_bin = b;
            }
        }
        let y0 = spectrum[best_bin - 1];
        let y1 = spectrum[best_bin];
        let y2 = spectrum[best_bin + 1];
        let denom = y0 - 2.0 * y1 + y2;
        let delta = if denom.abs() > 1e-12 {
            0.5 * (y0 - y2) / denom
        } else {
            0.0
        };
        ((best_bin as f64) + delta.clamp(-0.5, 0.5)) * bin_hz
    }

    #[test]
    fn sanfen_sunyi_huangzhong_linzhong_ratio_is_exact_1_5() {
        let ratios = generate_sanfen_sunyi_ratios();
        assert!((ratios[0] - 1.0).abs() < 1e-12);
        assert!((ratios[7] - 1.5).abs() < 1e-12);

        let table = generate_lu12_table();
        assert!((table[0] - 261.6256).abs() < 1e-9);
        for oct in 0..5 {
            let huangzhong = table[oct * 12];
            let linzhong = table[oct * 12 + 7];
            let ratio = linzhong / huangzhong;
            assert!(
                (ratio - 1.5).abs() < 1e-6,
                "octave {oct}: linzhong/huangzhong = {ratio}"
            );
        }

        // Verify Guqin and Zeng Hou Yi Zhenggu/Cegu waveforms emit non-zero AC energy.
        let mut grid = FdtdAcousticGrid::new(48_000.0);
        grid.clear_walls();
        grid.set_ears(70.0, 40.0, 90.0, 40.0);
        for inst in [INST_GUQIN_PLUCK, INST_BIANZHONG_ZHENGGU, INST_BIANZHONG_CEGU] {
            grid.clear_pressure();
            grid.excitations.trigger_exact(0, inst, 0, 1, 3, 80, 40, FDTD_PHYSICS_RATE_HZ);
            let mut max_pcm = 0.0_f32;
            for _ in 0..24 {
                grid.render_block(128);
                max_pcm = max_pcm.max(grid.last_peak_abs);
            }
            assert!(max_pcm > 0.01, "instrument {inst} produced silent output");
        }
        let _ = Lu12Table::new();
    }

    #[test]
    fn resonant_cavity_40x30_matches_analytical_modes_within_2_percent() {
        let mut grid = FdtdAcousticGrid::new(48_000.0);
        grid.clear_walls();
        grid.set_damping_gamma(0.0);
        grid.set_lambda(0.5);

        // Construct sealed 40x30 rigid hard-wall cavity inside the 160x80 grid.
        // Interior fluid spans x in [60..99] (Lx=40), y in [25..54] (Ly=30).
        let x0 = 60usize;
        let y0 = 25usize;
        let lx = 40usize;
        let ly = 30usize;
        for x in (x0 - 1)..=(x0 + lx) {
            grid.set_wall_cell((y0 - 1) * FDTD_GRID_WIDTH + x, 1.0);
            grid.set_wall_cell((y0 + ly) * FDTD_GRID_WIDTH + x, 1.0);
        }
        for y in (y0 - 1)..=(y0 + ly) {
            grid.set_wall_cell(y * FDTD_GRID_WIDTH + (x0 - 1), 1.0);
            grid.set_wall_cell(y * FDTD_GRID_WIDTH + (x0 + lx), 1.0);
        }

        // Inject broadband Dirac impulse near corner (x0+1, y0+1) so all (m,n) modes excite cleanly.
        grid.excitations
            .trigger_exact(0, INST_DIRAC_IMPULSE, 0, 0, 3, (x0 + 1) as u16, (y0 + 1) as u16, FDTD_PHYSICS_RATE_HZ);

        // Record 8,192 physics steps at the opposite corner (x0+38, y0+28).
        const N: usize = 8192;
        let mut samples = Vec::with_capacity(N);
        for _ in 0..N {
            grid.step_physics();
            samples.push(grid.sample_bilinear((x0 + 38) as f32, (y0 + 28) as f32) as f64);
        }

        let spectrum = fft_magnitude(&samples);
        let bin_hz = (FDTD_PHYSICS_RATE_HZ as f64) / (N as f64);
        let c_grid = (grid.lambda as f64) * (FDTD_PHYSICS_RATE_HZ as f64);

        let expected = [
            (1usize, 0usize),
            (0usize, 1usize),
            (1usize, 1usize),
        ];
        for (m, n) in expected {
            let f_analytic =
                0.5 * c_grid * (((m as f64) / (lx as f64)).powi(2) + ((n as f64) / (ly as f64)).powi(2)).sqrt();
            let f_measured = parabolic_peak_hz(&spectrum, bin_hz, f_analytic - 15.0, f_analytic + 15.0);
            let rel_err = (f_measured - f_analytic).abs() / f_analytic;
            println!(
                "[modal ({m},{n})] analytic={f_analytic:.3} Hz, measured={f_measured:.3} Hz, err={:.4}%",
                rel_err * 100.0
            );
            assert!(
                rel_err < 0.02,
                "mode ({m},{n}) error {:.3}% exceeds 2.0%",
                rel_err * 100.0
            );
        }
    }

    #[test]
    fn carving_3_chars_in_closed_wall_increases_diffracted_energy_by_over_20_db() {
        // Vertical wall bisecting the domain at x = 80 (y = 0..79).
        // Source sits on the left at (64, 40); pickup sits on the right at (96, 40).
        let measure_partition = |wall_reflectance: f32, carve_aperture: bool| -> f64 {
            let mut grid = FdtdAcousticGrid::new(48_000.0);
            grid.clear_walls();
            grid.set_damping_gamma(2.0);
            grid.set_lambda(0.65);

            for y in 0..FDTD_GRID_HEIGHT {
                if carve_aperture && (39..=41).contains(&y) {
                    continue;
                }
                grid.set_wall_cell(y * FDTD_GRID_WIDTH + 80, wall_reflectance);
            }

            grid.excitations
                .trigger_exact(0, INST_GUQIN_PLUCK, 0, 1, 3, 64, 40, FDTD_PHYSICS_RATE_HZ);

            let mut energy = 0.0_f64;
            for _ in 0..2048 {
                grid.step_physics();
                let p = grid.sample_bilinear(96.0, 40.0) as f64;
                energy += p * p;
            }
            energy
        };

        // 1) Pure rigid Neumann wall (R = 1.0): zero transmission when closed, strong diffraction when 3 cells carved.
        let e_rigid_closed = measure_partition(1.0, false);
        let e_rigid_carved = measure_partition(1.0, true);
        assert_eq!(e_rigid_closed, 0.0, "closed rigid wall must block transmission");
        assert!(e_rigid_carved > 1e-2, "3-cell aperture must diffract acoustic energy");

        // 2) Heavy stone masonry wall (R = 0.998): finite residual transmission E1 > 0,
        // and carving 3 central characters increases diffracted energy E2 by > 20 dB.
        let e1 = measure_partition(0.998, false);
        let e2 = measure_partition(0.998, true);
        let gain_db = 10.0 * (e2 / e1).log10();
        println!("[diffraction] R=0.998 E1={e1:.6e}, E2={e2:.6e}, gain={gain_db:.2} dB (rigid E2={e_rigid_carved:.6e})");
        assert!(e1 > 0.0);
        assert!(
            gain_db > 20.0,
            "diffraction energy gain {gain_db:.2} dB must exceed 20 dB"
        );
    }

    #[test]
    fn cfl_clamping_survives_100k_steps_at_0xffff_without_nan_or_blowup() {
        let mut grid = FdtdAcousticGrid::new(48_000.0);
        grid.set_wave_c_q88(0xffff);
        assert!(
            (grid.lambda - FDTD_CFL_MAX).abs() < 1e-6,
            "expected clamped lambda={FDTD_CFL_MAX}, got {}",
            grid.lambda
        );
        // Set minimal damping and place a courtyard enclosure to stress-test reflections.
        grid.set_damping_q88(0);
        for x in 40..120 {
            grid.set_wall_cell(20 * FDTD_GRID_WIDTH + x, 1.0);
            grid.set_wall_cell(60 * FDTD_GRID_WIDTH + x, 1.0);
        }
        grid.excitations
            .trigger_exact(0, INST_BIANZHONG_ZHENGGU, 7, 2, 3, 60, 40, FDTD_PHYSICS_RATE_HZ);
        grid.excitations
            .trigger_exact(1, INST_BIANZHONG_CEGU, 4, 3, 3, 100, 40, FDTD_PHYSICS_RATE_HZ);

        for step in 0..100_000 {
            if step % 15_000 == 0 && step > 0 {
                grid.excitations
                    .trigger_exact(2, INST_GUQIN_PLUCK, (step % 12) as u8, 1, 3, 80, 40, FDTD_PHYSICS_RATE_HZ);
            }
            grid.step_physics();
        }

        for idx in 0..FDTD_GRID_CELLS {
            let p = grid.p_curr.0[idx];
            assert!(p.is_finite(), "cell {idx} became non-finite: {p}");
            assert!(
                p.abs() <= 10.0,
                "cell {idx} exceeded stability bound |p| <= 10.0: {p}"
            );
        }
    }

    #[test]
    fn pml_absorbs_outgoing_waves_with_low_reflection() {
        let mut grid = FdtdAcousticGrid::new(48_000.0);
        grid.clear_walls();
        grid.set_damping_gamma(0.0);
        grid.set_lambda(0.68);
        // Zero-mean AC Guqin harmonic excitation (avoids 2D unipolar DC wake)
        // in an open lossless grid: PML absorbs outgoing wave energy cleanly.
        grid.excitations
            .trigger_exact(0, INST_GUQIN_PLUCK, 0, 3, 3, 80, 40, FDTD_PHYSICS_RATE_HZ);

        let mut peak_energy = 0.0_f32;
        for _ in 0..800 {
            grid.step_physics();
            let e: f32 = grid.p_curr.0.iter().map(|v| v * v).sum();
            if e > peak_energy {
                peak_energy = e;
            }
        }
        // Let the source finish and all wavefronts exit through the 6-cell PML.
        for _ in 0..12_000 {
            grid.step_physics();
        }
        let residual: f32 = grid.p_curr.0.iter().map(|v| v * v).sum();
        let atten_ratio = residual / peak_energy.max(1e-12);
        println!("[pml] peak_energy={peak_energy:.6}, residual={residual:.6e}, ratio={atten_ratio:.6e}");
        assert!(peak_energy > 0.05);
        assert!(
            atten_ratio < 1e-3,
            "PML residual ratio too large: {atten_ratio}"
        );
    }

    #[test]
    fn simd_block_128_samples_under_1_8_ms_budget() {
        let mut grid = FdtdAcousticGrid::new(48_000.0);
        // Add courtyard walls so both open-row and wall-row code paths run.
        for x in 40..120 {
            grid.set_wall_cell(33 * FDTD_GRID_WIDTH + x, 1.0);
            grid.set_wall_cell(51 * FDTD_GRID_WIDTH + x, 1.0);
        }
        grid.excitations
            .trigger_exact(0, INST_GUQIN_PLUCK, 0, 1, 3, 60, 42, FDTD_PHYSICS_RATE_HZ);

        for _ in 0..16 {
            grid.render_block(128);
        }

        let mut samples = [f64::INFINITY; 64];
        for s in &mut samples {
            let start = Instant::now();
            grid.render_block(128);
            *s = start.elapsed().as_secs_f64() * 1000.0;
        }
        samples.sort_by(f64::total_cmp);
        let median = samples[samples.len() / 2];
        println!("[bench] native 128-sample FDTD block median={median:.4} ms, min={:.4} ms", samples[0]);
        assert!(
            median < 1.8,
            "128-sample FDTD block median {median:.4} ms exceeded 1.8 ms budget"
        );
    }
}
