pub const GLYPH_CELL_WIDTH: u32 = 8;
pub const GLYPH_CELL_HEIGHT: u32 = 16;
pub const OPTICS_ABI_VERSION: u32 = 1;
pub const CORE_HANZI_COUNT: u32 = 512;
pub const RD_GLYPH_COUNT: u32 = 2432;
pub const RD_BUCKET_GLYPH_CAPACITY: u32 = 64;
pub const RD_BUCKET_STRIDE: u32 = RD_BUCKET_GLYPH_CAPACITY + 1;
pub const GLYPH_RD_FEATURE_BYTES: u32 = 96;
pub const GLYPH_RD_RECORD_BYTES: u32 = 224;
pub const QUANTIZED_CELL_BYTES: u32 = 16;
pub const OPTICS_UNIFORM_BYTES: u32 = 64;
pub const VRAM_BUDGET_BYTES: u64 = 320 * 1024 * 1024;
pub const OPTICS_FIELD_WIDTH: u32 = 512;
pub const OPTICS_FIELD_HEIGHT: u32 = 256;
pub const RC_CASCADE_COUNT: u32 = 4;
pub const RC_BASE_PROBE_SPACING: u32 = 2;
pub const RC_BASE_ANGULAR_DIRS: u32 = 4;
pub const RC_MAX_ALBEDO: f32 = 0.75;
pub const JFA_JUMP_PASSES: u32 = 9;
pub const SCENE_CELL_OPTICS_BYTES: u32 = 48;
pub const JFA_UNIFORM_BYTES: u32 = 32;
pub const RC_UNIFORM_BYTES: u32 = 64;
pub const VM_FUSION_UNIFORM_BYTES: u32 = 48;
pub const SPECTRAL_TONEMAP_UNIFORM_BYTES: u32 = 32;

#[repr(C, align(16))]
pub struct QuantizedCell {
    pub glyph_id: u32,
    /// Low 16 bits: angle over [-pi/2,pi/2]; high 8 bits: normalized confidence.
    pub angle_confidence: u32,
    pub fracture_seed: u32,
    pub cost: f32,
}

#[repr(C, align(16))]
pub struct OpticsUniform {
    pub viewport: [u32; 2],
    pub frame_index: u32,
    pub active_layer: u32,
    pub polarity: f32,
    pub wear: f32,
    pub lambda_edge: f32,
    pub lambda_rate: f32,
    pub atlas_size: [u32; 2],
    pub feature_scale: f32,
    pub score_scale: f32,
    pub optical: [f32; 4],
}

#[repr(C, align(16))]
pub struct SceneCellOptics {
    pub emit_packed: [u32; 4],
    pub albedo_packed: [u32; 4],
    pub flags: u32,
    pub glyph_id: u32,
    pub wear: f32,
    pub fracture_seed: u32,
}

#[repr(C, align(16))]
pub struct JfaUniform {
    pub field_width: u32,
    pub field_height: u32,
    pub grid_width: u32,
    pub grid_height: u32,
    pub step_size: u32,
    pub polarity: f32,
    pub _pad: [u32; 2],
}

#[repr(C, align(16))]
pub struct RcUniform {
    pub field_width: u32,
    pub field_height: u32,
    pub cascade_index: u32,
    pub cascade_count: u32,
    pub probe_spacing: u32,
    pub angular_dirs: u32,
    pub probes_x: u32,
    pub probes_y: u32,
    pub t_min: f32,
    pub t_max: f32,
    pub atten_sigma: f32,
    pub polarity: f32,
    pub max_albedo: f32,
    pub bounce_gain: f32,
    pub frame_index: u32,
    pub _pad0: u32,
}

#[repr(C, align(16))]
pub struct VmFusionUniform {
    pub grid_width: u32,
    pub grid_height: u32,
    pub pc: u32,
    pub cycle_count: u32,
    pub polarity: f32,
    pub atten_q88: f32,
    pub asemic_entropy: f32,
    pub base_wear: f32,
    pub heatmap_fade_cycles: f32,
    pub fault_wear_boost: f32,
    pub _pad: [u32; 2],
}

#[repr(C, align(16))]
pub struct SpectralTonemapUniform {
    pub field_width: u32,
    pub field_height: u32,
    pub exposure: f32,
    pub polarity: f32,
    pub paper_contrast: f32,
    pub _pad: [u32; 3],
}

const _: [(); 16] = [(); core::mem::size_of::<QuantizedCell>()];
const _: [(); 16] = [(); core::mem::align_of::<QuantizedCell>()];
const _: [(); 64] = [(); core::mem::size_of::<OpticsUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<OpticsUniform>()];
const _: [(); 48] = [(); core::mem::size_of::<SceneCellOptics>()];
const _: [(); 16] = [(); core::mem::align_of::<SceneCellOptics>()];
const _: [(); 32] = [(); core::mem::size_of::<JfaUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<JfaUniform>()];
const _: [(); 64] = [(); core::mem::size_of::<RcUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<RcUniform>()];
const _: [(); 48] = [(); core::mem::size_of::<VmFusionUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<VmFusionUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<SpectralTonemapUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<SpectralTonemapUniform>()];

pub fn decode_polarity_word(word: u16) -> f32 {
    word as f32 / u16::MAX as f32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn polarity_is_unsigned_normalized() {
        assert_eq!(decode_polarity_word(0), 0.0);
        assert_eq!(decode_polarity_word(u16::MAX), 1.0);
    }

    #[test]
    fn quantized_cell_layout_is_stable() {
        assert_eq!(core::mem::offset_of!(QuantizedCell, glyph_id), 0);
        assert_eq!(core::mem::offset_of!(QuantizedCell, angle_confidence), 4);
        assert_eq!(core::mem::offset_of!(QuantizedCell, fracture_seed), 8);
        assert_eq!(core::mem::offset_of!(QuantizedCell, cost), 12);
    }
}
