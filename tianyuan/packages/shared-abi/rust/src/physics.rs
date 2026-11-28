/// Round 12 extends zoom to 18 stops (`1e-9 .. 1.2e8`); the legacy `-6`/`+6`
/// targets stay valid inside the wider clamp.
pub const SCALE_LOG10_MIN: f32 = -9.0;
pub const SCALE_LOG10_MAX: f32 = 8.0791812;

pub const SCALE_LOG10_STOPS: [f32; 18] = [
    -9.0, -8.0, -7.0, -6.0, -5.0, -4.0, -3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0,
    7.0, 8.0791812,
];
pub const SCALE_LOG10_STOP_COUNT: usize = SCALE_LOG10_STOPS.len();

pub fn nearest_scale_stop_index(log10_scale: f32) -> usize {
    if !log10_scale.is_finite() {
        return 9;
    }
    let mut best = 0usize;
    let mut best_delta = f32::INFINITY;
    for (i, stop) in SCALE_LOG10_STOPS.iter().enumerate() {
        let delta = (stop - log10_scale).abs();
        if delta < best_delta {
            best_delta = delta;
            best = i;
        }
    }
    best
}
pub const SCALE_Z_NEAR: f32 = 1.0e-6;
pub const SCALE_Z_FAR: f32 = 1.0e6;
pub const SCALE_LOG_DEPTH_C: f32 = 1.0e6;

pub const SO4_SHAPE_TESSERACT: u32 = 0;
pub const SO4_SHAPE_CELL_24: u32 = 1;
pub const SO4_SHAPE_CLIFFORD_TORUS: u32 = 2;
pub const SO4_SHAPE_COMPOSITE: u32 = 3;

pub const SO4_UNIFORM_BYTES: u32 = 128;
pub const SCHWARZSCHILD_UNIFORM_BYTES: u32 = 144;
pub const STAR_GPU_RECORD_BYTES: u32 = 32;
pub const GEODESIC_PROBE_RESULT_BYTES: u32 = 16;
pub const SCALE_UNIFORM_BYTES: u32 = 64;

pub const SCHWARZSCHILD_RK4_STEPS: u32 = 64;
pub const SCHWARZSCHILD_CRITICAL_B_OVER_RS: f64 = 2.598_076_211_353_316; // 3 * sqrt(3) / 2

pub const STAR_BIN_RA_COUNT: usize = 64;
pub const STAR_BIN_DEC_COUNT: usize = 32;
pub const STAR_BIN_TOTAL: usize = STAR_BIN_RA_COUNT * STAR_BIN_DEC_COUNT;
pub const TWENTY_EIGHT_XIU_COUNT: usize = 28;
pub const MINIMUM_STAR_CATALOG_COUNT: usize = 280;

pub const TROPICAL_YEAR_DAYS: f64 = 365.24219;
pub const TROPICAL_YEAR_RESIDUAL: f64 = 0.24219;
pub const PRECESSION_PERIOD_YEARS: f64 = 25_772.0;

pub const HUANGJI_YUAN_YEARS: i64 = 129_600;
pub const HUANGJI_HUI_YEARS: i64 = 10_800;
pub const HUANGJI_YUN_YEARS: i64 = 360;
pub const HUANGJI_SHI_YEARS: i64 = 30;
pub const HUANGJI_EPOCH_YEAR: i64 = -67_016;

pub const GEODESIC_STATUS_ESCAPED: u32 = 0;
pub const GEODESIC_STATUS_CAPTURED: u32 = 1;
pub const GEODESIC_STATUS_PHOTON_RING: u32 = 2;

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct So4Uniform {
    pub viewport: [u32; 2],
    pub shape_id: u32,
    pub flags: u32,
    pub base_angles_lo: [f32; 4],
    pub base_angles_hi: [f32; 4],
    pub geom_params: [f32; 4],
    pub camera_pos: [f32; 4],
    pub camera_target: [f32; 4],
    pub log_depth_params: [f32; 4],
    pub material_params: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct SchwarzschildUniform {
    pub viewport: [u32; 2],
    pub star_count: u32,
    pub max_steps: u32,
    pub metric_params: [f32; 4],
    pub camera_forward: [f32; 4],
    pub camera_right: [f32; 4],
    pub camera_up: [f32; 4],
    pub bh_dir_and_dist: [f32; 4],
    pub sky_params: [f32; 4],
    pub grid_and_logdepth: [f32; 4],
    pub rk4_params: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct StarGpuRecord {
    pub dir_mag: [f32; 4],
    pub color_meta: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct GeodesicProbeResult {
    pub impact_b: f32,
    pub deflection_rad: f32,
    pub min_r_over_rs: f32,
    pub status: u32,
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct ScaleUniform {
    pub weights: [f32; 4],
    pub scale_params: [f32; 4],
    pub depth_params: [f32; 4],
    pub coupling_params: [f32; 4],
}

const _: [(); 128] = [(); core::mem::size_of::<So4Uniform>()];
const _: [(); 16] = [(); core::mem::align_of::<So4Uniform>()];
const _: [(); 144] = [(); core::mem::size_of::<SchwarzschildUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<SchwarzschildUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<StarGpuRecord>()];
const _: [(); 16] = [(); core::mem::align_of::<StarGpuRecord>()];
const _: [(); 16] = [(); core::mem::size_of::<GeodesicProbeResult>()];
const _: [(); 16] = [(); core::mem::align_of::<GeodesicProbeResult>()];
const _: [(); 64] = [(); core::mem::size_of::<ScaleUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<ScaleUniform>()];

// --- Round 06: Micro Continuum (MLS-MPM) & Planck Quantum (2D FFT TDSE) Binary ABI ---

pub const MPM_PARTICLE_COUNT: u32 = 131_072;
pub const MPM_GRID_SIZE: u32 = 128;
pub const MPM_GRID_CELLS: u32 = MPM_GRID_SIZE * MPM_GRID_SIZE;
pub const MPM_FIXED_SCALE: f32 = 65_536.0;
pub const MPM_MASS_STATS_SCALE: f32 = 4096.0;
pub const MPM_CFL_MAX: f32 = 0.45;
pub const MPM_BOUNDARY_MARGIN: f32 = 3.0;
pub const MPM_MATERIAL_INK: u32 = 0;
pub const MPM_MATERIAL_STONE: u32 = 1;

pub const MPM_PARTICLE_BYTES: u32 = 64;
pub const MPM_GRID_ATOMIC_BYTES: u32 = 32;
pub const MPM_GRID_CELL_BYTES: u32 = 32;
pub const MPM_UNIFORM_BYTES: u32 = 128;
pub const MPM_STATS_BYTES: u32 = 32;

pub const TDSE_GRID_SIZE: u32 = 256;
pub const TDSE_GRID_CELLS: u32 = TDSE_GRID_SIZE * TDSE_GRID_SIZE;
pub const TDSE_FFT_STAGES: u32 = 8;
pub const TDSE_FFT_AXIS_SCALE: f32 = 0.0625;
pub const TDSE_MASS_DEFAULT: f32 = 0.5;
pub const TDSE_HBAR_MIN: f32 = 0.03125;
pub const TDSE_HBAR_MAX: f32 = 4.0;
pub const TDSE_MAX_PHASE_RAD: f32 = 1.65;

pub const TDSE_UNIFORM_BYTES: u32 = 128;
pub const FFT_UNIFORM_BYTES: u32 = 32;
pub const TDSE_COLLAPSE_STATE_BYTES: u32 = 32;

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct MpmParticle {
    pub pos_vel: [f32; 4],
    pub c_mat: [f32; 4],
    pub f_mat: [f32; 4],
    pub mass: f32,
    pub vol0: f32,
    pub damage: f32,
    pub mat_id: u32,
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct MpmGridAtomic {
    pub mass_fp: i32,
    pub px_fp: i32,
    pub py_fp: i32,
    pub stress_dx_fp: i32,
    pub stress_dy_fp: i32,
    pub mat1_mass_fp: i32,
    pub damage_mass_fp: i32,
    pub ink_shear_fp: i32,
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct MpmGridCell {
    pub vel_mass: [f32; 4],
    pub stress_mat: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct MpmUniform {
    pub grid_particle: [u32; 4],
    pub time_gravity: [f32; 4],
    pub ink_params: [f32; 4],
    pub ink_cross: [f32; 4],
    pub stone_params: [f32; 4],
    pub fracture_params: [f32; 4],
    pub impulse_params: [f32; 4],
    pub bounds_scale: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct MpmStats {
    pub nan_count: u32,
    pub oob_count: u32,
    pub max_speed_fp: u32,
    pub active_count: u32,
    pub fractured_count: u32,
    pub particle_mass_fp: u32,
    pub grid_mass_fp: u32,
    pub ink_shear_max_fp: u32,
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct TdseUniform {
    pub grid_meta: [u32; 4],
    pub phys_params: [f32; 4],
    pub barrier_params: [f32; 4],
    pub collapse_target: [f32; 4],
    pub born_random: [f32; 4],
    pub optics_size: [u32; 4],
    pub rd_params: [f32; 4],
    pub reserved: [f32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct FftUniform {
    pub grid_size: u32,
    pub flags: u32,
    pub dir_sign: f32,
    pub inv_scale: f32,
    pub pad: [u32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct TdseCollapseState {
    pub x0: f32,
    pub y0: f32,
    pub region_prob: f32,
    pub total_norm: f32,
    pub inv_sqrt_norm: f32,
    pub nan_count: u32,
    pub collapse_seq: u32,
    pub reserved: u32,
}

const _: [(); 64] = [(); core::mem::size_of::<MpmParticle>()];
const _: [(); 16] = [(); core::mem::align_of::<MpmParticle>()];
const _: [(); 32] = [(); core::mem::size_of::<MpmGridAtomic>()];
const _: [(); 16] = [(); core::mem::align_of::<MpmGridAtomic>()];
const _: [(); 32] = [(); core::mem::size_of::<MpmGridCell>()];
const _: [(); 16] = [(); core::mem::align_of::<MpmGridCell>()];
const _: [(); 128] = [(); core::mem::size_of::<MpmUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<MpmUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<MpmStats>()];
const _: [(); 16] = [(); core::mem::align_of::<MpmStats>()];
const _: [(); 128] = [(); core::mem::size_of::<TdseUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<TdseUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<FftUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<FftUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<TdseCollapseState>()];
const _: [(); 16] = [(); core::mem::align_of::<TdseCollapseState>()];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn physics_uniform_offsets_match_ts_and_wgsl() {
        assert_eq!(core::mem::offset_of!(So4Uniform, viewport), 0);
        assert_eq!(core::mem::offset_of!(So4Uniform, shape_id), 8);
        assert_eq!(core::mem::offset_of!(So4Uniform, flags), 12);
        assert_eq!(core::mem::offset_of!(So4Uniform, base_angles_lo), 16);
        assert_eq!(core::mem::offset_of!(So4Uniform, base_angles_hi), 32);
        assert_eq!(core::mem::offset_of!(So4Uniform, geom_params), 48);
        assert_eq!(core::mem::offset_of!(So4Uniform, camera_pos), 64);
        assert_eq!(core::mem::offset_of!(So4Uniform, camera_target), 80);
        assert_eq!(core::mem::offset_of!(So4Uniform, log_depth_params), 96);
        assert_eq!(core::mem::offset_of!(So4Uniform, material_params), 112);

        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, viewport), 0);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, star_count), 8);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, max_steps), 12);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, metric_params), 16);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, camera_forward), 32);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, camera_right), 48);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, camera_up), 64);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, bh_dir_and_dist), 80);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, sky_params), 96);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, grid_and_logdepth), 112);
        assert_eq!(core::mem::offset_of!(SchwarzschildUniform, rk4_params), 128);

        assert_eq!(core::mem::offset_of!(StarGpuRecord, dir_mag), 0);
        assert_eq!(core::mem::offset_of!(StarGpuRecord, color_meta), 16);

        assert_eq!(core::mem::offset_of!(GeodesicProbeResult, impact_b), 0);
        assert_eq!(core::mem::offset_of!(GeodesicProbeResult, deflection_rad), 4);
        assert_eq!(core::mem::offset_of!(GeodesicProbeResult, min_r_over_rs), 8);
        assert_eq!(core::mem::offset_of!(GeodesicProbeResult, status), 12);

        assert_eq!(core::mem::offset_of!(ScaleUniform, weights), 0);
        assert_eq!(core::mem::offset_of!(ScaleUniform, scale_params), 16);
        assert_eq!(core::mem::offset_of!(ScaleUniform, depth_params), 32);
        assert_eq!(core::mem::offset_of!(ScaleUniform, coupling_params), 48);

        assert_eq!(core::mem::offset_of!(MpmParticle, pos_vel), 0);
        assert_eq!(core::mem::offset_of!(MpmParticle, c_mat), 16);
        assert_eq!(core::mem::offset_of!(MpmParticle, f_mat), 32);
        assert_eq!(core::mem::offset_of!(MpmParticle, mass), 48);
        assert_eq!(core::mem::offset_of!(MpmParticle, vol0), 52);
        assert_eq!(core::mem::offset_of!(MpmParticle, damage), 56);
        assert_eq!(core::mem::offset_of!(MpmParticle, mat_id), 60);

        assert_eq!(core::mem::offset_of!(MpmGridAtomic, mass_fp), 0);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, px_fp), 4);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, py_fp), 8);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, stress_dx_fp), 12);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, stress_dy_fp), 16);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, mat1_mass_fp), 20);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, damage_mass_fp), 24);
        assert_eq!(core::mem::offset_of!(MpmGridAtomic, ink_shear_fp), 28);

        assert_eq!(core::mem::offset_of!(MpmGridCell, vel_mass), 0);
        assert_eq!(core::mem::offset_of!(MpmGridCell, stress_mat), 16);

        assert_eq!(core::mem::offset_of!(MpmUniform, grid_particle), 0);
        assert_eq!(core::mem::offset_of!(MpmUniform, time_gravity), 16);
        assert_eq!(core::mem::offset_of!(MpmUniform, ink_params), 32);
        assert_eq!(core::mem::offset_of!(MpmUniform, ink_cross), 48);
        assert_eq!(core::mem::offset_of!(MpmUniform, stone_params), 64);
        assert_eq!(core::mem::offset_of!(MpmUniform, fracture_params), 80);
        assert_eq!(core::mem::offset_of!(MpmUniform, impulse_params), 96);
        assert_eq!(core::mem::offset_of!(MpmUniform, bounds_scale), 112);

        assert_eq!(core::mem::offset_of!(MpmStats, nan_count), 0);
        assert_eq!(core::mem::offset_of!(MpmStats, oob_count), 4);
        assert_eq!(core::mem::offset_of!(MpmStats, max_speed_fp), 8);
        assert_eq!(core::mem::offset_of!(MpmStats, active_count), 12);
        assert_eq!(core::mem::offset_of!(MpmStats, fractured_count), 16);
        assert_eq!(core::mem::offset_of!(MpmStats, particle_mass_fp), 20);
        assert_eq!(core::mem::offset_of!(MpmStats, grid_mass_fp), 24);
        assert_eq!(core::mem::offset_of!(MpmStats, ink_shear_max_fp), 28);

        assert_eq!(core::mem::offset_of!(TdseUniform, grid_meta), 0);
        assert_eq!(core::mem::offset_of!(TdseUniform, phys_params), 16);
        assert_eq!(core::mem::offset_of!(TdseUniform, barrier_params), 32);
        assert_eq!(core::mem::offset_of!(TdseUniform, collapse_target), 48);
        assert_eq!(core::mem::offset_of!(TdseUniform, born_random), 64);
        assert_eq!(core::mem::offset_of!(TdseUniform, optics_size), 80);
        assert_eq!(core::mem::offset_of!(TdseUniform, rd_params), 96);
        assert_eq!(core::mem::offset_of!(TdseUniform, reserved), 112);

        assert_eq!(core::mem::offset_of!(FftUniform, grid_size), 0);
        assert_eq!(core::mem::offset_of!(FftUniform, flags), 4);
        assert_eq!(core::mem::offset_of!(FftUniform, dir_sign), 8);
        assert_eq!(core::mem::offset_of!(FftUniform, inv_scale), 12);
        assert_eq!(core::mem::offset_of!(FftUniform, pad), 16);

        assert_eq!(core::mem::offset_of!(TdseCollapseState, x0), 0);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, y0), 4);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, region_prob), 8);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, total_norm), 12);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, inv_sqrt_norm), 16);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, nan_count), 20);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, collapse_seq), 24);
        assert_eq!(core::mem::offset_of!(TdseCollapseState, reserved), 28);
    }

    #[test]
    fn critical_impact_parameter_constant_matches_analytic() {
        let exact = 1.5 * 3.0_f64.sqrt();
        assert!((SCHWARZSCHILD_CRITICAL_B_OVER_RS - exact).abs() < 1e-14);
    }
}
