/**
 * Round 11 — four 《营造法式》 architectural presets.
 *
 * This module only *declares* each preset: its id, name, component signature,
 * stroke direction and the deterministic spatial-field plan. The real walls are
 * still written by TIANYUAN-16 instructions in `boot_kernel.asm`; the plan here
 * is the CPU reference used to prove determinism, distinctness and that every
 * write stays inside `0x3000..0x5FFF`.
 */

import {
  SpatialMaterial,
  packSpatialWallWord,
  STRATA_PRESET_MAX,
  STRATA_PRESET_MIN,
} from "@tianyuan/shared-abi";

export type BrushDirection = "forward" | "hemp" | "unravel" | "raindrop";

export interface ArchitecturalPreset {
  readonly id: number;
  readonly name: string;
  /** Human-readable构件签名 used by tests and debug overlays. */
  readonly signature: string;
  readonly brush: BrushDirection;
  readonly asmRoutine: string;
}

export const ARCHITECTURAL_PRESETS: readonly ArchitecturalPreset[] = Object.freeze([
  {
    id: 0,
    name: "太液回廊",
    signature: "courtyard:2-lintel+2-colonnade+2-lantern",
    brush: "forward",
    asmRoutine: "build_courtyard_walls",
  },
  {
    id: 1,
    name: "明堂辟雍",
    signature: "corridor:4-colonnade+3-gate+side-aisle",
    brush: "hemp",
    asmRoutine: "build_preset_corridor",
  },
  {
    id: 2,
    name: "浑天仪象",
    signature: "pavilion:stacked-railing+window-grid+eaves",
    brush: "unravel",
    asmRoutine: "build_preset_pavilion",
  },
  {
    id: 3,
    name: "空山石室",
    signature: "waterside:low-rail+piers+zigzag-bridge",
    brush: "raindrop",
    asmRoutine: "build_preset_waterside",
  },
] as const);

export function presetById(id: number): ArchitecturalPreset {
  const clamped = Math.max(STRATA_PRESET_MIN, Math.min(STRATA_PRESET_MAX, Math.trunc(id)));
  return ARCHITECTURAL_PRESETS[clamped]!;
}

export const SPATIAL_FIELD_WORDS = 0x3000; // 0x3000..0x5FFF
export const SPATIAL_FIELD_BASE = 0x3000;
export const SPATIAL_FIELD_FIRST_ROW = 48; // 0x3000 >> 8

function fieldIndex(x: number, y: number): number {
  // Field-relative index: screen row 48 maps to word 0 (address 0x3000).
  return (((y - SPATIAL_FIELD_FIRST_ROW) & 0xff) << 8) | (x & 0xff);
}

const INK_WALL = packSpatialWallWord(220, SpatialMaterial.PINE_SOOT_INK, false, 15);
const PAPER_WALL = packSpatialWallWord(180, SpatialMaterial.XUAN_PAPER, false, 15);
const CINNABAR_LANTERN = packSpatialWallWord(255, SpatialMaterial.CINNABAR_HGS, true, 14);
const GOLD_LANTERN = packSpatialWallWord(255, SpatialMaterial.GOLD_LEAF_AU, true, 12);
const AZURITE_TRIM = packSpatialWallWord(200, SpatialMaterial.AZURITE_CUCO3, false, 13);

interface FieldBuilder {
  readonly words: Uint16Array;
}

function newField(): FieldBuilder {
  return { words: new Uint16Array(SPATIAL_FIELD_WORDS) };
}

function put(builder: FieldBuilder, x: number, y: number, word: number): void {
  if (x < 0 || x > 255 || y < 48 || y > 95) return;
  builder.words[fieldIndex(x, y)] = word;
}

function run(builder: FieldBuilder, y: number, x0: number, x1: number, word: number): void {
  for (let x = x0; x <= x1; x++) put(builder, x, y, word);
}

function column(builder: FieldBuilder, x: number, y0: number, y1: number, word: number): void {
  for (let y = y0; y <= y1; y++) put(builder, x, y, word);
}

function carve(builder: FieldBuilder, y: number, x0: number, x1: number): void {
  for (let x = x0; x <= x1; x++) put(builder, x, y, 0);
}

/** Preset 0 mirrors `build_courtyard_walls` exactly. */
function buildCourtyard(builder: FieldBuilder): void {
  run(builder, 54, 64, 191, INK_WALL);
  run(builder, 82, 64, 191, INK_WALL);
  carve(builder, 54, 124, 131);
  column(builder, 64, 54, 82, INK_WALL);
  column(builder, 191, 54, 82, INK_WALL);
  put(builder, 88, 68, CINNABAR_LANTERN);
  put(builder, 89, 68, CINNABAR_LANTERN);
  put(builder, 168, 68, GOLD_LANTERN);
  put(builder, 169, 68, GOLD_LANTERN);
}

/** Preset 1: continuous colonnade + side aisles + multiple doorways. */
function buildCorridor(builder: FieldBuilder): void {
  for (const x of [48, 96, 144, 192]) column(builder, x, 48, 88, INK_WALL);
  run(builder, 48, 48, 192, INK_WALL);
  run(builder, 88, 48, 192, INK_WALL);
  for (const y of [62, 76]) {
    run(builder, y, 48, 192, PAPER_WALL);
    carve(builder, y, 72, 79);
    carve(builder, y, 120, 127);
    carve(builder, y, 168, 175);
  }
  // Side aisles (azurite trim) emphasise mid-ground occlusion.
  column(builder, 70, 50, 86, AZURITE_TRIM);
  column(builder, 170, 50, 86, AZURITE_TRIM);
  put(builder, 120, 68, CINNABAR_LANTERN);
  put(builder, 136, 68, GOLD_LANTERN);
}

/** Preset 2: stacked railings, window lattice and projecting eaves (vertical brush). */
function buildPavilion(builder: FieldBuilder): void {
  for (const y of [52, 60, 68, 76, 84]) {
    run(builder, y, 70, 185, y === 84 ? INK_WALL : PAPER_WALL);
  }
  for (const x of [70, 94, 118, 142, 166, 185]) {
    column(builder, x, 52, 84, INK_WALL);
  }
  // Window grid: short azurite stitches between railing rows.
  for (const y of [56, 64, 72, 80]) {
    for (let x = 74; x <= 181; x += 6) put(builder, x, y, AZURITE_TRIM);
  }
  // Projecting eave caps.
  run(builder, 50, 62, 193, INK_WALL);
  put(builder, 100, 54, CINNABAR_LANTERN);
  put(builder, 150, 54, GOLD_LANTERN);
}

/** Preset 3: low waterside railing, cross-water piers and a zigzag bridge. */
function buildWaterside(builder: FieldBuilder): void {
  run(builder, 90, 40, 215, INK_WALL); // waterline
  run(builder, 86, 40, 215, PAPER_WALL); // low railing
  for (let x = 48; x <= 208; x += 20) column(builder, x, 78, 90, INK_WALL); // piers
  // Zigzag bridge deck.
  let y = 78;
  for (let x = 56; x <= 200; x += 12) {
    run(builder, y, x, Math.min(x + 10, 200), PAPER_WALL);
    y += (x % 24) === 0 ? -3 : 3;
    if (y < 70) y = 70;
    if (y > 82) y = 82;
  }
  put(builder, 92, 74, CINNABAR_LANTERN);
  put(builder, 164, 80, GOLD_LANTERN);
}

const BUILDERS: readonly ((builder: FieldBuilder) => void)[] = [
  buildCourtyard,
  buildCorridor,
  buildPavilion,
  buildWaterside,
];

/** Deterministic spatial-field plan for a preset (index 0 == address 0x3000). */
export function buildPresetSpatialField(preset: number): Uint16Array {
  const builder = newField();
  BUILDERS[presetById(preset).id]!(builder);
  return builder.words;
}

export interface PresetSignature {
  readonly preset: number;
  readonly nonEmptyWords: number;
  readonly cinnabar: number;
  readonly gold: number;
  readonly azurite: number;
  readonly hash: number;
}

/** Compact structural signature used to prove presets differ. */
export function presetSignature(preset: number): PresetSignature {
  const words = buildPresetSpatialField(preset);
  let nonEmpty = 0;
  let cinnabar = 0;
  let gold = 0;
  let azurite = 0;
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w !== 0) {
      nonEmpty += 1;
      const material = (w >> 8) & 7;
      if (material === SpatialMaterial.CINNABAR_HGS) cinnabar += 1;
      if (material === SpatialMaterial.GOLD_LEAF_AU) gold += 1;
      if (material === SpatialMaterial.AZURITE_CUCO3) azurite += 1;
    }
    hash = Math.imul(hash ^ w, 16777619) >>> 0;
  }
  return { preset, nonEmptyWords: nonEmpty, cinnabar, gold, azurite, hash };
}

/** True when every non-zero word lies inside 0x3000..0x5FFF with a legal encoding. */
export function isValidPresetSpatialField(preset: number): boolean {
  const words = buildPresetSpatialField(preset);
  if (words.length !== SPATIAL_FIELD_WORDS) return false;
  for (const w of words) {
    if (w === 0) continue;
    const material = (w >> 8) & 7;
    if (material > 4) return false; // only the five declared minerals
    const intensity = (w >> 12) & 0x0f;
    if (intensity === 0) return false;
  }
  return true;
}