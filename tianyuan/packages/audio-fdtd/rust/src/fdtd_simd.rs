//! 160x80 2D FDTD Damped Acoustic Wave PDE Solver with 6-cell Exponential PML,
//! Exact Neumann Rigid Wall Boundaries, WASM SIMD128 (`f32x4`) Evolution,
//! Bilinear Binaural Sampling, 4th-Order Catmull-Rom Upsampling, 20 Hz DC-Blocker,
//! and `tanh` Soft Limiter.

use tianyuan_shared_abi::acoustic::{
    r12_door_bit_to_cell, r12_wall_bit_to_cell, FDTD_CFL_MAX,
    FDTD_EDGE_BOTTOM, FDTD_EDGE_LEFT, FDTD_EDGE_MAX_LEN, FDTD_EDGE_RIGHT, FDTD_EDGE_TOP,
    FDTD_GRID_CELLS, FDTD_GRID_HEIGHT, FDTD_GRID_WIDTH, FDTD_INTERIOR_X_MAX,
    FDTD_INTERIOR_X_MIN, FDTD_INTERIOR_Y_MAX, FDTD_INTERIOR_Y_MIN, FDTD_MIC_RING_SAMPLES,
    FDTD_PHYSICS_RATE_HZ, FDTD_PML_LAYERS, FDTD_PREVIEW_CELLS, FDTD_PREVIEW_HEIGHT,
    FDTD_PREVIEW_WIDTH, R12_DOOR_COL_COUNT, R12_WALL_BITS_PER_WORD, R12_WALL_CELL_COUNT,
};

use crate::lu12::ExcitationPool;

#[repr(C, align(64))]
#[derive(Clone)]
pub struct AlignedPlane(pub [f32; FDTD_GRID_CELLS]);

impl Default for AlignedPlane {
    fn default() -> Self {
        Self([0.0_f32; FDTD_GRID_CELLS])
    }
}

#[repr(C, align(64))]
pub struct FdtdAcousticGrid {
    // Three-layer circular pressure planes (64-byte aligned, rotated by swap).
    pub p_prev: AlignedPlane,
    pub p_curr: AlignedPlane,
    pub p_next: AlignedPlane,

    // Real-time architectural reflectance mask [0.0..1.0], synced from 0x3000..0x5FFF.
    pub wall_reflectance: AlignedPlane,

    // Precomputed 6-cell exponential PML profile (constant after construction).
    pml_alpha: AlignedPlane,

    // Precomputed PDE stencil planes (rebuilt only when wall_reflectance or MMIO changes).
    k_center: AlignedPlane,
    k_prev: AlignedPlane,
    k_open: AlignedPlane,
    k_right: AlignedPlane,
    k_left: AlignedPlane,
    k_down: AlignedPlane,
    k_up: AlignedPlane,
    row_has_wall: [u8; FDTD_GRID_HEIGHT],

    // 2x2 downsampled 80x40 preview buffer for 60 Hz GPU/Canvas visualization.
    pub preview_field: [f32; FDTD_PREVIEW_CELLS],

    // Round 12: cells owned by the door/wall mask ABI. Legacy full-wall sync
    // must never re-seal a door once a mask has claimed the cell.
    r12_mask_owned: [u8; FDTD_GRID_CELLS],
    pub r12_mask_sequence: u16,
    // Round 12 particle occupancy mask derived from |pressure| (0 or 1 per cell).
    pub occupancy: [u8; FDTD_GRID_CELLS],

    // Pre-allocated output PCM block buffers (256 frames max per AudioWorklet block).
    pub out_left: [f32; 256],
    pub out_right: [f32; 256],

    // Excitation pool (16 channels).
    pub excitations: ExcitationPool,

    // External real-time PCM source ring (24 kHz S(x,y,t) from microphone).
    ext_source_ring: [f32; FDTD_MIC_RING_SAMPLES],
    ext_source_head: usize,
    ext_source_tail: usize,
    pub ext_source_x: u16,
    pub ext_source_y: u16,
    pub coupled_edges: u8,

    // Pre-allocated boundary exchange staging buffers for JS/WASM zero-copy access.
    pub edge_out_p: [f32; FDTD_EDGE_MAX_LEN],
    pub edge_out_vn: [f32; FDTD_EDGE_MAX_LEN],
    pub edge_in_p: [f32; FDTD_EDGE_MAX_LEN],
    pub edge_in_vn: [f32; FDTD_EDGE_MAX_LEN],

    // Physical parameters.
    pub lambda: f32,
    pub damping_gamma: f32,
    pub physics_rate_hz: f32,
    pub output_sample_rate: f32,
    pub master_gain: f32,
    pub ear_lx: f32,
    pub ear_ly: f32,
    pub ear_rx: f32,
    pub ear_ry: f32,

    // Catmull-Rom 4-tap upsampler state (24 kHz physics -> hardware sample rate).
    hist_l: [f32; 4],
    hist_r: [f32; 4],
    resample_phase: f64,

    // 20 Hz first-order DC-blocker high-pass filter state.
    dc_r: f32,
    dc_g: f32,
    dc_x_prev_l: f32,
    dc_y_prev_l: f32,
    dc_x_prev_r: f32,
    dc_y_prev_r: f32,

    // Telemetry scalars updated per block.
    pub last_rms_l: f32,
    pub last_rms_r: f32,
    pub last_peak_abs: f32,
    pub step_count: u64,

    coeffs_dirty: bool,
}

impl FdtdAcousticGrid {
    /// Allocate and initialize `FdtdAcousticGrid` directly on the heap without
    /// placing the 600+ KB struct on the WASM shadow stack.
    pub fn new(output_sample_rate: f32) -> Box<Self> {
        let layout = std::alloc::Layout::new::<Self>();
        let raw = unsafe { std::alloc::alloc_zeroed(layout) as *mut Self };
        if raw.is_null() {
            std::alloc::handle_alloc_error(layout);
        }
        let mut grid = unsafe { Box::from_raw(raw) };
        grid.init_in_place(output_sample_rate);
        grid
    }

    pub fn init_in_place(&mut self, output_sample_rate: f32) {
        self.p_prev.0.fill(0.0);
        self.p_curr.0.fill(0.0);
        self.p_next.0.fill(0.0);
        self.wall_reflectance.0.fill(0.0);
        self.preview_field.fill(0.0);
        self.r12_mask_owned.fill(0);
        self.r12_mask_sequence = 0;
        self.occupancy.fill(0);
        self.out_left.fill(0.0);
        self.out_right.fill(0.0);
        self.excitations = ExcitationPool::new();

        let layers = FDTD_PML_LAYERS as f32;
        let kappa = 3.5_f32;
        let sigma_max = 0.72_f32;
        let denom = kappa.exp() - 1.0;

        for y in 0..FDTD_GRID_HEIGHT {
            let dy = if y < FDTD_PML_LAYERS {
                (FDTD_PML_LAYERS - y) as f32 / layers
            } else if y >= FDTD_GRID_HEIGHT - FDTD_PML_LAYERS {
                (y - (FDTD_GRID_HEIGHT - FDTD_PML_LAYERS - 1)) as f32 / layers
            } else {
                0.0
            };
            for x in 0..FDTD_GRID_WIDTH {
                let dx = if x < FDTD_PML_LAYERS {
                    (FDTD_PML_LAYERS - x) as f32 / layers
                } else if x >= FDTD_GRID_WIDTH - FDTD_PML_LAYERS {
                    (x - (FDTD_GRID_WIDTH - FDTD_PML_LAYERS - 1)) as f32 / layers
                } else {
                    0.0
                };
                let s = dx.max(dy);
                let alpha = if s > 0.0 {
                    sigma_max * ((kappa * s).exp() - 1.0) / denom
                } else {
                    0.0
                };
                self.pml_alpha.0[y * FDTD_GRID_WIDTH + x] = alpha;
            }
        }

        let safe_sr = if output_sample_rate.is_finite() && output_sample_rate >= 8_000.0 {
            output_sample_rate
        } else {
            48_000.0
        };
        let (dc_r, dc_g) = compute_dc_blocker_coeffs(20.0, safe_sr);

        self.lambda = 0.6875; // matches boot_kernel.asm 0x00B0 (176 / 256)
        self.damping_gamma = (12.0 / 256.0) * 200.0;
        self.physics_rate_hz = FDTD_PHYSICS_RATE_HZ;
        self.output_sample_rate = safe_sr;
        self.master_gain = 1.0;
        self.ear_lx = 68.0;
        self.ear_ly = 40.0;
        self.ear_rx = 92.0;
        self.ear_ry = 40.0;
        self.hist_l = [0.0; 4];
        self.hist_r = [0.0; 4];
        self.resample_phase = 0.0;
        self.dc_r = dc_r;
        self.dc_g = dc_g;
        self.dc_x_prev_l = 0.0;
        self.dc_y_prev_l = 0.0;
        self.dc_x_prev_r = 0.0;
        self.dc_y_prev_r = 0.0;
        self.last_rms_l = 0.0;
        self.last_rms_r = 0.0;
        self.last_peak_abs = 0.0;
        self.step_count = 0;
        self.ext_source_ring.fill(0.0);
        self.ext_source_head = 0;
        self.ext_source_tail = 0;
        self.ext_source_x = (FDTD_GRID_WIDTH / 2) as u16;
        self.ext_source_y = (FDTD_GRID_HEIGHT / 2) as u16;
        self.coupled_edges = 0;
        self.edge_out_p.fill(0.0);
        self.edge_out_vn.fill(0.0);
        self.edge_in_p.fill(0.0);
        self.edge_in_vn.fill(0.0);
        self.coeffs_dirty = true;
        self.rebuild_coefficients();
    }

    #[inline]
    pub fn push_external_pcm_sample(&mut self, sample: f32, x: u16, y: u16) {
        if !sample.is_finite() {
            return;
        }
        self.ext_source_x = x.clamp(FDTD_INTERIOR_X_MIN as u16, FDTD_INTERIOR_X_MAX as u16);
        self.ext_source_y = y.clamp(FDTD_INTERIOR_Y_MIN as u16, FDTD_INTERIOR_Y_MAX as u16);
        let next_head = (self.ext_source_head + 1) & (FDTD_MIC_RING_SAMPLES - 1);
        if next_head != self.ext_source_tail {
            self.ext_source_ring[self.ext_source_head] = sample.clamp(-0.35, 0.35);
            self.ext_source_head = next_head;
        }
    }

    /// Extract outgoing boundary pressure and normal velocity proxy along an interior edge.
    pub fn extract_edge(&mut self, edge: u32) -> usize {
        let w = FDTD_GRID_WIDTH;
        match edge {
            FDTD_EDGE_LEFT => {
                let x = FDTD_INTERIOR_X_MIN;
                for y in 0..FDTD_GRID_HEIGHT {
                    let idx = y * w + x;
                    let pc = self.p_curr.0[idx];
                    self.edge_out_p[y] = pc;
                    self.edge_out_vn[y] = self.p_curr.0[idx + 1] - pc;
                }
                FDTD_GRID_HEIGHT
            }
            FDTD_EDGE_RIGHT => {
                let x = FDTD_INTERIOR_X_MAX;
                for y in 0..FDTD_GRID_HEIGHT {
                    let idx = y * w + x;
                    let pc = self.p_curr.0[idx];
                    self.edge_out_p[y] = pc;
                    self.edge_out_vn[y] = self.p_curr.0[idx - 1] - pc;
                }
                FDTD_GRID_HEIGHT
            }
            FDTD_EDGE_TOP => {
                let y = FDTD_INTERIOR_Y_MIN;
                let row = y * w;
                for x in 0..FDTD_GRID_WIDTH {
                    let pc = self.p_curr.0[row + x];
                    self.edge_out_p[x] = pc;
                    self.edge_out_vn[x] = self.p_curr.0[row + w + x] - pc;
                }
                FDTD_GRID_WIDTH
            }
            FDTD_EDGE_BOTTOM => {
                let y = FDTD_INTERIOR_Y_MAX;
                let row = y * w;
                for x in 0..FDTD_GRID_WIDTH {
                    let pc = self.p_curr.0[row + x];
                    self.edge_out_p[x] = pc;
                    self.edge_out_vn[x] = self.p_curr.0[row - w + x] - pc;
                }
                FDTD_GRID_WIDTH
            }
            _ => 0,
        }
    }

    /// Inject incoming Huygens boundary pressure + normal velocity from an adjacent window.
    pub fn inject_edge(&mut self, edge: u32, len: usize, offset: i32) {
        let w = FDTD_GRID_WIDTH;
        let lam = self.lambda;
        let p_gain = lam * lam * 0.85;
        let v_gain = lam * 0.45;
        match edge {
            FDTD_EDGE_LEFT => {
                let x = FDTD_INTERIOR_X_MIN;
                let max_n = len.min(FDTD_GRID_HEIGHT);
                for i in 0..max_n {
                    let dst_y = (i as i32) + offset;
                    if dst_y >= (FDTD_INTERIOR_Y_MIN as i32) && dst_y <= (FDTD_INTERIOR_Y_MAX as i32) {
                        let idx = (dst_y as usize) * w + x;
                        if self.wall_reflectance.0[idx] < 0.999 {
                            let src = p_gain * self.edge_in_p[i] + v_gain * self.edge_in_vn[i];
                            self.p_curr.0[idx] = (self.p_curr.0[idx] + src).clamp(-10.0, 10.0);
                        }
                    }
                }
            }
            FDTD_EDGE_RIGHT => {
                let x = FDTD_INTERIOR_X_MAX;
                let max_n = len.min(FDTD_GRID_HEIGHT);
                for i in 0..max_n {
                    let dst_y = (i as i32) + offset;
                    if dst_y >= (FDTD_INTERIOR_Y_MIN as i32) && dst_y <= (FDTD_INTERIOR_Y_MAX as i32) {
                        let idx = (dst_y as usize) * w + x;
                        if self.wall_reflectance.0[idx] < 0.999 {
                            let src = p_gain * self.edge_in_p[i] + v_gain * self.edge_in_vn[i];
                            self.p_curr.0[idx] = (self.p_curr.0[idx] + src).clamp(-10.0, 10.0);
                        }
                    }
                }
            }
            FDTD_EDGE_TOP => {
                let y = FDTD_INTERIOR_Y_MIN;
                let row = y * w;
                let max_n = len.min(FDTD_GRID_WIDTH);
                for i in 0..max_n {
                    let dst_x = (i as i32) + offset;
                    if dst_x >= (FDTD_INTERIOR_X_MIN as i32) && dst_x <= (FDTD_INTERIOR_X_MAX as i32) {
                        let idx = row + (dst_x as usize);
                        if self.wall_reflectance.0[idx] < 0.999 {
                            let src = p_gain * self.edge_in_p[i] + v_gain * self.edge_in_vn[i];
                            self.p_curr.0[idx] = (self.p_curr.0[idx] + src).clamp(-10.0, 10.0);
                        }
                    }
                }
            }
            FDTD_EDGE_BOTTOM => {
                let y = FDTD_INTERIOR_Y_MAX;
                let row = y * w;
                let max_n = len.min(FDTD_GRID_WIDTH);
                for i in 0..max_n {
                    let dst_x = (i as i32) + offset;
                    if dst_x >= (FDTD_INTERIOR_X_MIN as i32) && dst_x <= (FDTD_INTERIOR_X_MAX as i32) {
                        let idx = row + (dst_x as usize);
                        if self.wall_reflectance.0[idx] < 0.999 {
                            let src = p_gain * self.edge_in_p[i] + v_gain * self.edge_in_vn[i];
                            self.p_curr.0[idx] = (self.p_curr.0[idx] + src).clamp(-10.0, 10.0);
                        }
                    }
                }
            }
            _ => {}
        }
    }

    pub fn set_output_sample_rate(&mut self, sample_rate: f32) {
        if sample_rate.is_finite() && sample_rate >= 8_000.0 {
            self.output_sample_rate = sample_rate;
            let (dc_r, dc_g) = compute_dc_blocker_coeffs(20.0, sample_rate);
            self.dc_r = dc_r;
            self.dc_g = dc_g;
        }
    }

    /// Update wave speed from MMIO `0x200B` (Q8.8), strictly enforcing CFL `lambda <= 0.6929`.
    #[inline]
    pub fn set_wave_c_q88(&mut self, raw: u16) {
        let req = (raw as f32) / 256.0;
        let clamped = if req.is_finite() {
            req.clamp(0.0, FDTD_CFL_MAX)
        } else {
            FDTD_CFL_MAX
        };
        if (clamped - self.lambda).abs() > 1e-7 {
            self.lambda = clamped;
            self.coeffs_dirty = true;
        }
    }

    /// Set exact CFL-clamped lambda directly (used by analytical cavity checks).
    #[inline]
    pub fn set_lambda(&mut self, lambda_req: f32) {
        let clamped = if lambda_req.is_finite() {
            lambda_req.clamp(0.0, FDTD_CFL_MAX)
        } else {
            FDTD_CFL_MAX
        };
        if (clamped - self.lambda).abs() > 1e-7 {
            self.lambda = clamped;
            self.coeffs_dirty = true;
        }
    }

    /// Update global air damping from MMIO `0x200C` (Q8.8 -> gamma in [0, 51200] s^-1).
    #[inline]
    pub fn set_damping_q88(&mut self, raw: u16) {
        let gamma = ((raw as f32) / 256.0) * 200.0;
        if (gamma - self.damping_gamma).abs() > 1e-7 {
            self.damping_gamma = gamma;
            self.coeffs_dirty = true;
        }
    }

    #[inline]
    pub fn set_damping_gamma(&mut self, gamma: f32) {
        let safe = if gamma.is_finite() && gamma >= 0.0 {
            gamma
        } else {
            0.0
        };
        if (safe - self.damping_gamma).abs() > 1e-7 {
            self.damping_gamma = safe;
            self.coeffs_dirty = true;
        }
    }

    #[inline]
    pub fn set_ears(&mut self, lx: f32, ly: f32, rx: f32, ry: f32) {
        let max_x = (FDTD_GRID_WIDTH - 2) as f32;
        let max_y = (FDTD_GRID_HEIGHT - 2) as f32;
        if lx.is_finite() {
            self.ear_lx = lx.clamp(1.0, max_x);
        }
        if ly.is_finite() {
            self.ear_ly = ly.clamp(1.0, max_y);
        }
        if rx.is_finite() {
            self.ear_rx = rx.clamp(1.0, max_x);
        }
        if ry.is_finite() {
            self.ear_ry = ry.clamp(1.0, max_y);
        }
    }

    #[inline]
    pub fn set_wall_cell(&mut self, idx: usize, reflectance: f32) {
        if idx < FDTD_GRID_CELLS {
            // A mask-owned cell keeps the last R12 mask value; legacy full-wall
            // sync must not re-seal a freshly carved door.
            if self.r12_mask_owned[idx] == 1 {
                return;
            }
            let clamped = if reflectance.is_finite() {
                reflectance.clamp(0.0, 1.0)
            } else {
                0.0
            };
            if (self.wall_reflectance.0[idx] - clamped).abs() > 1e-6 {
                self.wall_reflectance.0[idx] = clamped;
                if clamped >= 0.999 {
                    self.p_prev.0[idx] = 0.0;
                    self.p_curr.0[idx] = 0.0;
                    self.p_next.0[idx] = 0.0;
                }
                self.coeffs_dirty = true;
            }
        }
    }

    /// Apply one 16-bit door-mask word (`R12_DOOR_MASK_0..2`). Bit 1 = solid
    /// wall, bit 0 = open door. Returns the number of cells claimed.
    pub fn apply_r12_door_mask(&mut self, word_index: usize, bits: u16) -> usize {
        let mut claimed = 0;
        for b in 0..16usize {
            let bit = word_index * 16 + b;
            if bit >= R12_DOOR_COL_COUNT {
                break;
            }
            let (x, y) = r12_door_bit_to_cell(bit);
            let idx = y * FDTD_GRID_WIDTH + x;
            let solid = (bits >> b) & 1 == 1;
            self.write_mask_cell(idx, solid);
            claimed += 1;
        }
        if claimed > 0 {
            self.coeffs_dirty = true;
        }
        claimed
    }

    /// Apply one wall-mask word; only the low 4 bits are valid per R12.
    pub fn apply_r12_wall_mask(&mut self, word_index: usize, bits: u16) -> usize {
        let mut claimed = 0;
        for b in 0..R12_WALL_BITS_PER_WORD {
            let bit = word_index * R12_WALL_BITS_PER_WORD + b;
            if bit >= R12_WALL_CELL_COUNT {
                break;
            }
            let (x, y) = r12_wall_bit_to_cell(bit);
            let idx = y * FDTD_GRID_WIDTH + x;
            let solid = (bits >> b) & 1 == 1;
            self.write_mask_cell(idx, solid);
            claimed += 1;
        }
        if claimed > 0 {
            self.coeffs_dirty = true;
        }
        claimed
    }

    #[inline]
    fn write_mask_cell(&mut self, idx: usize, solid: bool) {
        let value = if solid { 1.0 } else { 0.0 };
        self.wall_reflectance.0[idx] = value;
        self.r12_mask_owned[idx] = 1;
        if solid {
            self.p_prev.0[idx] = 0.0;
            self.p_curr.0[idx] = 0.0;
            self.p_next.0[idx] = 0.0;
        }
    }

    /// Batched mask dispatch with monotonic sequence guard. `kind` 0 = door,
    /// 1 = wall. Stale/duplicate sequences are ignored.
    pub fn apply_r12_mask_command(&mut self, kind: u32, word_index: u32, bits: u16, seq: u16) -> bool {
        if self.r12_mask_sequence != 0 && (seq.wrapping_sub(self.r12_mask_sequence) as i16) <= 0 {
            return false;
        }
        self.r12_mask_sequence = seq;
        let word = word_index as usize;
        if kind == 0 {
            self.apply_r12_door_mask(word, bits);
        } else {
            self.apply_r12_wall_mask(word, bits);
        }
        true
    }

    /// Direct probe of `p_curr` at a discrete cell (PML-safe clamp).
    #[inline]
    pub fn probe_cell(&self, x: usize, y: usize) -> f32 {
        if x >= FDTD_GRID_WIDTH || y >= FDTD_GRID_HEIGHT {
            return 0.0;
        }
        self.p_curr.0[y * FDTD_GRID_WIDTH + x]
    }

    /// Rebuild the particle occupancy mask from `|p_curr|` above a quiet floor.
    pub fn write_occupancy(&mut self, threshold: f32) {
        let eps = if threshold.is_finite() && threshold > 0.0 { threshold } else { 1e-4 };
        for i in 0..FDTD_GRID_CELLS {
            self.occupancy[i] = if self.p_curr.0[i].abs() > eps { 1 } else { 0 };
        }
    }

    pub fn clear_walls(&mut self) {
        self.wall_reflectance.0.fill(0.0);
        self.r12_mask_owned.fill(0);
        self.r12_mask_sequence = 0;
        self.coeffs_dirty = true;
    }

    pub fn clear_pressure(&mut self) {
        self.p_prev.0.fill(0.0);
        self.p_curr.0.fill(0.0);
        self.p_next.0.fill(0.0);
        self.hist_l = [0.0; 4];
        self.hist_r = [0.0; 4];
        self.dc_x_prev_l = 0.0;
        self.dc_y_prev_l = 0.0;
        self.dc_x_prev_r = 0.0;
        self.dc_y_prev_r = 0.0;
        self.excitations.clear();
    }

    #[inline]
    pub fn mark_walls_dirty(&mut self) {
        self.coeffs_dirty = true;
    }

    /// Rebuild stencil coefficients when walls, `lambda`, or `damping_gamma` change.
    pub fn rebuild_coefficients(&mut self) {
        let dt = 1.0_f32 / self.physics_rate_hz;
        let alpha_air = 0.5 * self.damping_gamma * dt;
        let lam2 = self.lambda * self.lambda;

        for y in 0..FDTD_GRID_HEIGHT {
            if y == 0 || y == FDTD_GRID_HEIGHT - 1 {
                self.row_has_wall[y] = 1;
                let base = y * FDTD_GRID_WIDTH;
                for x in 0..FDTD_GRID_WIDTH {
                    let idx = base + x;
                    self.k_center.0[idx] = 0.0;
                    self.k_prev.0[idx] = 0.0;
                    self.k_open.0[idx] = 0.0;
                    self.k_right.0[idx] = 0.0;
                    self.k_left.0[idx] = 0.0;
                    self.k_down.0[idx] = 0.0;
                    self.k_up.0[idx] = 0.0;
                }
                continue;
            }

            let mut any_wall = 0_u8;
            let row_base = y * FDTD_GRID_WIDTH;
            for x in 0..FDTD_GRID_WIDTH {
                let idx = row_base + x;
                if x == 0 || x == FDTD_GRID_WIDTH - 1 {
                    self.k_center.0[idx] = 0.0;
                    self.k_prev.0[idx] = 0.0;
                    self.k_open.0[idx] = 0.0;
                    self.k_right.0[idx] = 0.0;
                    self.k_left.0[idx] = 0.0;
                    self.k_down.0[idx] = 0.0;
                    self.k_up.0[idx] = 0.0;
                    continue;
                }

                let rc = self.wall_reflectance.0[idx];
                if rc >= 0.999 {
                    any_wall = 1;
                    self.k_center.0[idx] = 0.0;
                    self.k_prev.0[idx] = 0.0;
                    self.k_open.0[idx] = 0.0;
                    self.k_right.0[idx] = 0.0;
                    self.k_left.0[idx] = 0.0;
                    self.k_down.0[idx] = 0.0;
                    self.k_up.0[idx] = 0.0;
                    continue;
                }

                let rr = self.wall_reflectance.0[idx + 1];
                let rl = self.wall_reflectance.0[idx - 1];
                let rd = self.wall_reflectance.0[idx + FDTD_GRID_WIDTH];
                let ru = self.wall_reflectance.0[idx - FDTD_GRID_WIDTH];

                if rc > 0.0 || rr > 0.0 || rl > 0.0 || rd > 0.0 || ru > 0.0 {
                    any_wall = 1;
                }

                let one_minus_c = 1.0 - rc;
                let w_r = one_minus_c * (1.0 - rr);
                let w_l = one_minus_c * (1.0 - rl);
                let w_d = one_minus_c * (1.0 - rd);
                let w_u = one_minus_c * (1.0 - ru);
                let w_sum = w_r + w_l + w_d + w_u;

                let alpha = alpha_air + self.pml_alpha.0[idx] + 0.35 * rc;
                let inv_denom = 1.0 / (1.0 + alpha);
                let lam2_d = lam2 * inv_denom;

                self.k_center.0[idx] = (2.0 - lam2 * w_sum) * inv_denom;
                self.k_prev.0[idx] = -(1.0 - alpha) * inv_denom;
                self.k_open.0[idx] = lam2_d;
                self.k_right.0[idx] = lam2_d * w_r;
                self.k_left.0[idx] = lam2_d * w_l;
                self.k_down.0[idx] = lam2_d * w_d;
                self.k_up.0[idx] = lam2_d * w_u;
            }
            self.row_has_wall[y] = any_wall;
        }
        self.coeffs_dirty = false;
    }

    /// Advance one 2D FDTD physics step (`1 / 24,000 s`), inject excitations,
    /// and rotate the three pressure planes (`p_prev <- p_curr <- p_next`).
    pub fn step_physics(&mut self) {
        if self.coeffs_dirty {
            self.rebuild_coefficients();
        }

        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        self.step_pde_wasm_simd();

        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        self.step_pde_scalar_simd4();

        self.excitations
            .inject_step(&mut self.p_next.0, FDTD_GRID_WIDTH, self.physics_rate_hz);

        if self.ext_source_tail != self.ext_source_head {
            let s = self.ext_source_ring[self.ext_source_tail];
            self.ext_source_tail = (self.ext_source_tail + 1) & (FDTD_MIC_RING_SAMPLES - 1);
            let idx = (self.ext_source_y as usize) * FDTD_GRID_WIDTH + (self.ext_source_x as usize);
            if idx < FDTD_GRID_CELLS && self.wall_reflectance.0[idx] < 0.999 {
                self.p_next.0[idx] += s * 0.25;
            }
        }

        // Rotate circular pressure planes without copying memory.
        core::mem::swap(&mut self.p_prev, &mut self.p_curr);
        core::mem::swap(&mut self.p_curr, &mut self.p_next);
        self.step_count = self.step_count.wrapping_add(1);
    }

    /// WASM SIMD128 (`v128` / `f32x4`) vectorized 2D FDTD leapfrog stencil.
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    #[inline(never)]
    fn step_pde_wasm_simd(&mut self) {
        use core::arch::wasm32::{f32x4_add, f32x4_mul, v128, v128_load, v128_store};

        let curr = &self.p_curr.0;
        let prev = &self.p_prev.0;
        let next = &mut self.p_next.0;
        let kc = &self.k_center.0;
        let kp = &self.k_prev.0;
        let ko = &self.k_open.0;
        let kr = &self.k_right.0;
        let kl = &self.k_left.0;
        let kd = &self.k_down.0;
        let ku = &self.k_up.0;

        for y in 1..(FDTD_GRID_HEIGHT - 1) {
            let row = y * FDTD_GRID_WIDTH;
            next[row] = 0.0;
            next[row + FDTD_GRID_WIDTH - 1] = 0.0;

            if self.row_has_wall[y] == 0 {
                // Fast open/PML row: 3 SIMD multiplications per 4 cells.
                for x in (1..4).step_by(1) {
                    let i = row + x;
                    let lap = curr[i + 1]
                        + curr[i - 1]
                        + curr[i + FDTD_GRID_WIDTH]
                        + curr[i - FDTD_GRID_WIDTH];
                    next[i] = kc[i] * curr[i] + kp[i] * prev[i] + ko[i] * lap;
                }
                let mut x = 4;
                while x <= FDTD_GRID_WIDTH - 8 {
                    let i = row + x;
                    unsafe {
                        let vc = v128_load(curr.as_ptr().add(i) as *const v128);
                        let vp = v128_load(prev.as_ptr().add(i) as *const v128);
                        let vr = v128_load(curr.as_ptr().add(i + 1) as *const v128);
                        let vl = v128_load(curr.as_ptr().add(i - 1) as *const v128);
                        let vd = v128_load(curr.as_ptr().add(i + FDTD_GRID_WIDTH) as *const v128);
                        let vu = v128_load(curr.as_ptr().add(i - FDTD_GRID_WIDTH) as *const v128);

                        let vkc = v128_load(kc.as_ptr().add(i) as *const v128);
                        let vkp = v128_load(kp.as_ptr().add(i) as *const v128);
                        let vko = v128_load(ko.as_ptr().add(i) as *const v128);

                        let sum_lr = f32x4_add(vr, vl);
                        let sum_du = f32x4_add(vd, vu);
                        let sum_4 = f32x4_add(sum_lr, sum_du);

                        let term_c = f32x4_mul(vkc, vc);
                        let term_p = f32x4_mul(vkp, vp);
                        let term_lap = f32x4_mul(vko, sum_4);

                        let out = f32x4_add(f32x4_add(term_c, term_p), term_lap);
                        v128_store(next.as_mut_ptr().add(i) as *mut v128, out);
                    }
                    x += 4;
                }
                for x in (FDTD_GRID_WIDTH - 4)..(FDTD_GRID_WIDTH - 1) {
                    let i = row + x;
                    let lap = curr[i + 1]
                        + curr[i - 1]
                        + curr[i + FDTD_GRID_WIDTH]
                        + curr[i - FDTD_GRID_WIDTH];
                    next[i] = kc[i] * curr[i] + kp[i] * prev[i] + ko[i] * lap;
                }
            } else {
                // Wall-boundary row: branchless exact Neumann face-conductance SIMD stencil.
                for x in 1..4 {
                    let i = row + x;
                    next[i] = kc[i] * curr[i]
                        + kp[i] * prev[i]
                        + kr[i] * curr[i + 1]
                        + kl[i] * curr[i - 1]
                        + kd[i] * curr[i + FDTD_GRID_WIDTH]
                        + ku[i] * curr[i - FDTD_GRID_WIDTH];
                }
                let mut x = 4;
                while x <= FDTD_GRID_WIDTH - 8 {
                    let i = row + x;
                    unsafe {
                        let vc = v128_load(curr.as_ptr().add(i) as *const v128);
                        let vp = v128_load(prev.as_ptr().add(i) as *const v128);
                        let vr = v128_load(curr.as_ptr().add(i + 1) as *const v128);
                        let vl = v128_load(curr.as_ptr().add(i - 1) as *const v128);
                        let vd = v128_load(curr.as_ptr().add(i + FDTD_GRID_WIDTH) as *const v128);
                        let vu = v128_load(curr.as_ptr().add(i - FDTD_GRID_WIDTH) as *const v128);

                        let vkc = v128_load(kc.as_ptr().add(i) as *const v128);
                        let vkp = v128_load(kp.as_ptr().add(i) as *const v128);
                        let vkr = v128_load(kr.as_ptr().add(i) as *const v128);
                        let vkl = v128_load(kl.as_ptr().add(i) as *const v128);
                        let vkd = v128_load(kd.as_ptr().add(i) as *const v128);
                        let vku = v128_load(ku.as_ptr().add(i) as *const v128);

                        let t_cp = f32x4_add(f32x4_mul(vkc, vc), f32x4_mul(vkp, vp));
                        let t_lr = f32x4_add(f32x4_mul(vkr, vr), f32x4_mul(vkl, vl));
                        let t_du = f32x4_add(f32x4_mul(vkd, vd), f32x4_mul(vku, vu));
                        let out = f32x4_add(t_cp, f32x4_add(t_lr, t_du));
                        v128_store(next.as_mut_ptr().add(i) as *mut v128, out);
                    }
                    x += 4;
                }
                for x in (FDTD_GRID_WIDTH - 4)..(FDTD_GRID_WIDTH - 1) {
                    let i = row + x;
                    next[i] = kc[i] * curr[i]
                        + kp[i] * prev[i]
                        + kr[i] * curr[i + 1]
                        + kl[i] * curr[i - 1]
                        + kd[i] * curr[i + FDTD_GRID_WIDTH]
                        + ku[i] * curr[i - FDTD_GRID_WIDTH];
                }
            }
        }
    }

    /// Native / non-SIMD128 fallback using 4-wide unrolled slices for bounds-check-free auto-vectorization.
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    #[inline(never)]
    fn step_pde_scalar_simd4(&mut self) {
        let w = FDTD_GRID_WIDTH;
        let curr = &self.p_curr.0;
        let prev = &self.p_prev.0;
        let next = &mut self.p_next.0;
        let kc = &self.k_center.0;
        let kp = &self.k_prev.0;
        let ko = &self.k_open.0;
        let kr = &self.k_right.0;
        let kl = &self.k_left.0;
        let kd = &self.k_down.0;
        let ku = &self.k_up.0;

        for y in 1..(FDTD_GRID_HEIGHT - 1) {
            let row = y * w;
            let c_up = &curr[row - w..row];
            let c_mid = &curr[row..row + w];
            let c_dn = &curr[row + w..row + 2 * w];
            let p_mid = &prev[row..row + w];
            let n_mid = &mut next[row..row + w];
            let kc_mid = &kc[row..row + w];
            let kp_mid = &kp[row..row + w];

            n_mid[0] = 0.0;
            n_mid[w - 1] = 0.0;

            if self.row_has_wall[y] == 0 {
                let ko_mid = &ko[row..row + w];
                for x in 1..(w - 1) {
                    let lap = c_mid[x + 1] + c_mid[x - 1] + c_dn[x] + c_up[x];
                    n_mid[x] = kc_mid[x] * c_mid[x] + kp_mid[x] * p_mid[x] + ko_mid[x] * lap;
                }
            } else {
                let kr_mid = &kr[row..row + w];
                let kl_mid = &kl[row..row + w];
                let kd_mid = &kd[row..row + w];
                let ku_mid = &ku[row..row + w];
                for x in 1..(w - 1) {
                    n_mid[x] = kc_mid[x] * c_mid[x]
                        + kp_mid[x] * p_mid[x]
                        + kr_mid[x] * c_mid[x + 1]
                        + kl_mid[x] * c_mid[x - 1]
                        + kd_mid[x] * c_dn[x]
                        + ku_mid[x] * c_up[x];
                }
            }
        }
    }

    /// Bilinear interpolation of instantaneous acoustic pressure `p_curr` at continuous `(x, y)`.
    #[inline]
    pub fn sample_bilinear(&self, x: f32, y: f32) -> f32 {
        let fx = x.clamp(1.0, (FDTD_GRID_WIDTH - 2) as f32);
        let fy = y.clamp(1.0, (FDTD_GRID_HEIGHT - 2) as f32);
        let x0 = fx as usize;
        let y0 = fy as usize;
        let tx = fx - (x0 as f32);
        let ty = fy - (y0 as f32);

        let idx00 = y0 * FDTD_GRID_WIDTH + x0;
        let idx10 = idx00 + 1;
        let idx01 = idx00 + FDTD_GRID_WIDTH;
        let idx11 = idx01 + 1;

        let p00 = self.p_curr.0[idx00];
        let p10 = self.p_curr.0[idx10];
        let p01 = self.p_curr.0[idx01];
        let p11 = self.p_curr.0[idx11];

        let top = p00 + (p10 - p00) * tx;
        let bot = p01 + (p11 - p01) * tx;
        top + (bot - top) * ty
    }

    /// Render `frames` stereo PCM samples (typically 128) at `output_sample_rate`.
    /// Steps the 2D FDTD physics at 24 kHz, performs 4th-order Catmull-Rom upsampling,
    /// applies the 20 Hz DC-Blocker HPF and `tanh` soft limiter, and updates telemetry.
    pub fn render_block(&mut self, frames: usize) {
        let count = frames.min(256);
        let step_ratio = (self.physics_rate_hz as f64) / (self.output_sample_rate as f64);

        let mut sum_sq_l = 0.0_f32;
        let mut sum_sq_r = 0.0_f32;
        let mut peak = 0.0_f32;

        for i in 0..count {
            self.resample_phase += step_ratio;
            while self.resample_phase >= 1.0 {
                self.resample_phase -= 1.0;
                self.step_physics();

                let raw_l = self.sample_bilinear(self.ear_lx, self.ear_ly);
                let raw_r = self.sample_bilinear(self.ear_rx, self.ear_ry);

                self.hist_l[0] = self.hist_l[1];
                self.hist_l[1] = self.hist_l[2];
                self.hist_l[2] = self.hist_l[3];
                self.hist_l[3] = raw_l;

                self.hist_r[0] = self.hist_r[1];
                self.hist_r[1] = self.hist_r[2];
                self.hist_r[2] = self.hist_r[3];
                self.hist_r[3] = raw_r;
            }

            let t = self.resample_phase as f32;
            let up_l = catmull_rom_4(self.hist_l, t);
            let up_r = catmull_rom_4(self.hist_r, t);

            // 20 Hz DC-Blocker high-pass filter.
            let hp_l = self.dc_g * (up_l - self.dc_x_prev_l) + self.dc_r * self.dc_y_prev_l;
            self.dc_x_prev_l = up_l;
            self.dc_y_prev_l = hp_l;

            let hp_r = self.dc_g * (up_r - self.dc_x_prev_r) + self.dc_r * self.dc_y_prev_r;
            self.dc_x_prev_r = up_r;
            self.dc_y_prev_r = hp_r;

            // Smooth tanh soft saturation.
            let out_l = (hp_l * self.master_gain).tanh();
            let out_r = (hp_r * self.master_gain).tanh();

            self.out_left[i] = out_l;
            self.out_right[i] = out_r;

            sum_sq_l += out_l * out_l;
            sum_sq_r += out_r * out_r;
            let abs_l = out_l.abs();
            let abs_r = out_r.abs();
            if abs_l > peak {
                peak = abs_l;
            }
            if abs_r > peak {
                peak = abs_r;
            }
        }

        if count > 0 {
            let inv = 1.0 / (count as f32);
            self.last_rms_l = (sum_sq_l * inv).sqrt();
            self.last_rms_r = (sum_sq_r * inv).sqrt();
        } else {
            self.last_rms_l = 0.0;
            self.last_rms_r = 0.0;
        }
        self.last_peak_abs = peak;
    }

    /// Downsample `160x80` `p_curr` via 2x2 box averaging into `80x40` `preview_field`.
    pub fn write_downsampled_preview(&mut self) {
        let p = &self.p_curr.0;
        for py in 0..FDTD_PREVIEW_HEIGHT {
            let sy = py * 2;
            let r0 = sy * FDTD_GRID_WIDTH;
            let r1 = (sy + 1) * FDTD_GRID_WIDTH;
            let dst_row = py * FDTD_PREVIEW_WIDTH;
            for px in 0..FDTD_PREVIEW_WIDTH {
                let sx = px * 2;
                let avg = 0.25 * (p[r0 + sx] + p[r0 + sx + 1] + p[r1 + sx] + p[r1 + sx + 1]);
                self.preview_field[dst_row + px] = avg;
            }
        }
    }
}

/// 4th-order cubic Catmull-Rom interpolation across `[y0, y1, y2, y3]` for `t in [0, 1)`.
#[inline]
pub fn catmull_rom_4(y: [f32; 4], t: f32) -> f32 {
    let a0 = -0.5 * y[0] + 1.5 * y[1] - 1.5 * y[2] + 0.5 * y[3];
    let a1 = y[0] - 2.5 * y[1] + 2.0 * y[2] - 0.5 * y[3];
    let a2 = -0.5 * y[0] + 0.5 * y[2];
    let a3 = y[1];
    ((a0 * t + a1) * t + a2) * t + a3
}

#[inline]
fn compute_dc_blocker_coeffs(cutoff_hz: f32, sample_rate: f32) -> (f32, f32) {
    let omega = 2.0 * core::f32::consts::PI * cutoff_hz / sample_rate;
    let r = (-omega).exp().clamp(0.9, 0.99995);
    let g = 0.5 * (1.0 + r);
    (r, g)
}
