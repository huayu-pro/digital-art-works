pub const WORD_BITS: u32 = 16;
pub const WORD_BYTES: u32 = 2;
pub const ADDRESS_SPACE_WORDS: usize = 32_768;
pub const ADDRESS_SPACE_BYTES: usize = 65_536;
pub const ADDRESS_MASK: u16 = 0x7fff;
pub const OPCODE_COUNT: usize = 32;
pub const CPSR_FAULT: u16 = 1 << 4;
pub const CPSR_HALT: u16 = 1 << 5;
pub const SCREEN_COLS: u32 = 256;
pub const SCREEN_ROWS: u32 = 128;

pub const BOOT_START: u16 = 0x0000;
pub const BOOT_END: u16 = 0x1fff;
pub const MMIO_START: u16 = 0x2000;
pub const MMIO_END: u16 = 0x207f;
pub const SCRATCH_START: u16 = 0x2080;
pub const SCRATCH_END: u16 = 0x2fff;
pub const FIELD_START: u16 = 0x3000;
pub const FIELD_END: u16 = 0x5fff;
pub const HEAP_START: u16 = 0x6000;
pub const HEAP_END: u16 = 0x7bff;
pub const STACK_START: u16 = 0x7c00;
pub const STACK_END: u16 = 0x7eff;
pub const STACK_INITIAL: u16 = STACK_END;
pub const IVT_START: u16 = 0x7f00;
pub const IVT_END: u16 = 0x7fff;

pub const OPTICS_CASCADE_ATTEN: u16 = 0x2000;
pub const SO4_OMEGA_XY: u16 = 0x2001;
pub const SO4_OMEGA_XZ: u16 = 0x2002;
pub const SO4_OMEGA_XW: u16 = 0x2003;
pub const SO4_OMEGA_YZ: u16 = 0x2004;
pub const SO4_OMEGA_YW: u16 = 0x2005;
pub const SO4_OMEGA_ZW: u16 = 0x2006;
pub const SO4_W_SLICE: u16 = 0x2007;
pub const SCALE_LOG10: u16 = 0x2008;
pub const TDSE_HBAR_EFF: u16 = 0x2009;
pub const ASEMIC_ENTROPY: u16 = 0x200a;
pub const FDTD_WAVE_C: u16 = 0x200b;
pub const FDTD_DAMPING: u16 = 0x200c;
pub const POLARITY_INVERT: u16 = 0x200d;
pub const INTERCALARY_DRIFT_LO: u16 = 0x200e;
pub const INTERCALARY_DRIFT_HI: u16 = 0x200f;
pub const POINTER_X: u16 = 0x2010;
pub const POINTER_Y: u16 = 0x2011;
pub const POINTER_BTN: u16 = 0x2012;
pub const KEY_MASK: u16 = 0x2013;
pub const MIC_RMS: u16 = 0x2014;
pub const HEAD_DX: u16 = 0x2015;
pub const HEAD_DY: u16 = 0x2016;
pub const HEAD_DZ: u16 = 0x2017;
/// Round 11 five-strata depth controls (RAM-backed MMIO; not VM host-input slots).
pub const STRATA_SCROLL_X: u16 = 0x2018;
pub const STRATA_SCROLL_Y: u16 = 0x2019;
pub const STRATA_WIND_MM: u16 = 0x201a;
pub const STRATA_PRESET: u16 = 0x201b;
pub const STRATA_PRESET_MIN: u16 = 0;
pub const STRATA_PRESET_MAX: u16 = 3;
pub const ACOUSTIC_EXCITATION_START: u16 = 0x2020;
pub const ACOUSTIC_EXCITATION_END: u16 = 0x203f;

pub const STRATA_HOST_REGISTERS: [u16; 3] = [STRATA_SCROLL_X, STRATA_SCROLL_Y, STRATA_WIND_MM];

pub const SO4_OMEGA_REGISTERS: [u16; 6] = [
    SO4_OMEGA_XY,
    SO4_OMEGA_XZ,
    SO4_OMEGA_XW,
    SO4_OMEGA_YZ,
    SO4_OMEGA_YW,
    SO4_OMEGA_ZW,
];

pub const HOST_INPUT_REGISTERS: [u16; 8] = [
    POINTER_X,
    POINTER_Y,
    POINTER_BTN,
    KEY_MASK,
    MIC_RMS,
    HEAD_DX,
    HEAD_DY,
    HEAD_DZ,
];

pub const ACOUSTIC_CHANNELS: usize = 16;
pub const ACOUSTIC_WORDS: usize = ACOUSTIC_CHANNELS * 2;

pub const READ_ONLY_MMIO_RANGES: [(u16, u16); 2] = [
    (INTERCALARY_DRIFT_LO, INTERCALARY_DRIFT_HI),
    (POINTER_X, HEAD_DZ),
];

/// Round 12 extended MMIO window (above the 15-bit address mask). Host-only
/// register bank; never aliases the 64 KiB VM RAM, never exported in full state.
pub const R12_EXT_MMIO_START: u16 = 0xf030;
pub const R12_EXT_MMIO_END: u16 = 0xf04b;
pub const R12_EXT_MMIO_WORDS: usize = (R12_EXT_MMIO_END - R12_EXT_MMIO_START + 1) as usize;

pub const R12_DOOR_MASK_0: u16 = 0xf030;
pub const R12_DOOR_MASK_1: u16 = 0xf031;
pub const R12_DOOR_MASK_2: u16 = 0xf032;
pub const R12_WALL_MASK_0: u16 = 0xf033;
pub const R12_WALL_MASK_1: u16 = 0xf034;
pub const R12_MASK_SEQUENCE: u16 = 0xf035;
pub const R12_EXT_MMIO_RESERVED_START: u16 = 0xf036;

#[inline]
pub const fn is_r12_extended_mmio(addr: u16) -> bool {
    addr >= R12_EXT_MMIO_START && addr <= R12_EXT_MMIO_END
}

/// Index into the extended bank. Returns `usize::MAX` when `addr` is outside the
/// window; callers must guard with `is_r12_extended_mmio` first.
#[inline]
pub const fn r12_extended_index(addr: u16) -> usize {
    if is_r12_extended_mmio(addr) {
        (addr - R12_EXT_MMIO_START) as usize
    } else {
        usize::MAX
    }
}

pub const Q8_8_SCALE: f32 = 256.0;
pub const Q4_12_SCALE: f32 = 4096.0;

#[inline]
pub const fn address_to_screen(addr: u16) -> (u16, u16) {
    let word = addr & ADDRESS_MASK;
    (word & 0xff, (word >> 8) & 0x7f)
}

#[inline]
pub const fn screen_to_address(x: u16, y: u16) -> u16 {
    ((y & 0x7f) << 8) | (x & 0xff)
}

#[inline]
pub const fn is_mmio(addr: u16) -> bool {
    addr >= MMIO_START && addr <= MMIO_END
}

#[inline]
pub const fn is_read_only_mmio(addr: u16) -> bool {
    let mut i = 0;
    while i < READ_ONLY_MMIO_RANGES.len() {
        let (start, end) = READ_ONLY_MMIO_RANGES[i];
        if addr >= start && addr <= end {
            return true;
        }
        i += 1;
    }
    false
}

#[inline]
pub const fn pack_acoustic_control(
    instrument: u16,
    lu_index: u16,
    octave: u16,
    trigger: u16,
    velocity: u16,
) -> u16 {
    ((instrument & 0x0f) << 12)
        | ((lu_index & 0x3f) << 6)
        | ((octave & 0x07) << 3)
        | ((trigger & 0x01) << 2)
        | (velocity & 0x03)
}

#[inline]
pub const fn pack_acoustic_position(x: u16, y: u16) -> u16 {
    ((y & 0xff) << 8) | (x & 0xff)
}

#[repr(C, align(16))]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MmioAcousticPair {
    pub control: u16,
    pub position: u16,
    pub _pad: [u16; 6],
}

const _: () = assert!(std::mem::size_of::<MmioAcousticPair>() == 16);
const _: () = assert!(std::mem::align_of::<MmioAcousticPair>() == 16);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regions_are_contiguous() {
        assert_eq!(BOOT_END + 1, MMIO_START);
        assert_eq!(MMIO_END + 1, SCRATCH_START);
        assert_eq!(SCRATCH_END + 1, FIELD_START);
        assert_eq!(FIELD_END + 1, HEAP_START);
        assert_eq!(HEAP_END + 1, STACK_START);
        assert_eq!(STACK_END + 1, IVT_START);
        assert_eq!(IVT_END as usize + 1, ADDRESS_SPACE_WORDS);
    }

    #[test]
    fn screen_mapping_round_trips() {
        for y in 0..SCREEN_ROWS as u16 {
            for x in 0..SCREEN_COLS as u16 {
                let addr = screen_to_address(x, y);
                assert_eq!(address_to_screen(addr), (x, y));
            }
        }
    }

    #[test]
    fn only_declared_mmio_is_read_only() {
        assert!(is_read_only_mmio(INTERCALARY_DRIFT_LO));
        assert!(is_read_only_mmio(HEAD_DZ));
        assert!(!is_read_only_mmio(SO4_OMEGA_XY));
        assert!(!is_read_only_mmio(ACOUSTIC_EXCITATION_START));
    }
}