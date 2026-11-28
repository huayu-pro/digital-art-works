pub const FDTD_GRID_WIDTH: usize = 160;
pub const FDTD_GRID_HEIGHT: usize = 80;
pub const FDTD_GRID_CELLS: usize = FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT;
pub const FDTD_PML_LAYERS: usize = 6;
pub const FDTD_INTERIOR_X_MIN: usize = FDTD_PML_LAYERS;
pub const FDTD_INTERIOR_X_MAX: usize = FDTD_GRID_WIDTH - FDTD_PML_LAYERS - 1;
pub const FDTD_INTERIOR_Y_MIN: usize = FDTD_PML_LAYERS;
pub const FDTD_INTERIOR_Y_MAX: usize = FDTD_GRID_HEIGHT - FDTD_PML_LAYERS - 1;
pub const FDTD_CFL_MAX: f32 = 0.6929;
pub const FDTD_PHYSICS_RATE_HZ: f32 = 24_000.0;
pub const FDTD_AUDIO_BLOCK_FRAMES: usize = 128;
pub const FDTD_PREVIEW_WIDTH: usize = 80;
pub const FDTD_PREVIEW_HEIGHT: usize = 40;
pub const FDTD_PREVIEW_CELLS: usize = FDTD_PREVIEW_WIDTH * FDTD_PREVIEW_HEIGHT;

pub const LU12_BASE_FREQ_HZ: f64 = 261.6256;
pub const LU12_NOTES_PER_OCTAVE: usize = 12;
pub const LU12_OCTAVES: usize = 5;
pub const LU12_TABLE_LEN: usize = LU12_NOTES_PER_OCTAVE * LU12_OCTAVES;

pub const ACOUSTIC_COMMAND_BYTES: usize = 16;
pub const ACOUSTIC_COMMAND_WORDS: usize = 4;
pub const ACOUSTIC_RING_PAYLOAD_BYTES: usize = 131_072;
pub const ACOUSTIC_TELEMETRY_HEADER_BYTES: usize = 64;
pub const ACOUSTIC_TELEMETRY_BYTES: usize =
    ACOUSTIC_TELEMETRY_HEADER_BYTES + FDTD_PREVIEW_CELLS * 4;

pub const CMD_NOOP: u32 = 0;
pub const CMD_TRIGGER_EXCITATION: u32 = 1;
pub const CMD_SET_WAVE_C_Q88: u32 = 2;
pub const CMD_SET_DAMPING_Q88: u32 = 3;
pub const CMD_SET_EARS: u32 = 4;
pub const CMD_SET_WALL_DIFF3: u32 = 5;
pub const CMD_CLEAR_WALLS: u32 = 6;
pub const CMD_CLEAR_PRESSURE: u32 = 7;
pub const CMD_SET_MASTER_GAIN: u32 = 8;
pub const CMD_INJECT_PCM_SOURCE: u32 = 9;
pub const CMD_SET_COUPLED_EDGES: u32 = 10;
pub const CMD_INJECT_BOUNDARY_STRIP: u32 = 11;
pub const CMD_APPLY_R12_MASK: u32 = 12;

pub const FDTD_EDGE_LEFT: u32 = 1;
pub const FDTD_EDGE_RIGHT: u32 = 2;
pub const FDTD_EDGE_TOP: u32 = 4;
pub const FDTD_EDGE_BOTTOM: u32 = 8;
pub const FDTD_EDGE_MAX_LEN: usize = 160;
pub const FDTD_MIC_RING_SAMPLES: usize = 2048;

pub const INST_DIRAC_IMPULSE: u8 = 0;
pub const INST_GUQIN_PLUCK: u8 = 1;
pub const INST_BIANZHONG_ZHENGGU: u8 = 2;
pub const INST_BIANZHONG_CEGU: u8 = 3;

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AcousticCommand {
    pub tag: u32,
    pub arg0: u32,
    pub arg1: u32,
    pub arg2: u32,
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default)]
pub struct AcousticTelemetryHeader {
    pub seq: u32,
    pub block_count: u32,
    pub active_voices: u32,
    pub dropped_cmds: u32,
    pub xrun_count: u32,
    pub sample_rate: u32,
    pub ready_flag: u32,
    pub _reserved_i32: u32,
    pub rms_l: f32,
    pub rms_r: f32,
    pub peak_abs: f32,
    pub effective_lambda: f32,
    pub last_block_us: f32,
    pub damping_gamma: f32,
    pub _reserved_f32: [f32; 2],
}

const _: [(); 16] = [(); core::mem::size_of::<AcousticCommand>()];
const _: [(); 16] = [(); core::mem::align_of::<AcousticCommand>()];
const _: [(); 64] = [(); core::mem::size_of::<AcousticTelemetryHeader>()];
const _: [(); 16] = [(); core::mem::align_of::<AcousticTelemetryHeader>()];

/* ------------------------------------------------------------------------- *
 * Round 12 door / wall mask ABI (mirrors `acoustic.ts`).
 * ------------------------------------------------------------------------- */

pub const R12_DOOR_COL_START: usize = 56;
pub const R12_DOOR_COL_COUNT: usize = 48;
pub const R12_DOOR_ROW: usize = 56;
pub const R12_DOOR_WORD_COUNT: usize = 3;
pub const R12_WALL_COL_START: usize = 104;
pub const R12_WALL_CELL_COUNT: usize = 8;
pub const R12_WALL_ROW: usize = 56;
pub const R12_WALL_WORD_COUNT: usize = 2;
pub const R12_WALL_BITS_PER_WORD: usize = 4;

#[inline]
pub fn r12_door_bit_to_cell(bit: usize) -> (usize, usize) {
    let b = bit.min(R12_DOOR_COL_COUNT - 1);
    (R12_DOOR_COL_START + b, R12_DOOR_ROW)
}

#[inline]
pub fn r12_wall_bit_to_cell(bit: usize) -> (usize, usize) {
    let b = bit.min(R12_WALL_CELL_COUNT - 1);
    (R12_WALL_COL_START + b, R12_WALL_ROW)
}

#[inline]
pub fn r12_door_word_of(bit: usize) -> usize {
    bit / 16
}

#[inline]
pub fn r12_wall_word_of(bit: usize) -> usize {
    bit / R12_WALL_BITS_PER_WORD
}

#[inline]
pub fn read_r12_door_solid(door_masks: &[u16], bit: usize) -> bool {
    if bit >= R12_DOOR_COL_COUNT {
        return true;
    }
    let word = door_masks.get(r12_door_word_of(bit)).copied().unwrap_or(0);
    ((word >> (bit & 15)) & 1) == 1
}

#[inline]
pub fn write_r12_door_solid(door_masks: &mut [u16], bit: usize, solid: bool) {
    if bit >= R12_DOOR_COL_COUNT {
        return;
    }
    let word = r12_door_word_of(bit);
    let mask = 1u16 << (bit & 15);
    let prev = door_masks[word];
    door_masks[word] = if solid { prev | mask } else { prev & !mask };
}

#[inline]
pub fn read_r12_wall_solid(wall_masks: &[u16], bit: usize) -> bool {
    if bit >= R12_WALL_CELL_COUNT {
        return true;
    }
    let word = wall_masks.get(r12_wall_word_of(bit)).copied().unwrap_or(0);
    ((word >> (bit & (R12_WALL_BITS_PER_WORD - 1))) & 1) == 1
}

#[inline]
pub fn write_r12_wall_solid(wall_masks: &mut [u16], bit: usize, solid: bool) {
    if bit >= R12_WALL_CELL_COUNT {
        return;
    }
    let word = r12_wall_word_of(bit);
    let mask = 1u16 << (bit & (R12_WALL_BITS_PER_WORD - 1));
    let prev = wall_masks[word];
    wall_masks[word] = if solid { prev | mask } else { prev & !mask };
}

/// R12 C2 three-zone instrument mapping: returns `(instrument, lu_index)`.
/// Left third guqin, middle third bianzhong (正鼓/侧鼓 by parity), right third
/// a single Dirac impulse with no lu pitch.
#[inline]
pub fn choose_r12_instrument(grid_x: usize, grid_y: usize) -> (u8, u16) {
    let third = FDTD_GRID_WIDTH / 3;
    let lu_index =
        (((grid_x + grid_y) % LU12_NOTES_PER_OCTAVE) as u16).min((LU12_NOTES_PER_OCTAVE - 1) as u16);
    if grid_x < third {
        (INST_GUQIN_PLUCK, lu_index)
    } else if grid_x < third * 2 {
        let instrument = if (grid_x + grid_y) & 1 == 0 {
            INST_BIANZHONG_ZHENGGU
        } else {
            INST_BIANZHONG_CEGU
        };
        (instrument, lu_index)
    } else {
        (INST_DIRAC_IMPULSE, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn telemetry_offsets_match_ts_abi() {
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, seq), 0);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, block_count), 4);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, active_voices), 8);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, dropped_cmds), 12);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, xrun_count), 16);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, sample_rate), 20);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, ready_flag), 24);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, rms_l), 32);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, rms_r), 36);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, peak_abs), 40);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, effective_lambda), 44);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, last_block_us), 48);
        assert_eq!(core::mem::offset_of!(AcousticTelemetryHeader, damping_gamma), 52);
    }
}
