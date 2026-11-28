export const FDTD_GRID_WIDTH = 160;
export const FDTD_GRID_HEIGHT = 80;
export const FDTD_GRID_CELLS = FDTD_GRID_WIDTH * FDTD_GRID_HEIGHT;
export const FDTD_PML_LAYERS = 6;
export const FDTD_INTERIOR_X_MIN = FDTD_PML_LAYERS;
export const FDTD_INTERIOR_X_MAX = FDTD_GRID_WIDTH - FDTD_PML_LAYERS - 1;
export const FDTD_INTERIOR_Y_MIN = FDTD_PML_LAYERS;
export const FDTD_INTERIOR_Y_MAX = FDTD_GRID_HEIGHT - FDTD_PML_LAYERS - 1;
export const FDTD_CFL_MAX = 0.6929;
export const FDTD_PHYSICS_RATE_HZ = 24_000;
export const FDTD_AUDIO_BLOCK_FRAMES = 128;
export const FDTD_PREVIEW_WIDTH = 80;
export const FDTD_PREVIEW_HEIGHT = 40;
export const FDTD_PREVIEW_CELLS = FDTD_PREVIEW_WIDTH * FDTD_PREVIEW_HEIGHT;

export const LU12_BASE_FREQ_HZ = 261.6256;
export const LU12_NOTES_PER_OCTAVE = 12;
export const LU12_OCTAVES = 5;
export const LU12_TABLE_LEN = LU12_NOTES_PER_OCTAVE * LU12_OCTAVES;

export const LU12_NAMES = Object.freeze([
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
] as const);

export const AcousticInstrument = Object.freeze({
  DIRAC_IMPULSE: 0,
  GUQIN_PLUCK: 1,
  BIANZHONG_ZHENGGU: 2,
  BIANZHONG_CEGU: 3,
} as const);
export type AcousticInstrument =
  (typeof AcousticInstrument)[keyof typeof AcousticInstrument];

export const ACOUSTIC_COMMAND_BYTES = 16;
export const ACOUSTIC_COMMAND_WORDS = 4;

export const AcousticCommandTag = Object.freeze({
  NOOP: 0,
  TRIGGER_EXCITATION: 1,
  SET_WAVE_C_Q88: 2,
  SET_DAMPING_Q88: 3,
  SET_EARS: 4,
  SET_WALL_DIFF3: 5,
  CLEAR_WALLS: 6,
  CLEAR_PRESSURE: 7,
  SET_MASTER_GAIN: 8,
  INJECT_PCM_SOURCE: 9,
  SET_COUPLED_EDGES: 10,
  INJECT_BOUNDARY_STRIP: 11,
  APPLY_R12_MASK: 12,
} as const);
export type AcousticCommandTag =
  (typeof AcousticCommandTag)[keyof typeof AcousticCommandTag];

export const FDTD_EDGE_LEFT = 1;
export const FDTD_EDGE_RIGHT = 2;
export const FDTD_EDGE_TOP = 4;
export const FDTD_EDGE_BOTTOM = 8;
export const FDTD_EDGE_MAX_LEN = 160;
export const FDTD_MIC_RING_SAMPLES = 2048;

/**
 * SharedArrayBuffer layout for zero-alloc multi-window FDTD boundary exchange:
 * 64B header + 4 outbound edges (each 160*2 f32) + 4 inbound edges (each 160*2 f32).
 */
export const FDTD_BOUNDARY_HEADER_BYTES = 64;
export const FDTD_BOUNDARY_EDGE_FLOATS = FDTD_EDGE_MAX_LEN * 2; // p[160] + vn[160]
export const FDTD_BOUNDARY_EDGE_BYTES = FDTD_BOUNDARY_EDGE_FLOATS * 4;
export const FDTD_BOUNDARY_SAB_BYTES =
  FDTD_BOUNDARY_HEADER_BYTES + 8 * FDTD_BOUNDARY_EDGE_BYTES;

export const ACOUSTIC_RING_PAYLOAD_BYTES = 131_072;
export const ACOUSTIC_TELEMETRY_HEADER_BYTES = 64;
export const ACOUSTIC_TELEMETRY_BYTES =
  ACOUSTIC_TELEMETRY_HEADER_BYTES + FDTD_PREVIEW_CELLS * 4;

/**
 * Round 12 full-resolution acoustic fields. The actual FDTD grid is
 * `FDTD_GRID_WIDTH x FDTD_GRID_HEIGHT` (160x80 = 12,800 cells); the pressure
 * pixel and particle occupancy buffers are one word/byte per physical cell.
 */
export const ACOUSTIC_PRESSURE_PIXELS = FDTD_GRID_CELLS;
export const ACOUSTIC_OCCUPANCY_BYTES = FDTD_GRID_CELLS;

/**
 * SharedArrayBuffer layout for the full-resolution acoustic field:
 * 64B seqlock header + 12,800 f32 pressure pixels + 12,800 u8 occupancy bytes.
 */
export const ACOUSTIC_PRESSURE_HEADER_BYTES = 64;
export const ACOUSTIC_PRESSURE_OFFSET = ACOUSTIC_PRESSURE_HEADER_BYTES;
export const ACOUSTIC_OCCUPANCY_OFFSET =
  ACOUSTIC_PRESSURE_OFFSET + ACOUSTIC_PRESSURE_PIXELS * 4;
export const ACOUSTIC_PRESSURE_SAB_BYTES =
  ACOUSTIC_OCCUPANCY_OFFSET + ACOUSTIC_OCCUPANCY_BYTES;

/** Int32 word indices in the pressure seqlock header. */
export const PRESSURE_HEADER_I32 = Object.freeze({
  SEQ: 0,
  BLOCK_COUNT: 1,
} as const);

/**
 * R12 C4 diffraction probe geometry. The plan's `x=48..191` assumed a 240-wide
 * field; the real grid is 160 wide, so the 144-probe line spans `x=16..159`
 * (still 144 probes) at `y=72`, inside the PML-free interior.
 */
export const ACOUSTIC_SOURCE_X = 72;
export const ACOUSTIC_SOURCE_Y = 42;
export const ACOUSTIC_PROBE_X_MIN = 16;
export const ACOUSTIC_PROBE_X_MAX = 159;
export const ACOUSTIC_PROBE_Y = 72;
export const ACOUSTIC_PROBE_COUNT = ACOUSTIC_PROBE_X_MAX - ACOUSTIC_PROBE_X_MIN + 1;

/** Pack `(kind, wordIndex, bits, seq)` into a 4-word APPLY_R12_MASK command. */
export function encodeR12MaskCommand(
  out: Uint32Array,
  kind: number,
  wordIndex: number,
  bits: number,
  seq: number,
): void {
  out[0] = AcousticCommandTag.APPLY_R12_MASK >>> 0;
  out[1] = (((kind & 1) << 16) | (wordIndex & 0xffff)) >>> 0;
  out[2] = bits & 0xffff;
  out[3] = seq & 0xffff;
}

/** Int32 word indices in the 64-byte telemetry header. */
export const TELEMETRY_I32 = Object.freeze({
  SEQ: 0,
  BLOCK_COUNT: 1,
  ACTIVE_VOICES: 2,
  DROPPED_CMDS: 3,
  XRUN_COUNT: 4,
  SAMPLE_RATE: 5,
  READY_FLAG: 6,
} as const);

/** Float32 word indices in the 64-byte telemetry header. */
export const TELEMETRY_F32 = Object.freeze({
  RMS_L: 8,
  RMS_R: 9,
  PEAK_ABS: 10,
  EFFECTIVE_LAMBDA: 11,
  LAST_BLOCK_US: 12,
  DAMPING_GAMMA: 13,
} as const);

/** Spatial RAM (0x3000..0x5FFF) spans y=48..95 of the 256x128 screen. */
export const SPATIAL_VM_ROWS = 48;
export const SPATIAL_VM_COLS = 256;
export const FDTD_WALL_PROJECT_Y_MIN = 30;
export const FDTD_WALL_PROJECT_Y_MAX = 59;

export function encodeAcousticCommand(
  out: Uint32Array,
  tag: AcousticCommandTag,
  arg0 = 0,
  arg1 = 0,
  arg2 = 0,
): void {
  out[0] = tag >>> 0;
  out[1] = arg0 >>> 0;
  out[2] = arg1 >>> 0;
  out[3] = arg2 >>> 0;
}

export function packEarCoordQ88(x: number, y: number): number {
  const qx = Math.max(0, Math.min(0xffff, Math.round(x * 256)));
  const qy = Math.max(0, Math.min(0xffff, Math.round(y * 256)));
  return ((qy & 0xffff) << 16) | (qx & 0xffff);
}

export function unpackEarCoordQ88(packed: number): { readonly x: number; readonly y: number } {
  const qx = packed & 0xffff;
  const qy = (packed >>> 16) & 0xffff;
  return { x: qx / 256, y: qy / 256 };
}

export const EMPTY_WALL_DIFF_ENTRY = 0xffff_ffff;

export function packWallDiffEntry(cellIndex: number, reflectanceU8: number): number {
  return (((reflectanceU8 & 0xff) << 16) | (cellIndex & 0xffff)) >>> 0;
}

/**
 * Project VM spatial field RAM (0x3000..0x5FFF, 256x48 words) onto the 160x80
 * FDTD wall reflectance grid [0.0..1.0].
 *
 * Both 256x128 and 160x80 have an exact 2:1 aspect ratio (1.6x scale).
 * A FDTD cell (gx, gy) in gy=30..59 is marked solid if any VM row inside its
 * y-bucket has all sx solid (density >= 128) OR any VM column inside its x-bucket
 * has all sy solid. This preserves 1-char thin walls watertight while ensuring
 * carving 1-2 VM characters immediately opens a Huygens diffraction aperture.
 */
export function projectSpatialRamToFdtdWalls(
  ram: Uint16Array,
  outReflectance: Float32Array,
  scratchRowCoverage?: Uint8Array,
): void {
  if (outReflectance.length < FDTD_GRID_CELLS) {
    throw new RangeError(`outReflectance must have >= ${FDTD_GRID_CELLS} elements`);
  }
  outReflectance.fill(0);
  const FIELD_START_ADDR = 0x3000;

  for (let gy = FDTD_WALL_PROJECT_Y_MIN; gy <= FDTD_WALL_PROJECT_Y_MAX; gy += 1) {
    const sy0 = Math.max(48, Math.ceil((gy * 128) / FDTD_GRID_HEIGHT));
    const sy1 = Math.min(95, Math.ceil(((gy + 1) * 128) / FDTD_GRID_HEIGHT) - 1);
    const rowBase = gy * FDTD_GRID_WIDTH;

    for (let gx = FDTD_INTERIOR_X_MIN; gx <= FDTD_INTERIOR_X_MAX; gx += 1) {
      const sx0 = Math.ceil((gx * SPATIAL_VM_COLS) / FDTD_GRID_WIDTH);
      const sx1 = Math.min(
        SPATIAL_VM_COLS - 1,
        Math.ceil(((gx + 1) * SPATIAL_VM_COLS) / FDTD_GRID_WIDTH) - 1,
      );

      let maxSolidDensity = 0;
      let anyRowFull = false;
      for (let sy = sy0; sy <= sy1; sy += 1) {
        const vmRowBase = FIELD_START_ADDR + (sy - 48) * SPATIAL_VM_COLS;
        let rowSolid = true;
        let rowMax = 0;
        for (let sx = sx0; sx <= sx1; sx += 1) {
          const density = (ram[vmRowBase + sx] ?? 0) & 0xff;
          if (density < 128) {
            rowSolid = false;
          } else if (density > rowMax) {
            rowMax = density;
          }
        }
        if (rowSolid) {
          anyRowFull = true;
          if (rowMax > maxSolidDensity) maxSolidDensity = rowMax;
        }
      }

      let anyColFull = false;
      if (!anyRowFull) {
        for (let sx = sx0; sx <= sx1; sx += 1) {
          let colSolid = true;
          let colMax = 0;
          for (let sy = sy0; sy <= sy1; sy += 1) {
            const addr = FIELD_START_ADDR + (sy - 48) * SPATIAL_VM_COLS + sx;
            const density = (ram[addr] ?? 0) & 0xff;
            if (density < 128) {
              colSolid = false;
              break;
            }
            if (density > colMax) colMax = density;
          }
          if (colSolid) {
            anyColFull = true;
            if (colMax > maxSolidDensity) maxSolidDensity = colMax;
          }
        }
      }

      if (anyRowFull || anyColFull) {
        outReflectance[rowBase + gx] = maxSolidDensity >= 180 ? 1.0 : maxSolidDensity / 255.0;
      }
    }
  }
  void scratchRowCoverage;
}

/* ------------------------------------------------------------------------- *
 * Round 12 door / wall mask ABI
 *
 * The mask bits use R12 logical coordinates, not FDTD physical cells. A single
 * pure conversion turns a logical bit into an FDTD `(x, y)` cell inside the PML
 * interior, so the Rust side never re-interprets coordinates. Bit 0 is the
 * left-most column of each region; `1` is a solid wall and `0` an open door.
 * ------------------------------------------------------------------------- */

/** 48 door columns (`R12_DOOR_MASK_0..2`, one bit per column). */
export const R12_DOOR_COL_START = 56;
export const R12_DOOR_COL_COUNT = 48;
/** Horizontal door band row inside the PML interior (`6..73`). */
export const R12_DOOR_ROW = 56;
export const R12_DOOR_WORD_COUNT = 3;

/** 8 wall cells packed into the low 4 bits of `R12_WALL_MASK_0..1`. */
export const R12_WALL_COL_START = 104;
export const R12_WALL_CELL_COUNT = 8;
export const R12_WALL_ROW = 56;
export const R12_WALL_WORD_COUNT = 2;
export const R12_WALL_BITS_PER_WORD = 4;

export interface R12Cell {
  readonly x: number;
  readonly y: number;
}

/** FDTD cell for door-mask bit `bit` (0..47), saturated to the mask. */
export function r12DoorBitToCell(bit: number): R12Cell {
  const b = Math.max(0, Math.min(R12_DOOR_COL_COUNT - 1, bit | 0));
  return { x: R12_DOOR_COL_START + b, y: R12_DOOR_ROW };
}

/** FDTD cell for wall-mask bit `bit` (0..7), saturated to the mask. */
export function r12WallBitToCell(bit: number): R12Cell {
  const b = Math.max(0, Math.min(R12_WALL_CELL_COUNT - 1, bit | 0));
  return { x: R12_WALL_COL_START + b, y: R12_WALL_ROW };
}

/** Word index (0..2) that stores door bit `bit`. */
export function r12DoorWordOf(bit: number): number {
  return (bit / 16) | 0;
}

/** Word index (0..1) that stores wall bit `bit` (4 bits per word). */
export function r12WallWordOf(bit: number): number {
  return (bit / R12_WALL_BITS_PER_WORD) | 0;
}

/**
 * Read door solidity from a 3-word door mask bank. Out-of-range bits read as
 * solid (`true`) so a missing column is never an accidental aperture.
 */
export function readR12DoorSolid(doorMasks: Uint16Array, bit: number): boolean {
  if (bit < 0 || bit >= R12_DOOR_COL_COUNT) return true;
  const word = doorMasks[r12DoorWordOf(bit)] ?? 0;
  return ((word >> (bit & 15)) & 1) === 1;
}

/** Set door solidity (`1` = wall, `0` = opening) in a 3-word bank. */
export function writeR12DoorSolid(doorMasks: Uint16Array, bit: number, solid: boolean): void {
  if (bit < 0 || bit >= R12_DOOR_COL_COUNT) return;
  const word = r12DoorWordOf(bit);
  const mask = 1 << (bit & 15);
  const prev = doorMasks[word] ?? 0;
  doorMasks[word] = solid ? prev | mask : prev & ~mask;
}

/** Read wall solidity from a 2-word wall mask bank (low 4 bits per word). */
export function readR12WallSolid(wallMasks: Uint16Array, bit: number): boolean {
  if (bit < 0 || bit >= R12_WALL_CELL_COUNT) return true;
  const word = wallMasks[r12WallWordOf(bit)] ?? 0;
  return ((word >> (bit & (R12_WALL_BITS_PER_WORD - 1))) & 1) === 1;
}

/** Set wall solidity (`1` = wall, `0` = opening) in a 2-word bank. */
export function writeR12WallSolid(wallMasks: Uint16Array, bit: number, solid: boolean): void {
  if (bit < 0 || bit >= R12_WALL_CELL_COUNT) return;
  const word = r12WallWordOf(bit);
  const mask = 1 << (bit & (R12_WALL_BITS_PER_WORD - 1));
  const prev = wallMasks[word] ?? 0;
  wallMasks[word] = solid ? prev | mask : prev & ~mask;
}

/**
 * Three-zone instrument mapping (R12 C2): left third guqin, middle third
 * bianzhong (正鼓/侧鼓 alternating by parity), right third a single Dirac
 * impulse with no lu pitch. `luIndex = (x + y) mod 12` for tonal zones.
 */
export function chooseR12Instrument(
  gridX: number,
  gridY: number,
): { readonly instrument: AcousticInstrument; readonly luIndex: number } {
  const third = FDTD_GRID_WIDTH / 3;
  const luIndex = ((gridX + gridY) % LU12_NOTES_PER_OCTAVE + LU12_NOTES_PER_OCTAVE) %
    LU12_NOTES_PER_OCTAVE;
  if (gridX < third) {
    return { instrument: AcousticInstrument.GUQIN_PLUCK, luIndex };
  }
  if (gridX < third * 2) {
    const instrument =
      ((gridX + gridY) & 1) === 0
        ? AcousticInstrument.BIANZHONG_ZHENGGU
        : AcousticInstrument.BIANZHONG_CEGU;
    return { instrument, luIndex };
  }
  return { instrument: AcousticInstrument.DIRAC_IMPULSE, luIndex: 0 };
}
