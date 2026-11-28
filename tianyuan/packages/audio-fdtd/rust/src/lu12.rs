//! 《管子·地员》三分损益十二律吕精确频率生成器与古琴/曾侯乙编钟激励脉冲发生器。
//!
//! Zero heap allocation in the real-time voice pool (`ExcitationPool`).

use core::f64::consts::TAU;
use tianyuan_shared_abi::acoustic::{
    INST_BIANZHONG_CEGU, INST_BIANZHONG_ZHENGGU, INST_DIRAC_IMPULSE, INST_GUQIN_PLUCK,
    LU12_BASE_FREQ_HZ, LU12_NOTES_PER_OCTAVE, LU12_OCTAVES, LU12_TABLE_LEN,
};
use tianyuan_shared_abi::prng::{TIANYUAN_SEED, Xoshiro256PlusPlus};

pub const MAX_EXCITATION_VOICES: usize = 16;

/// Canonical 12-lu names ordered chromatically from 黄钟 (index 0) to 应钟 (index 11).
pub const LU12_NAMES: [&str; LU12_NOTES_PER_OCTAVE] = [
    "黄钟",
    "大吕",
    "太簇",
    "夹钟",
    "姑洗",
    "仲吕",
    "蕤宾",
    "林钟",
    "夷则",
    "南吕",
    "无射",
    "应钟",
];

/// Generate the 12 frequency ratios in `[1.0, 2.0)` via Guanzi Sanfen Sunyi
/// (alternating `* 2/3` and `* 4/3` on pipe length, inverted to frequency,
/// octave-folded into `[1, 2)`, and sorted chromatically).
pub fn generate_sanfen_sunyi_ratios() -> [f64; LU12_NOTES_PER_OCTAVE] {
    let mut ratios = [1.0_f64; LU12_NOTES_PER_OCTAVE];
    let mut pipe_len = 1.0_f64;

    for step in 0..LU12_NOTES_PER_OCTAVE {
        if step > 0 {
            if step % 2 == 1 {
                pipe_len *= 2.0 / 3.0;
            } else {
                pipe_len *= 4.0 / 3.0;
            }
        }
        let mut freq_ratio = 1.0 / pipe_len;
        while freq_ratio >= 2.0 {
            freq_ratio *= 0.5;
        }
        while freq_ratio < 1.0 {
            freq_ratio *= 2.0;
        }
        ratios[step] = freq_ratio;
    }

    // Simple insertion sort (no std/alloc dependency required).
    for i in 1..LU12_NOTES_PER_OCTAVE {
        let key = ratios[i];
        let mut j = i;
        while j > 0 && ratios[j - 1] > key {
            ratios[j] = ratios[j - 1];
            j -= 1;
        }
        ratios[j] = key;
    }
    ratios
}

/// Generate the 5-octave 60-entry `f64` frequency table rooted at `F0 = 261.6256 Hz`.
pub fn generate_lu12_table() -> [f64; LU12_TABLE_LEN] {
    let base_ratios = generate_sanfen_sunyi_ratios();
    let mut table = [0.0_f64; LU12_TABLE_LEN];
    for oct in 0..LU12_OCTAVES {
        let oct_scale = (1_u32 << oct) as f64;
        for lu in 0..LU12_NOTES_PER_OCTAVE {
            table[oct * LU12_NOTES_PER_OCTAVE + lu] =
                LU12_BASE_FREQ_HZ * oct_scale * base_ratios[lu];
        }
    }
    table
}

/// Precomputed Sanfen Sunyi 60-note table (`Float64Array` view in WASM linear memory).
#[repr(C, align(64))]
pub struct Lu12Table {
    pub ratios: [f64; LU12_NOTES_PER_OCTAVE],
    pub freqs_hz: [f64; LU12_TABLE_LEN],
}

impl Default for Lu12Table {
    fn default() -> Self {
        Self::new()
    }
}

impl Lu12Table {
    pub fn new() -> Self {
        Self {
            ratios: generate_sanfen_sunyi_ratios(),
            freqs_hz: generate_lu12_table(),
        }
    }

    #[inline]
    pub fn frequency(&self, lu_index: u8, octave: u8) -> f64 {
        let lu = (lu_index as usize) % LU12_NOTES_PER_OCTAVE;
        let oct = (octave as usize).min(LU12_OCTAVES - 1);
        self.freqs_hz[oct * LU12_NOTES_PER_OCTAVE + lu]
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ExcitationVoice {
    pub active: bool,
    pub x: u16,
    pub y: u16,
    pub instrument: u8,
    pub lu_index: u8,
    pub freq_hz: f64,
    pub secondary_freq_hz: f64,
    pub velocity_gain: f32,
    pub sample_idx: u32,
    pub total_samples: u32,
    pub noise_seed: u32,
}

impl Default for ExcitationVoice {
    fn default() -> Self {
        Self {
            active: false,
            x: 0,
            y: 0,
            instrument: INST_GUQIN_PLUCK,
            lu_index: 0,
            freq_hz: LU12_BASE_FREQ_HZ,
            secondary_freq_hz: LU12_BASE_FREQ_HZ * 1.2,
            velocity_gain: 0.0,
            sample_idx: 0,
            total_samples: 0,
            noise_seed: 1,
        }
    }
}

/// Fixed-capacity 16-channel acoustic excitation pool mapped 1:1 to MMIO `0x2020..0x203F`.
pub struct ExcitationPool {
    pub table: Lu12Table,
    pub voices: [ExcitationVoice; MAX_EXCITATION_VOICES],
    rng: Xoshiro256PlusPlus,
}

impl Default for ExcitationPool {
    fn default() -> Self {
        Self::new()
    }
}

impl ExcitationPool {
    pub fn new() -> Self {
        Self {
            table: Lu12Table::new(),
            voices: [ExcitationVoice::default(); MAX_EXCITATION_VOICES],
            rng: Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED ^ 0x4c55_3132),
        }
    }

    pub fn clear(&mut self) {
        for v in &mut self.voices {
            v.active = false;
            v.sample_idx = 0;
        }
    }

    pub fn active_count(&self) -> usize {
        self.voices.iter().filter(|v| v.active).count()
    }

    /// Trigger an excitation from packed `0x2020..0x203F` MMIO words:
    /// `control = [inst:4b | lu_idx:6b | oct:3b | trigger:1b | vel:2b]`
    /// `position = [posY:8b | posX:8b]` (clamped into interior acoustic domain `[7..152] x [7..72]`).
    pub fn trigger_packed(
        &mut self,
        channel: usize,
        control: u16,
        position: u16,
        grid_width: usize,
        grid_height: usize,
        pml_layers: usize,
        physics_rate_hz: f32,
    ) {
        let trigger = (control >> 2) & 0x01;
        if trigger == 0 {
            return;
        }
        let slot = channel % MAX_EXCITATION_VOICES;
        let instrument = ((control >> 12) & 0x0f) as u8;
        let lu_raw = ((control >> 6) & 0x3f) as u8;
        let lu_index = lu_raw % (LU12_NOTES_PER_OCTAVE as u8);
        let octave = ((control >> 3) & 0x07) as u8;
        let vel_bits = control & 0x03;

        let raw_x = (position & 0x00ff) as usize;
        let raw_y = ((position >> 8) & 0x00ff) as usize;

        // Map 256x128 screen coordinates proportionally into interior FDTD grid if outside interior,
        // or accept direct grid coordinates when caller already targets FDTD bounds.
        let min_x = pml_layers + 1;
        let max_x = grid_width - pml_layers - 2;
        let min_y = pml_layers + 1;
        let max_y = grid_height - pml_layers - 2;

        let mapped_x = if raw_x >= grid_width {
            (raw_x * grid_width) / 256
        } else {
            raw_x
        };
        let mapped_y = if raw_y >= grid_height {
            (raw_y * grid_height) / 128
        } else {
            raw_y
        };
        let gx = mapped_x.clamp(min_x, max_x) as u16;
        let gy = mapped_y.clamp(min_y, max_y) as u16;

        let freq_hz = self.table.frequency(lu_index, octave);
        // Zeng Hou Yi bell "one bell, two tones": alternating minor third (6/5) and major third (5/4)
        let cegu_ratio = if lu_index % 2 == 0 { 6.0 / 5.0 } else { 5.0 / 4.0 };
        let secondary_freq_hz = freq_hz * cegu_ratio;
        let velocity_gain = 0.35 + 0.22 * (vel_bits as f32);

        let total_samples = match instrument {
            INST_DIRAC_IMPULSE => 1,
            INST_GUQIN_PLUCK => (physics_rate_hz * 0.42) as u32,
            INST_BIANZHONG_ZHENGGU | INST_BIANZHONG_CEGU => (physics_rate_hz * 0.55) as u32,
            _ => (physics_rate_hz * 0.35) as u32,
        };

        self.voices[slot] = ExcitationVoice {
            active: true,
            x: gx,
            y: gy,
            instrument,
            lu_index,
            freq_hz,
            secondary_freq_hz,
            velocity_gain,
            sample_idx: 0,
            total_samples,
            noise_seed: self.rng.next_u32() | 1,
        };
    }

    /// Trigger at exact FDTD grid coordinates `(gx, gy)` (used by physical cavity tests and direct API).
    #[allow(clippy::too_many_arguments)]
    pub fn trigger_exact(
        &mut self,
        channel: usize,
        instrument: u8,
        lu_index: u8,
        octave: u8,
        velocity: u8,
        gx: u16,
        gy: u16,
        physics_rate_hz: f32,
    ) {
        let slot = channel % MAX_EXCITATION_VOICES;
        let lu = lu_index % (LU12_NOTES_PER_OCTAVE as u8);
        let freq_hz = self.table.frequency(lu, octave);
        let cegu_ratio = if lu % 2 == 0 { 6.0 / 5.0 } else { 5.0 / 4.0 };
        let secondary_freq_hz = freq_hz * cegu_ratio;
        let velocity_gain = 0.35 + 0.22 * ((velocity & 0x03) as f32);

        let total_samples = match instrument {
            INST_DIRAC_IMPULSE => 1,
            INST_GUQIN_PLUCK => (physics_rate_hz * 0.42) as u32,
            INST_BIANZHONG_ZHENGGU | INST_BIANZHONG_CEGU => (physics_rate_hz * 0.55) as u32,
            _ => (physics_rate_hz * 0.35) as u32,
        };

        self.voices[slot] = ExcitationVoice {
            active: true,
            x: gx,
            y: gy,
            instrument,
            lu_index: lu,
            freq_hz,
            secondary_freq_hz,
            velocity_gain,
            sample_idx: 0,
            total_samples,
            noise_seed: self.rng.next_u32() | 1,
        };
    }

    /// Sample and advance all active voices for one physics step, accumulating
    /// `dt^2 * S` source terms directly into `p_next`.
    #[inline]
    pub fn inject_step(&mut self, p_next: &mut [f32], grid_width: usize, physics_rate_hz: f32) {
        let dt = 1.0_f64 / (physics_rate_hz as f64);
        for voice in &mut self.voices {
            if !voice.active {
                continue;
            }
            let idx = (voice.y as usize) * grid_width + (voice.x as usize);
            let sample = evaluate_voice_sample(voice, dt);
            if idx < p_next.len() {
                p_next[idx] += sample;
            }
            voice.sample_idx += 1;
            if voice.sample_idx >= voice.total_samples {
                voice.active = false;
            }
        }
    }
}

#[inline]
fn deterministic_silk_noise(seed: u32, step: u32) -> f64 {
    let mut x = seed.wrapping_add(step.wrapping_mul(0x9e37_79b9));
    x ^= x >> 16;
    x = x.wrapping_mul(0x21f0_aaad);
    x ^= x >> 15;
    x = x.wrapping_mul(0x735a_2d97);
    x ^= x >> 15;
    ((x as i32) as f64) / (i32::MAX as f64)
}

#[inline]
pub fn evaluate_voice_sample(voice: &ExcitationVoice, dt: f64) -> f32 {
    let n = voice.sample_idx;
    let t = (n as f64) * dt;
    let gain = voice.velocity_gain as f64;

    match voice.instrument {
        INST_DIRAC_IMPULSE => {
            if n == 0 {
                (gain * 2.4) as f32
            } else {
                0.0
            }
        }
        INST_GUQIN_PLUCK => {
            // Silk-string pluck: 3 ms attack transient + 6 decaying harmonic partials
            // with slight string stiffness dispersion (`B * k^2`).
            let atk_s = 0.0025;
            let env_atk = if t < atk_s {
                0.5 * (1.0 - (core::f64::consts::PI * t / atk_s).cos())
            } else {
                1.0
            };
            let pluck_burst = if t < 0.004 {
                0.28 * (1.0 - t / 0.004) * deterministic_silk_noise(voice.noise_seed, n)
            } else {
                0.0
            };
            let mut sum = 0.0_f64;
            let w0 = TAU * voice.freq_hz;
            for k in 1..=6 {
                let kf = k as f64;
                let stiffness = (1.0 + 0.00018 * kf * kf).sqrt();
                let amp = (kf * core::f64::consts::PI / 7.0).sin() / kf.powf(1.15);
                let decay = (-t * (4.5 + 3.8 * kf)).exp();
                sum += amp * decay * (w0 * kf * stiffness * t).sin();
            }
            (gain * 0.85 * env_atk * (sum + pluck_burst)) as f32
        }
        INST_BIANZHONG_ZHENGGU => {
            // Zeng Hou Yi Zhenggu (center strike): strong fundamental f0, subtle
            // sympathetic Cegu coupling, and bronze bell overtones (2.0, 2.756, 4.07).
            let mallet = if t < 0.0012 {
                0.35 * (1.0 - t / 0.0012) * (TAU * voice.freq_hz * 3.1 * t).cos()
            } else {
                0.0
            };
            let w0 = TAU * voice.freq_hz;
            let w1 = TAU * voice.secondary_freq_hz;
            let mode_zheng = 1.00 * (-t * 4.2).exp() * (w0 * t).sin();
            let mode_ce_symp = 0.18 * (-t * 6.0).exp() * (w1 * t).sin();
            let overtone2 = 0.36 * (-t * 7.8).exp() * (w0 * 2.0 * t).sin();
            let overtone3 = 0.19 * (-t * 12.5).exp() * (w0 * 2.756 * t).sin();
            let overtone4 = 0.09 * (-t * 19.0).exp() * (w0 * 4.07 * t).sin();
            (gain * 0.72 * (mode_zheng + mode_ce_symp + overtone2 + overtone3 + overtone4 + mallet))
                as f32
        }
        INST_BIANZHONG_CEGU => {
            // Zeng Hou Yi Cegu (side strike): dominant secondary interval mode,
            // soft Zhenggu undertone, and brighter bronze partials (2.0, 2.91, 4.32).
            let mallet = if t < 0.0010 {
                0.42 * (1.0 - t / 0.0010) * (TAU * voice.secondary_freq_hz * 2.8 * t).cos()
            } else {
                0.0
            };
            let w0 = TAU * voice.freq_hz;
            let w1 = TAU * voice.secondary_freq_hz;
            let mode_ce = 0.96 * (-t * 4.8).exp() * (w1 * t).sin();
            let mode_zheng_symp = 0.14 * (-t * 5.2).exp() * (w0 * t).sin();
            let overtone2 = 0.40 * (-t * 8.5).exp() * (w1 * 2.0 * t).sin();
            let overtone3 = 0.22 * (-t * 14.0).exp() * (w1 * 2.91 * t).sin();
            let overtone4 = 0.11 * (-t * 21.0).exp() * (w1 * 4.32 * t).sin();
            (gain * 0.72 * (mode_ce + mode_zheng_symp + overtone2 + overtone3 + overtone4 + mallet))
                as f32
        }
        _ => {
            let decay = (-t * 14.0).exp();
            (gain * 0.65 * decay * (TAU * voice.freq_hz * t).sin()) as f32
        }
    }
}
