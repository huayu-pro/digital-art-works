export const WORD_BITS = 16;
export const WORD_BYTES = 2;
export const ADDRESS_SPACE_WORDS = 32768;
export const ADDRESS_SPACE_BYTES = 65536;
export const ADDRESS_MASK = 0x7fff;
export const OPCODE_COUNT = 32;

export const CPSR_FAULT = 1 << 4;
export const CPSR_HALT = 1 << 5;

export const SCREEN_COLS = 256;
export const SCREEN_ROWS = 128;

export function addressToScreen(addr: number): { readonly x: number; readonly y: number } {
  const word = addr & ADDRESS_MASK;
  return { x: word & 0xff, y: (word >> 8) & 0x7f };
}

export function screenToAddress(x: number, y: number): number {
  return ((y & 0x7f) << 8) | (x & 0xff);
}

export interface MemoryRegion {
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly size: number;
}

function region(name: string, start: number, size: number): MemoryRegion {
  return Object.freeze({ name, start, end: start + size - 1, size });
}

export const MEMORY_REGIONS = Object.freeze({
  bootKernel: region("Boot Kernel & Live Bytecode", 0x0000, 0x2000),
  mmio: region("Hardware MMIO Registers", 0x2000, 0x0080),
  scratch: region("Instrument & Scope Scratch", 0x2080, 0x0f80),
  spatialField: region("Spatial Field Coupling", 0x3000, 0x3000),
  epigraphyHeap: region("Epigraphy Heap / CRDT Segment", 0x6000, 0x1c00),
  stack: region("Hardware Call Stack", 0x7c00, 0x0300),
  ivt: region("Interrupt Vector Table", 0x7f00, 0x0100),
});

export const BOOT_START = MEMORY_REGIONS.bootKernel.start;
export const BOOT_END = MEMORY_REGIONS.bootKernel.end;
export const MMIO_START = MEMORY_REGIONS.mmio.start;
export const MMIO_END = MEMORY_REGIONS.mmio.end;
export const SCRATCH_START = MEMORY_REGIONS.scratch.start;
export const FIELD_START = MEMORY_REGIONS.spatialField.start;
export const HEAP_START = MEMORY_REGIONS.epigraphyHeap.start;
export const STACK_START = MEMORY_REGIONS.stack.start;
export const STACK_END = MEMORY_REGIONS.stack.end;
export const STACK_INITIAL = STACK_END;
export const IVT_START = MEMORY_REGIONS.ivt.start;
export const IVT_END = MEMORY_REGIONS.ivt.end;

export const MMIO = Object.freeze({
  OPTICS_CASCADE_ATTEN: 0x2000,
  SO4_OMEGA_XY: 0x2001,
  SO4_OMEGA_XZ: 0x2002,
  SO4_OMEGA_XW: 0x2003,
  SO4_OMEGA_YZ: 0x2004,
  SO4_OMEGA_YW: 0x2005,
  SO4_OMEGA_ZW: 0x2006,
  SO4_W_SLICE: 0x2007,
  SCALE_LOG10: 0x2008,
  TDSE_HBAR_EFF: 0x2009,
  ASEMIC_ENTROPY: 0x200a,
  FDTD_WAVE_C: 0x200b,
  FDTD_DAMPING: 0x200c,
  POLARITY_INVERT: 0x200d,
  INTERCALARY_DRIFT_LO: 0x200e,
  INTERCALARY_DRIFT_HI: 0x200f,
  POINTER_X: 0x2010,
  POINTER_Y: 0x2011,
  POINTER_BTN: 0x2012,
  KEY_MASK: 0x2013,
  MIC_RMS: 0x2014,
  HEAD_DX: 0x2015,
  HEAD_DY: 0x2016,
  HEAD_DZ: 0x2017,
  // Round 11 five-strata depth controls. These live in the free gap before the
  // acoustic excitation block and are deliberately NOT part of the VM's eight
  // host-input slots (0x2010..0x2017): expanding that fixed array would change
  // `VM_FULL_STATE_BYTES` and the public time-travel/archival ABI. Host writes
  // them through `patchWord`, and the VM reads them as ordinary MMIO RAM.
  STRATA_SCROLL_X: 0x2018,
  STRATA_SCROLL_Y: 0x2019,
  STRATA_WIND_MM: 0x201a,
  STRATA_PRESET: 0x201b,
  ACOUSTIC_EXCITATION_START: 0x2020,
  ACOUSTIC_EXCITATION_END: 0x203f,
});

/** Host-authored, VM-readable five-strata registers (pointer/scroll/wind). */
export const STRATA_HOST_REGISTERS = Object.freeze([
  MMIO.STRATA_SCROLL_X,
  MMIO.STRATA_SCROLL_Y,
  MMIO.STRATA_WIND_MM,
] as const);

/** Supported Round 11 architectural preset ids (0..3). */
export const STRATA_PRESET_MIN = 0;
export const STRATA_PRESET_MAX = 3;
export const STRATA_PRESET_COUNT = STRATA_PRESET_MAX - STRATA_PRESET_MIN + 1;

export const SO4_OMEGA_REGISTERS = Object.freeze([
  MMIO.SO4_OMEGA_XY,
  MMIO.SO4_OMEGA_XZ,
  MMIO.SO4_OMEGA_XW,
  MMIO.SO4_OMEGA_YZ,
  MMIO.SO4_OMEGA_YW,
  MMIO.SO4_OMEGA_ZW,
] as const);

export const HOST_INPUT_REGISTERS = Object.freeze([
  MMIO.POINTER_X,
  MMIO.POINTER_Y,
  MMIO.POINTER_BTN,
  MMIO.KEY_MASK,
  MMIO.MIC_RMS,
  MMIO.HEAD_DX,
  MMIO.HEAD_DY,
  MMIO.HEAD_DZ,
] as const);

export const ACOUSTIC_CHANNELS = 16;
export const ACOUSTIC_WORDS = ACOUSTIC_CHANNELS * 2;

export const READ_ONLY_MMIO_RANGES = Object.freeze([
  Object.freeze({ start: MMIO.INTERCALARY_DRIFT_LO, end: MMIO.INTERCALARY_DRIFT_HI }),
  Object.freeze({ start: MMIO.POINTER_X, end: MMIO.HEAD_DZ }),
] as const);

export function isReadOnlyMmio(addr: number): boolean {
  return READ_ONLY_MMIO_RANGES.some((r) => addr >= r.start && addr <= r.end);
}

export function isMmio(addr: number): boolean {
  return addr >= MMIO_START && addr <= MMIO_END;
}

export function packAcousticControl(
  instrument: number,
  luIndex: number,
  octave: number,
  trigger: number,
  velocity: number,
): number {
  return (
    ((instrument & 0x0f) << 12) |
    ((luIndex & 0x3f) << 6) |
    ((octave & 0x07) << 3) |
    ((trigger & 0x01) << 2) |
    (velocity & 0x03)
  );
}

export function packAcousticPosition(x: number, y: number): number {
  return ((y & 0xff) << 8) | (x & 0xff);
}

/**
 * Round 12 extended MMIO window.
 *
 * These logical addresses live at `0xF030..0xF04B`, above the 15-bit VM address
 * mask (`ADDRESS_MASK = 0x7FFF`). They are deliberately NOT part of the 64 KiB
 * VM RAM: routing a raw `0xF030` through `ADDRESS_MASK` would alias it onto
 * `0x7030` inside the epigraphy heap. The VM host façade therefore owns an
 * independent `[u16; R12_EXT_MMIO_WORDS]` register bank and routes these
 * addresses before any masking. The bank is host/MMIO-only and is not exported
 * in `VM_FULL_STATE_BYTES`, so Polyglot/CRDT RAM hashes are unaffected.
 */
export const R12_EXT_MMIO_START = 0xf030;
export const R12_EXT_MMIO_END = 0xf04b;
export const R12_EXT_MMIO_WORDS = R12_EXT_MMIO_END - R12_EXT_MMIO_START + 1;

export const MMIO_EXT = Object.freeze({
  R12_DOOR_MASK_0: 0xf030,
  R12_DOOR_MASK_1: 0xf031,
  R12_DOOR_MASK_2: 0xf032,
  R12_WALL_MASK_0: 0xf033,
  R12_WALL_MASK_1: 0xf034,
  R12_MASK_SEQUENCE: 0xf035,
  // 0xF036..0xF04B reserved for later mask/acoustic controls.
} as const);

export const R12_EXT_MMIO_RESERVED_START = 0xf036;

/** True when `addr` addresses the Round 12 extended register bank. */
export function isR12ExtendedMmio(addr: number): boolean {
  return addr >= R12_EXT_MMIO_START && addr <= R12_EXT_MMIO_END;
}

/**
 * Zero-based index into the extended register bank, or `-1` when `addr` is not
 * in the window. Callers must check `isR12ExtendedMmio` first for hot paths.
 */
export function r12ExtendedIndex(addr: number): number {
  return isR12ExtendedMmio(addr) ? addr - R12_EXT_MMIO_START : -1;
}

export const Q8_8_SCALE = 256;
export const Q4_12_SCALE = 4096;

export function q8_8ToFloat(value: number): number {
  return (value << 16 >> 16) / Q8_8_SCALE;
}

export function q4_12ToFloat(value: number): number {
  return (value << 16 >> 16) / Q4_12_SCALE;
}