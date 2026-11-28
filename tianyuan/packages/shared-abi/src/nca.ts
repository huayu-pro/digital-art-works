import { RD_GLYPH_COUNT, GlyphEra } from "./optics.ts";

export const NCA_GRID_WIDTH = 160;
export const NCA_GRID_HEIGHT = 90;
export const NCA_GRID_CELLS = NCA_GRID_WIDTH * NCA_GRID_HEIGHT;

export const NCA_CHANNELS = 16;
export const NCA_VISIBLE_CHANNELS = 4;
export const NCA_HIDDEN_CHANNELS = 12;
export const NCA_PERCEPTION_CHANNELS = 48;
export const NCA_HIDDEN_DIM = 96;

export const NCA_W1_FLOATS = NCA_HIDDEN_DIM * NCA_PERCEPTION_CHANNELS; // 4,608
export const NCA_B1_FLOATS = NCA_HIDDEN_DIM; // 96
export const NCA_W2_FLOATS = NCA_CHANNELS * NCA_HIDDEN_DIM; // 1,536
export const NCA_B2_FLOATS = NCA_CHANNELS; // 16
export const NCA_PARAM_COUNT =
  NCA_W1_FLOATS + NCA_B1_FLOATS + NCA_W2_FLOATS + NCA_B2_FLOATS; // 6,256

export const NCA_WEIGHTS_MAGIC = 0x4e434131; // "NCA1"
export const NCA_WEIGHTS_VERSION = 1;
export const NCA_WEIGHTS_HEADER_BYTES = 64;
export const NCA_WEIGHTS_PAYLOAD_BYTES = NCA_PARAM_COUNT * 4; // 25,024
export const NCA_WEIGHTS_TOTAL_BYTES =
  NCA_WEIGHTS_HEADER_BYTES + NCA_WEIGHTS_PAYLOAD_BYTES; // 25,088

export const NCA_CELL_FLOATS = NCA_CHANNELS;
export const NCA_CELL_BYTES = NCA_CELL_FLOATS * 4; // 64
export const NCA_STATE_BYTES = NCA_GRID_CELLS * NCA_CELL_BYTES; // 921,600

export const NCA_FIRE_RATE_DEFAULT = 0.5;
export const NCA_ALIVE_THRESHOLD_DEFAULT = 0.1;
export const NCA_STEP_BUDGET_MS = 0.6;
export const NCA_RECOVERY_IOU_THRESHOLD = 0.82;

export const NCA_UNIFORM_BYTES = 64;
export const NCA_DAMAGE_UNIFORM_BYTES = 64;
export const NCA_COMPOSE_UNIFORM_BYTES = 32;

export const NcaDamageShape = Object.freeze({
  CIRCLE: 0,
  LINE: 1,
  RECT: 2,
} as const);
export type NcaDamageShape = (typeof NcaDamageShape)[keyof typeof NcaDamageShape];

export const NCA_UNIFORM_LAYOUT = Object.freeze({
  gridWidth: 0,
  gridHeight: 4,
  stepIndex: 8,
  flags: 12,
  seedLo: 16,
  seedHi: 20,
  streamLo: 24,
  streamHi: 28,
  fireRate: 32,
  aliveThreshold: 36,
  stepScale: 40,
  scarDecay: 44,
  pad: 48,
});

export const NCA_DAMAGE_UNIFORM_LAYOUT = Object.freeze({
  gridWidth: 0,
  gridHeight: 4,
  shapeKind: 8,
  seed: 12,
  p0x: 16,
  p0y: 20,
  p1x: 24,
  p1y: 28,
  radius: 32,
  scarAmplitude: 36,
  pad0: 40,
  pad1: 44,
  pad2: 48,
  pad3: 52,
  pad4: 56,
  pad5: 60,
});

export const NCA_COMPOSE_UNIFORM_LAYOUT = Object.freeze({
  ncaWidth: 0,
  ncaHeight: 4,
  fieldWidth: 8,
  fieldHeight: 12,
  blendWeight: 16,
  polarity: 20,
  scarGlow: 24,
  pad: 28,
});

export const DYNAMIC_ASEMIC_GLYPH_OFFSET = RD_GLYPH_COUNT; // 2432
export const DYNAMIC_ASEMIC_SLOT_COUNT = 128;
export const DYNAMIC_ASEMIC_ATLAS_LAYER = GlyphEra.SONG; // 2
export const DYNAMIC_ASEMIC_ATLAS_OFFSET = 512;

export function decodeAsemicEntropyWord(word: number): number {
  return (word & 0xffff) / 0xffff;
}

export function encodeAsemicEntropyWord(entropy: number): number {
  const clamped = Math.max(0.0, Math.min(1.0, Number.isFinite(entropy) ? entropy : 0.0));
  return Math.round(clamped * 0xffff) & 0xffff;
}
