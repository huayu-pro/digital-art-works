pub const NCA_GRID_WIDTH: u32 = 160;
pub const NCA_GRID_HEIGHT: u32 = 90;
pub const NCA_GRID_CELLS: usize = (NCA_GRID_WIDTH * NCA_GRID_HEIGHT) as usize;

pub const NCA_CHANNELS: u32 = 16;
pub const NCA_VISIBLE_CHANNELS: u32 = 4;
pub const NCA_HIDDEN_CHANNELS: u32 = 12;
pub const NCA_PERCEPTION_CHANNELS: u32 = 48;
pub const NCA_HIDDEN_DIM: u32 = 96;
pub const NCA_PARAM_COUNT: usize = 6_256;

pub const NCA_WEIGHTS_MAGIC: u32 = 0x4e43_4131;
pub const NCA_WEIGHTS_VERSION: u32 = 1;
pub const NCA_WEIGHTS_HEADER_BYTES: usize = 64;
pub const NCA_WEIGHTS_PAYLOAD_BYTES: usize = NCA_PARAM_COUNT * 4;
pub const NCA_WEIGHTS_TOTAL_BYTES: usize = NCA_WEIGHTS_HEADER_BYTES + NCA_WEIGHTS_PAYLOAD_BYTES;

pub const NCA_UNIFORM_BYTES: usize = 64;
pub const NCA_DAMAGE_UNIFORM_BYTES: usize = 64;
pub const NCA_COMPOSE_UNIFORM_BYTES: usize = 32;

pub const DYNAMIC_ASEMIC_GLYPH_OFFSET: u32 = 2432;
pub const DYNAMIC_ASEMIC_SLOT_COUNT: u32 = 128;
pub const DYNAMIC_ASEMIC_ATLAS_LAYER: u32 = 2;
pub const DYNAMIC_ASEMIC_ATLAS_OFFSET: u32 = 512;

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct NcaWeightsHeader {
    pub magic: u32,
    pub version: u32,
    pub channels: u32,
    pub perception_channels: u32,
    pub hidden_dim: u32,
    pub param_count: u32,
    pub target_width: u32,
    pub target_height: u32,
    pub crc32: u32,
    pub seed_x: u32,
    pub seed_y: u32,
    pub flags: u32,
    pub _pad: [u32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct NcaStepUniform {
    pub grid_width: u32,
    pub grid_height: u32,
    pub step_index: u32,
    pub flags: u32,
    pub seed_lo: u32,
    pub seed_hi: u32,
    pub stream_lo: u32,
    pub stream_hi: u32,
    pub fire_rate: f32,
    pub alive_threshold: f32,
    pub step_scale: f32,
    pub scar_decay: f32,
    pub _pad: [u32; 4],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct NcaDamageUniform {
    pub grid_width: u32,
    pub grid_height: u32,
    pub shape_kind: u32,
    pub seed: u32,
    pub p0x: f32,
    pub p0y: f32,
    pub p1x: f32,
    pub p1y: f32,
    pub radius: f32,
    pub scar_amplitude: f32,
    pub _pad: [u32; 6],
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct NcaComposeUniform {
    pub nca_width: u32,
    pub nca_height: u32,
    pub field_width: u32,
    pub field_height: u32,
    pub blend_weight: f32,
    pub polarity: f32,
    pub scar_glow: f32,
    pub _pad: u32,
}

const _: [(); 64] = [(); core::mem::size_of::<NcaWeightsHeader>()];
const _: [(); 16] = [(); core::mem::align_of::<NcaWeightsHeader>()];
const _: [(); 64] = [(); core::mem::size_of::<NcaStepUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<NcaStepUniform>()];
const _: [(); 64] = [(); core::mem::size_of::<NcaDamageUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<NcaDamageUniform>()];
const _: [(); 32] = [(); core::mem::size_of::<NcaComposeUniform>()];
const _: [(); 16] = [(); core::mem::align_of::<NcaComposeUniform>()];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nca_struct_offsets_match_ts_and_wgsl() {
        assert_eq!(core::mem::offset_of!(NcaWeightsHeader, magic), 0);
        assert_eq!(core::mem::offset_of!(NcaWeightsHeader, param_count), 20);
        assert_eq!(core::mem::offset_of!(NcaWeightsHeader, crc32), 32);

        assert_eq!(core::mem::offset_of!(NcaStepUniform, grid_width), 0);
        assert_eq!(core::mem::offset_of!(NcaStepUniform, seed_lo), 16);
        assert_eq!(core::mem::offset_of!(NcaStepUniform, fire_rate), 32);
        assert_eq!(core::mem::offset_of!(NcaStepUniform, _pad), 48);

        assert_eq!(core::mem::offset_of!(NcaDamageUniform, shape_kind), 8);
        assert_eq!(core::mem::offset_of!(NcaDamageUniform, p0x), 16);
        assert_eq!(core::mem::offset_of!(NcaDamageUniform, radius), 32);

        assert_eq!(core::mem::offset_of!(NcaComposeUniform, field_width), 8);
        assert_eq!(core::mem::offset_of!(NcaComposeUniform, blend_weight), 16);
    }
}
