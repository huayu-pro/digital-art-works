export const GLYPH_CELL_WIDTH = 8;
export const GLYPH_CELL_HEIGHT = 16;
export const GLYPH_CELL_PIXELS = GLYPH_CELL_WIDTH * GLYPH_CELL_HEIGHT;
export const MSDF_ATLAS_CELL_SIZE = 64;
export const MSDF_ATLAS_RANGE_EM = 0.125;
export const MSDF_ATLAS_COLUMNS = 16;
export const MSDF_ATLAS_ROWS = 40;
export const MSDF_ATLAS_WIDTH = MSDF_ATLAS_COLUMNS * MSDF_ATLAS_CELL_SIZE;
export const MSDF_ATLAS_HEIGHT = MSDF_ATLAS_ROWS * MSDF_ATLAS_CELL_SIZE;
export const MSDF_ATLAS_LAYER_COUNT = 6;
export const MSDF_ATLAS_GLYPH_CAPACITY = MSDF_ATLAS_COLUMNS * MSDF_ATLAS_ROWS;
export const BOX_DRAWING_CODEPOINTS = Object.freeze([
  0x2554, 0x2550, 0x2557, 0x2551, 0x255a, 0x255d, 0x250c, 0x2500,
  0x2510, 0x2502, 0x2514, 0x2518, 0x251c, 0x2524, 0x252c, 0x2534, 0x253c,
] as const);
export const BRAILLE_FIRST_CODEPOINT = 0x2800;
export const BRAILLE_LAST_CODEPOINT = 0x28ff;
export const CORE_HANZI_COUNT = 512;
export const NUMERIC_GLYPHS = Object.freeze("0123456789ABCDEF".split(""));
export const RD_L1_GLYPH_COUNT = 95 + BOX_DRAWING_CODEPOINTS.length + 256;
export const RD_GLYPH_COUNT = 16 + RD_L1_GLYPH_COUNT + CORE_HANZI_COUNT * 4;export const RD_ASCII_GLYPH_OFFSET = 16;
export const RD_BOX_GLYPH_OFFSET = RD_ASCII_GLYPH_OFFSET + 95;
export const RD_BRAILLE_GLYPH_OFFSET = RD_BOX_GLYPH_OFFSET + BOX_DRAWING_CODEPOINTS.length;
export const RD_HANZI_GLYPH_OFFSET = RD_BRAILLE_GLYPH_OFFSET + 256;

export const OPTICS_ABI_VERSION = 1;
export const OPTICS_ATLAS_MAGIC = 0x544d5346;
export const GLYPH_RD_LUT_MAGIC = 0x5447524c;
export const GLYPH_RD_LUT_HEADER_BYTES = 64;
export const GLYPH_RD_FEATURE_BYTES = 96;
export const GLYPH_RD_RECORD_BYTES = 224;
export const QUANTIZED_CELL_BYTES = 16;
export const OPTICS_UNIFORM_BYTES = 64;
export const VRAM_BUDGET_BYTES = 320 * 1024 * 1024;
export const DEFAULT_LAMBDA_EDGE = 0.125;
export const DEFAULT_LAMBDA_RATE = 0.003;
export const DEFAULT_FEATURE_SCALE = 1024;
export const DEFAULT_SCORE_SCALE = 1_000_000;
export const RD_CANDIDATE_LIMIT = 16;
export const RD_MEAN_BUCKETS = 16;
export const RD_BUCKET_GLYPH_CAPACITY = 64;
export const RD_BUCKET_STRIDE = RD_BUCKET_GLYPH_CAPACITY + 1;

export const GlyphEra = Object.freeze({
  NUMERIC: 0,
  ASCII: 1,
  SONG: 2,
  SEAL: 3,
  BRONZE: 4,
  ORACLE: 5,
});
export type GlyphEra = (typeof GlyphEra)[keyof typeof GlyphEra];

/** All offsets are byte offsets in little-endian host and GPU buffers. */
export const QUANTIZED_CELL_LAYOUT = Object.freeze({
  glyphId: { byteOffset: 0, bytes: 4, type: "u32" },
  angle: { byteOffset: 4, bytes: 2, type: "unorm16" },
  confidence: { byteOffset: 6, bytes: 1, type: "unorm8" },
  reserved: { byteOffset: 7, bytes: 1, type: "u8" },
  fractureSeed: { byteOffset: 8, bytes: 4, type: "u32" },
  cost: { byteOffset: 12, bytes: 4, type: "f32" },
});

export const OPTICS_FIELD_WIDTH = 512;
export const OPTICS_FIELD_HEIGHT = 256;
export const RC_CASCADE_COUNT = 4;
export const RC_BASE_PROBE_SPACING = 2;
export const RC_BASE_ANGULAR_DIRS = 4;
export const RC_MAX_ALBEDO = 0.75;
export const JFA_JUMP_PASSES = 9;

export const SCENE_CELL_OPTICS_BYTES = 48;
export const JFA_UNIFORM_BYTES = 32;
export const RC_UNIFORM_BYTES = 64;
export const VM_FUSION_UNIFORM_BYTES = 48;
export const SPECTRAL_TONEMAP_UNIFORM_BYTES = 32;

export const SpatialMaterial = Object.freeze({
  PINE_SOOT_INK: 0,
  XUAN_PAPER: 1,
  CINNABAR_HGS: 2,
  AZURITE_CUCO3: 3,
  GOLD_LEAF_AU: 4,
} as const);
export type SpatialMaterial = (typeof SpatialMaterial)[keyof typeof SpatialMaterial];

export function packSpatialWallWord(
  density: number,
  material: SpatialMaterial,
  emissive: boolean,
  intensity = 15,
): number {
  return (
    (density & 0xff) |
    ((material & 0x07) << 8) |
    ((emissive ? 1 : 0) << 11) |
    ((intensity & 0x0f) << 12)
  );
}

export const GLYPH_RD_RECORD_LAYOUT = Object.freeze({
  glyphId: 0, codepoint: 4, layer: 8, atlasIndex: 12,
  means: 16, variances: 48, tensor: 80, features: 92,
  rateQ: 116, mean: 120, variance: 124, reserved: 128,
});

export interface GlyphLutRecord {
  readonly glyphId: number;
  readonly codepoint: number;
  readonly layer: number;
  readonly atlasIndex: number;
  readonly means: Uint16Array;
  readonly variances: Uint16Array;
  readonly tensor: readonly [number, number, number];
  readonly features: Float32Array;
  readonly rateQ: number;
  readonly reserved: number;
  readonly mean: number;
  readonly variance: number;
}

export interface OpticsFrameParameters {
  readonly polarity: number;
  readonly wear: number;
  readonly lambdaEdge: number;
  readonly lambdaRate: number;
  readonly activeLayer: number;
}

export function decodePolarityWord(word: number): number {
  return (word & 0xffff) / 0xffff;
}

export function hashFractureSeed(cellIndex: number, glyphId: number, epoch = 0): number {
  let x = (cellIndex ^ Math.imul(glyphId + 1, 0x9e3779b1) ^ epoch) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}

/** Round 12 acoustic-wear sidecar cell: 16 bytes (`scratch, pressure, seed, flags`). */
export const ACOUSTIC_WEAR_CELL_BYTES = 16;
export const ACOUSTIC_WEAR_SCRATCH_OFFSET = 0;
export const ACOUSTIC_WEAR_PRESSURE_OFFSET = 4;
export const ACOUSTIC_WEAR_SEED_OFFSET = 8;
export const ACOUSTIC_WEAR_FLAGS_OFFSET = 12;
export const ACOUSTIC_WEAR_FLAG_ACTIVE = 1;
export const ACOUSTIC_WEAR_FLAG_DOUBLE_CLICK = 2;
/** Double-click scratch envelope length, in frames. */
export const ACOUSTIC_WEAR_ENVELOPE_FRAMES = 30;
/** R12 main entry aperture for the acoustic scratch depth-of-field. */
export const ACOUSTIC_WEAR_F_NUMBER = 8.0;

/**
 * Round 13 editorial layer: an independent MSDF typesetting canvas above the
 * world view. Glyph tiles come from Noto Serif SC through msdfgen at
 * `EDITORIAL_ATLAS_PX_PER_EM` texels per em with a `EDITORIAL_ATLAS_RANGE_EM`
 * distance range, shelf-packed `EDITORIAL_ATLAS_WIDTH` texels wide with a
 * zero-valued gutter.
 */
export const EDITORIAL_ATLAS_PX_PER_EM = 48;
export const EDITORIAL_ATLAS_RANGE_EM = 0.25;
export const EDITORIAL_ATLAS_TILE_SIZE = 96;
export const EDITORIAL_ATLAS_WIDTH = 2048;
export const EDITORIAL_ATLAS_GUTTER = 2;
/** One instance = rect(4) + uv-or-params(4) + rgba(4) + kind, p0, p1, group. */
export const EDITORIAL_INSTANCE_FLOATS = 16;
export const EDITORIAL_INSTANCE_BYTES = EDITORIAL_INSTANCE_FLOATS * 4;
export const EDITORIAL_MAX_INSTANCES = 4096;
/** (css width, css height, dpr, time), reveal (cx, half width, feather, enabled), (layer alpha, night polarity, 0, 0). */
export const EDITORIAL_UNIFORM_BYTES = 48;
export const EditorialPrimitive = Object.freeze({
  GLYPH: 0,
  RULE: 1,
  RING: 2,
  DISC: 3,
  TRIANGLE: 4,
  VEIL: 5,
  VELLUM: 6,
} as const);
export type EditorialPrimitive = (typeof EditorialPrimitive)[keyof typeof EditorialPrimitive];
/** Instance group whose coverage is masked by the atlas unfold. */
export const EDITORIAL_GROUP_ATLAS = 1;
/** Instance group of the Round 14 vellum sheets (world-sampling paper). */
export const EDITORIAL_GROUP_VELLUM = 2;

/**
 * Round 14 causal-thread GPU contract. Each event is 64 B (16 u32 words), so a
 * full 8,192-event ring readback is exactly 524,288 B.
 */
export const CAUSAL_EVENT_CAPACITY = 8192;
export const CAUSAL_EVENT_BYTES = 64;
export const CAUSAL_EVENT_WORDS = CAUSAL_EVENT_BYTES / 4;
export const CAUSAL_READBACK_BYTES = CAUSAL_EVENT_CAPACITY * CAUSAL_EVENT_BYTES;
/** Words 0..11 carry data; 12..15 reserve for the classification output. */
export const CAUSAL_EVENT_DATA_WORDS = 12;
