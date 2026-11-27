/**
 * 100% Original Hand-Sculpted Glyph Registry for 《流曦体 / LUMAIA 3.0》.
 *
 * Normalized glyph box:
 *   x in [0, advanceWidth]
 *   y in [0, 100] (ascender = 8, capTop = 14, baseline = 92, descender = 114)
 *
 * Inventory:
 *   - 26 Original Uppercase Latin Letters (A-Z)
 *   - 10 Original Numerals (0-9)
 *   - 10 Original Punctuation Marks (. , — · ! ? / & : ') + soft hyphen (-)
 *   - 6 Avant-Garde Monumental Chinese Hero Glyphs (炽, 明, 游, 野, 浮, 穹),
 *     each preceded by a verified 10x10 ASCII structural grid blueprint.
 *   - 68 Precision Kerning Pairs (KERNING_TABLE).
 *
 * Aesthetic laws:
 *   - Gentle 3-5 deg upward buoyancy on CJK horizontal beams
 *   - 4..7 normalized-unit breathing light-gaps at key intersections
 *   - Warm rounded droplet terminals (taperStart / taperEnd strictly in 0.35..1.0)
 *   - Staggered phaseOrder in [0.0, 1.0] for continuous silk-light unfurling
 */

import type { CubicStroke, GlyphDefinition, KerningTable } from './types';

type CubicSegmentTuple = readonly [number, number, number, number, number, number];

function seg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  phaseOrder: number,
  weightScale = 1.0,
  taperStart = 0.66,
  taperEnd = 0.66,
): CubicStroke {
  return {
    p0: [x0, y0],
    c1: [x1, y1],
    c2: [x2, y2],
    p3: [x3, y3],
    weightScale,
    taperStart,
    taperEnd,
    phaseOrder,
  };
}

/**
 * Organically curved bar with subtle sunlit arch (eliminating mechanical ruler stiffness).
 */
function bar(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bend: number,
  phaseOrder: number,
  weightScale = 0.96,
  taperStart = 0.72,
  taperEnd = 0.72,
): CubicStroke {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return {
    p0: [x0, y0],
    c1: [x0 + dx * 0.34 + nx * bend, y0 + dy * 0.34 + ny * bend],
    c2: [x0 + dx * 0.66 + nx * bend, y0 + dy * 0.66 + ny * bend],
    p3: [x1, y1],
    weightScale,
    taperStart,
    taperEnd,
    phaseOrder,
  };
}

/**
 * Emits a seamless C1 chain of contiguous CubicStrokes.
 * Internal joins use taper = 1.0 so cylindrical thickness and normals flow continuously
 * with zero pinch, while sequential phaseOrder unfurls the full curve in one unbroken wave.
 */
function chain(
  x0: number,
  y0: number,
  steps: readonly CubicSegmentTuple[],
  phaseStart: number,
  phaseEnd: number,
  weightScale = 1.0,
  taperStart = 0.68,
  taperEnd = 0.68,
): CubicStroke[] {
  const out: CubicStroke[] = [];
  const count = steps.length;
  let cx = x0;
  let cy = y0;

  for (let i = 0; i < count; i++) {
    const step = steps[i]!;
    const frac = count > 1 ? i / (count - 1) : 0;
    const phase = phaseStart + (phaseEnd - phaseStart) * frac;
    out.push({
      p0: [cx, cy],
      c1: [step[0], step[1]],
      c2: [step[2], step[3]],
      p3: [step[4], step[5]],
      weightScale,
      taperStart: i === 0 ? taperStart : 1.0,
      taperEnd: i === count - 1 ? taperEnd : 1.0,
      phaseOrder: phase,
    });
    cx = step[4];
    cy = step[5];
  }
  return out;
}

/**
 * Sculpted warm sunlit pearl ovoid dot whose hemispherical end-caps unite into a smooth
 * 3D alabaster/lapis droplet with spherical relief thickness and radial normals.
 */
function pearlDot(
  cx: number,
  cy: number,
  phaseOrder: number,
  weightScale = 1.18,
): CubicStroke {
  return {
    p0: [cx - 0.35, cy - 0.9],
    c1: [cx - 0.12, cy - 0.3],
    c2: [cx + 0.12, cy + 0.3],
    p3: [cx + 0.35, cy + 0.9],
    weightScale,
    taperStart: 1.0,
    taperEnd: 1.0,
    phaseOrder,
  };
}

export const GLYPH_REGISTRY: Readonly<Record<string, GlyphDefinition>> = {
  // =========================================================================
  // 26 ORIGINAL UPPERCASE LATIN LETTERS (A - Z)
  // Cap frame: y in [14..92] | Warm humanist proportions | 4..7 unit light-gaps
  // =========================================================================

  A: {
    char: 'A',
    advanceWidth: 74,
    strokes: [
      seg(10, 91, 20, 64, 29, 36, 36.5, 15, 0.0, 0.96, 0.68, 0.78),
      seg(38.5, 15, 46, 39, 55, 65, 65, 91, 0.28, 1.04, 0.78, 0.68),
      // Floating warm crossbar with 5-unit breathing light-gap on left
      bar(25, 64, 52, 63, -1.6, 0.64, 0.88, 0.72, 0.72),
    ],
    beads: [{ x: 37.5, y: 42, radius: 3.1, colorRole: 'saffron' }],
  },

  B: {
    char: 'B',
    advanceWidth: 68,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.04, 0.74, 0.74),
      // Upper sunlit bowl breathing 6 units off stem
      ...chain(
        20.5,
        16,
        [
          [46, 14.5, 56, 22, 56, 34],
          [56, 45, 46, 51.5, 21.5, 51.5],
        ],
        0.22,
        0.52,
        0.96,
        0.74,
        0.78,
      ),
      // Generous lower bowl
      ...chain(
        22,
        52,
        [
          [50, 51.5, 61, 60, 61, 73],
          [61, 85, 49, 92, 20.5, 91],
        ],
        0.56,
        0.92,
        1.0,
        0.78,
        0.74,
      ),
    ],
  },

  C: {
    char: 'C',
    advanceWidth: 72,
    strokes: [
      ...chain(
        61,
        26,
        [
          [52, 14, 34, 13, 22, 23],
          [10, 33, 9, 53, 12, 68],
          [16, 84, 32, 94, 49, 91],
          [56, 89, 61, 85, 64, 80],
        ],
        0.0,
        0.88,
        1.02,
        0.72,
        0.72,
      ),
    ],
  },

  D: {
    char: 'D',
    advanceWidth: 74,
    strokes: [
      bar(14, 15, 14, 91, -1.3, 0.0, 1.04, 0.74, 0.74),
      ...chain(
        21,
        15.5,
        [
          [48, 14.5, 64, 28, 65, 53],
          [66, 78, 48, 92, 21, 91],
        ],
        0.28,
        0.86,
        1.0,
        0.76,
        0.76,
      ),
    ],
  },

  E: {
    char: 'E',
    advanceWidth: 64,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.04, 0.74, 0.74),
      bar(20.5, 16, 56, 15, -1.2, 0.25, 0.94, 0.74, 0.74),
      bar(21.5, 52, 50, 51.5, -0.8, 0.52, 0.90, 0.74, 0.74),
      bar(20.5, 90, 58, 90, 1.3, 0.78, 0.96, 0.74, 0.74),
    ],
  },

  F: {
    char: 'F',
    advanceWidth: 60,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.04, 0.74, 0.74),
      bar(20.5, 16, 55, 15, -1.3, 0.34, 0.96, 0.74, 0.74),
      bar(21.5, 53, 48, 52, -0.9, 0.68, 0.90, 0.74, 0.74),
    ],
  },

  G: {
    char: 'G',
    advanceWidth: 76,
    strokes: [
      ...chain(
        63,
        25,
        [
          [53, 13, 34, 13, 22, 23],
          [10, 33, 9, 55, 13, 70],
          [18, 86, 35, 94, 52, 90],
          [61, 87, 66, 79, 66, 61],
        ],
        0.0,
        0.76,
        1.02,
        0.72,
        0.76,
      ),
      bar(42, 57, 64, 56.5, -0.9, 0.84, 0.92, 0.74, 0.74),
    ],
    beads: [{ x: 35, y: 57, radius: 3.1, colorRole: 'persimmon' }],
  },

  H: {
    char: 'H',
    advanceWidth: 74,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.02, 0.74, 0.74),
      bar(60, 15, 60, 91, 1.1, 0.34, 1.02, 0.74, 0.74),
      // Serene floating bridge with 6-unit breathing gaps on each side
      bar(22, 52, 52, 51.5, -1.4, 0.68, 0.92, 0.74, 0.74),
    ],
  },

  I: {
    char: 'I',
    advanceWidth: 32,
    strokes: [bar(16, 15, 16, 91, -0.7, 0.0, 1.04, 0.76, 0.76)],
  },

  J: {
    char: 'J',
    advanceWidth: 54,
    strokes: [
      ...chain(
        40,
        15,
        [
          [41, 42, 41, 63, 39, 76],
          [37, 88, 27, 94, 17, 90],
          [12, 88, 9, 83, 8, 78],
        ],
        0.0,
        0.86,
        1.02,
        0.74,
        0.70,
      ),
    ],
  },

  K: {
    char: 'K',
    advanceWidth: 70,
    strokes: [
      bar(14, 15, 14, 91, -1.0, 0.0, 1.04, 0.74, 0.74),
      seg(59, 16, 46, 32, 34, 43, 22, 51, 0.34, 0.96, 0.70, 0.76),
      seg(30, 49, 41, 63, 51, 77, 62, 91, 0.66, 1.02, 0.76, 0.70),
    ],
  },

  L: {
    char: 'L',
    advanceWidth: 60,
    strokes: [
      bar(15, 15, 15, 89, -1.1, 0.0, 1.04, 0.74, 0.76),
      bar(21.5, 90, 54, 90, 1.5, 0.52, 0.96, 0.74, 0.74),
    ],
  },

  M: {
    char: 'M',
    advanceWidth: 88,
    strokes: [
      bar(13, 91, 15, 16, -1.1, 0.0, 1.0, 0.72, 0.76),
      seg(18, 17, 29, 38, 37, 56, 44, 71, 0.25, 0.96, 0.76, 0.78),
      seg(45.5, 70, 54, 51, 62, 33, 71, 16, 0.52, 0.96, 0.78, 0.76),
      bar(73, 17, 75, 91, 1.1, 0.78, 1.02, 0.76, 0.72),
    ],
  },

  N: {
    char: 'N',
    advanceWidth: 76,
    strokes: [
      bar(14, 91, 14, 16, -1.1, 0.0, 1.0, 0.72, 0.76),
      seg(18, 18, 33, 42, 46, 66, 60, 89, 0.34, 1.02, 0.76, 0.76),
      bar(62, 90, 62, 15, 1.1, 0.68, 1.0, 0.76, 0.72),
    ],
  },

  O: {
    char: 'O',
    advanceWidth: 84,
    strokes: [
      // Generous humanist left crescent with delicate 5.5-unit sunlit aperture
      ...chain(
        46,
        14.5,
        [
          [25, 13.5, 10, 29, 10, 53],
          [10, 76, 22, 90, 39, 92],
        ],
        0.0,
        0.44,
        1.02,
        0.74,
        0.74,
      ),
      // Matching right crescent completing the sunlit sphere
      ...chain(
        47,
        92,
        [
          [65, 90, 74, 74, 74, 52],
          [74, 33, 66, 20, 56, 16.5],
        ],
        0.48,
        0.92,
        1.02,
        0.74,
        0.74,
      ),
    ],
    beads: [{ x: 51.5, y: 15.5, radius: 3.0, colorRole: 'cerulean' }],
  },

  P: {
    char: 'P',
    advanceWidth: 66,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.04, 0.74, 0.74),
      ...chain(
        20.5,
        16,
        [
          [49, 14.5, 59, 24, 59, 38],
          [59, 51, 47, 59, 21, 58],
        ],
        0.34,
        0.86,
        0.98,
        0.76,
        0.74,
      ),
    ],
  },

  Q: {
    char: 'Q',
    advanceWidth: 86,
    strokes: [
      ...chain(
        42,
        14.5,
        [
          [21, 14.5, 10, 30, 10, 53],
          [10, 76, 21, 92, 42, 92],
          [63, 92, 74, 76, 74, 53],
          [74, 30, 63, 14.5, 42, 14.5],
        ],
        0.0,
        0.74,
        0.98,
        1.0,
        1.0,
      ),
      seg(49, 72, 59, 81, 67, 90, 77, 100, 0.82, 0.98, 0.74, 0.68),
    ],
    beads: [{ x: 42, y: 66, radius: 3.1, colorRole: 'persimmon' }],
  },

  R: {
    char: 'R',
    advanceWidth: 70,
    strokes: [
      bar(14, 15, 14, 91, -1.1, 0.0, 1.04, 0.74, 0.74),
      ...chain(
        21,
        16,
        [
          [48, 14.5, 58, 24, 58, 36],
          [58, 48, 46, 55, 22, 55],
        ],
        0.24,
        0.62,
        0.98,
        0.76,
        0.74,
      ),
      seg(36, 58, 46, 68, 52, 80, 63, 91, 0.72, 1.02, 0.76, 0.70),
    ],
  },

  S: {
    char: 'S',
    advanceWidth: 66,
    strokes: [
      ...chain(
        55,
        25,
        [
          [49, 14, 32, 13, 21, 19],
          [11, 25, 11, 39, 24, 46],
          [37, 53, 57, 56, 57, 72],
          [57, 86, 43, 93, 27, 91],
          [18, 90, 12, 85, 9, 79],
        ],
        0.0,
        0.92,
        1.02,
        0.72,
        0.72,
      ),
    ],
    beads: [{ x: 35, y: 30, radius: 2.9, colorRole: 'saffron' }],
  },

  T: {
    char: 'T',
    advanceWidth: 68,
    strokes: [
      bar(8, 16, 60, 16, -1.7, 0.0, 0.98, 0.74, 0.74),
      bar(34, 23, 34, 91, -0.7, 0.44, 1.04, 0.74, 0.74),
    ],
  },

  U: {
    char: 'U',
    advanceWidth: 74,
    strokes: [
      ...chain(
        14,
        15,
        [
          [13, 46, 14, 66, 17, 77],
          [21, 90, 36, 94, 49, 90],
          [59, 86, 62, 74, 62, 56],
          [62, 40, 62, 26, 62, 15],
        ],
        0.0,
        0.90,
        1.02,
        0.74,
        0.74,
      ),
    ],
  },

  V: {
    char: 'V',
    advanceWidth: 72,
    strokes: [
      seg(10, 15, 20, 43, 28, 68, 36, 91, 0.0, 1.02, 0.70, 0.78),
      seg(37.5, 91, 45, 67, 54, 41, 63, 15, 0.45, 0.96, 0.78, 0.70),
    ],
  },

  W: {
    char: 'W',
    advanceWidth: 96,
    strokes: [
      seg(9, 15, 16, 45, 21, 69, 27, 91, 0.0, 1.0, 0.70, 0.78),
      seg(28.5, 90, 36, 66, 42, 45, 48, 28, 0.25, 0.94, 0.78, 0.78),
      seg(49.5, 29, 56, 52, 62, 72, 68, 91, 0.52, 1.0, 0.78, 0.78),
      seg(69.5, 90, 76, 66, 82, 40, 88, 15, 0.78, 0.96, 0.78, 0.70),
    ],
  },

  X: {
    char: 'X',
    advanceWidth: 70,
    strokes: [
      seg(12, 15, 28, 40, 42, 66, 59, 91, 0.0, 1.02, 0.70, 0.70),
      // Crossing diagonal split gently at waist for luminous air
      seg(58, 15, 49, 29, 43, 39, 39, 45, 0.42, 0.92, 0.70, 0.72),
      seg(31, 58, 25, 68, 19, 79, 11, 91, 0.72, 0.94, 0.72, 0.70),
    ],
  },

  Y: {
    char: 'Y',
    advanceWidth: 70,
    strokes: [
      seg(10, 15, 20, 32, 28, 44, 35, 54, 0.0, 1.0, 0.70, 0.78),
      seg(60, 15, 50, 32, 42, 44, 36, 54, 0.34, 0.94, 0.70, 0.78),
      bar(35.5, 57, 35.5, 91, -0.7, 0.68, 1.04, 0.78, 0.74),
    ],
  },

  Z: {
    char: 'Z',
    advanceWidth: 68,
    strokes: [
      bar(11, 16, 58, 16, -1.4, 0.0, 0.96, 0.74, 0.74),
      seg(57, 19, 42, 42, 27, 65, 11, 88, 0.36, 1.02, 0.76, 0.76),
      bar(14, 90, 59, 90, 1.4, 0.72, 0.98, 0.74, 0.74),
    ],
  },

  // =========================================================================
  // 10 ORIGINAL NUMERALS (0 - 9)
  // =========================================================================

  '0': {
    char: '0',
    advanceWidth: 68,
    strokes: [
      ...chain(
        34,
        14.5,
        [
          [18, 14.5, 10, 31, 10, 53],
          [10, 75, 18, 92, 34, 92],
          [50, 92, 58, 75, 58, 53],
          [58, 31, 50, 14.5, 34, 14.5],
        ],
        0.0,
        0.92,
        0.96,
        1.0,
        1.0,
      ),
    ],
    beads: [{ x: 34, y: 53, radius: 3.0, colorRole: 'cerulean' }],
  },

  '1': {
    char: '1',
    advanceWidth: 46,
    strokes: [
      seg(14, 28, 21, 24, 26, 20, 29, 15, 0.0, 0.90, 0.70, 0.78),
      bar(30, 16, 30, 91, -0.8, 0.36, 1.04, 0.76, 0.74),
    ],
  },

  '2': {
    char: '2',
    advanceWidth: 64,
    strokes: [
      ...chain(
        14,
        30,
        [
          [19, 15, 36, 12, 48, 19],
          [58, 25, 58, 40, 47, 52],
          [36, 64, 21, 76, 12, 89],
        ],
        0.0,
        0.68,
        1.0,
        0.72,
        0.78,
      ),
      bar(16, 90, 56, 90, 1.5, 0.76, 0.98, 0.76, 0.74),
    ],
  },

  '3': {
    char: '3',
    advanceWidth: 64,
    strokes: [
      ...chain(
        15,
        23,
        [
          [23, 13, 41, 12, 50, 20],
          [58, 28, 54, 43, 38, 49],
          [33, 51, 29, 51, 26, 51],
        ],
        0.0,
        0.46,
        0.96,
        0.72,
        0.78,
      ),
      ...chain(
        31,
        52,
        [
          [51, 52, 58, 64, 56, 76],
          [53, 88, 38, 94, 23, 91],
          [16, 89, 12, 85, 10, 81],
        ],
        0.52,
        0.94,
        1.02,
        0.78,
        0.72,
      ),
    ],
  },

  '4': {
    char: '4',
    advanceWidth: 68,
    strokes: [
      seg(45, 15, 33, 34, 21, 52, 10, 68, 0.0, 0.98, 0.74, 0.76),
      bar(13, 69, 59, 68, -1.2, 0.38, 0.94, 0.74, 0.74),
      bar(46, 17, 46, 91, 0.8, 0.68, 1.02, 0.74, 0.74),
    ],
  },

  '5': {
    char: '5',
    advanceWidth: 64,
    strokes: [
      bar(52, 16, 21, 16, -1.0, 0.0, 0.94, 0.74, 0.76),
      bar(20, 18, 17, 48, -0.8, 0.28, 0.98, 0.76, 0.78),
      ...chain(
        21,
        48,
        [
          [38, 43, 54, 50, 56, 66],
          [58, 82, 44, 93, 27, 92],
          [18, 91, 13, 87, 10, 83],
        ],
        0.54,
        0.94,
        1.02,
        0.76,
        0.72,
      ),
    ],
  },

  '6': {
    char: '6',
    advanceWidth: 66,
    strokes: [
      ...chain(
        50,
        16,
        [
          [33, 16, 18, 30, 13, 52],
          [9, 72, 18, 91, 36, 92],
          [53, 92, 60, 77, 57, 62],
          [54, 49, 39, 44, 24, 50],
          [19, 52, 16, 56, 14, 59],
        ],
        0.0,
        0.92,
        1.0,
        0.72,
        0.72,
      ),
    ],
  },

  '7': {
    char: '7',
    advanceWidth: 62,
    strokes: [
      bar(11, 16, 54, 16, -1.6, 0.0, 0.96, 0.74, 0.76),
      seg(53, 19, 42, 42, 32, 66, 23, 91, 0.44, 1.02, 0.76, 0.70),
    ],
  },

  '8': {
    char: '8',
    advanceWidth: 68,
    strokes: [
      ...chain(
        34,
        49,
        [
          [14, 42, 13, 27, 20, 18],
          [28, 10, 47, 11, 53, 21],
          [59, 31, 48, 44, 34, 49],
          [18, 55, 10, 68, 15, 80],
          [21, 92, 45, 94, 54, 82],
          [61, 71, 52, 56, 36, 50],
        ],
        0.0,
        0.94,
        0.96,
        0.84,
        0.84,
      ),
    ],
  },

  '9': {
    char: '9',
    advanceWidth: 66,
    strokes: [
      ...chain(
        52,
        47,
        [
          [47, 54, 32, 56, 20, 50],
          [9, 44, 9, 26, 21, 17],
          [34, 9, 52, 16, 55, 34],
          [58, 54, 49, 76, 32, 89],
          [26, 92, 21, 93, 17, 92],
        ],
        0.0,
        0.92,
        1.0,
        0.74,
        0.72,
      ),
    ],
  },

  // =========================================================================
  // 10 ORIGINAL PUNCTUATION MARKS (. , — · ! ? / & : ') + SOFT HYPHEN (-)
  // =========================================================================

  '.': {
    char: '.',
    advanceWidth: 28,
    strokes: [pearlDot(14, 86.5, 0.0, 1.44)],
  },

  ',': {
    char: ',',
    advanceWidth: 30,
    strokes: [seg(17, 83, 18, 91, 15, 100, 10, 106, 0.0, 1.14, 0.94, 0.60)],
  },

  '—': {
    char: '—',
    advanceWidth: 88,
    strokes: [bar(8, 54, 80, 54, -1.7, 0.0, 1.06, 0.78, 0.78)],
  },

  '-': {
    char: '-',
    advanceWidth: 48,
    strokes: [bar(9, 54, 39, 54, -1.0, 0.0, 1.06, 0.78, 0.78)],
  },

  '·': {
    char: '·',
    advanceWidth: 34,
    strokes: [pearlDot(17, 53, 0.0, 1.42)],
  },

  '!': {
    char: '!',
    advanceWidth: 32,
    strokes: [
      bar(16, 14, 16, 68, -0.7, 0.0, 1.06, 0.78, 0.70),
      pearlDot(16, 86.5, 0.68, 1.44),
    ],
  },

  '?': {
    char: '?',
    advanceWidth: 58,
    strokes: [
      ...chain(
        14,
        28,
        [
          [18, 14, 35, 12, 45, 19],
          [54, 26, 52, 40, 40, 48],
          [32, 54, 29, 60, 29, 68],
        ],
        0.0,
        0.66,
        1.02,
        0.74,
        0.72,
      ),
      pearlDot(29, 86.5, 0.78, 1.44),
    ],
  },

  '/': {
    char: '/',
    advanceWidth: 50,
    strokes: [seg(41, 10, 31, 38, 21, 66, 10, 96, 0.0, 0.98, 0.74, 0.74)],
  },

  '&': {
    char: '&',
    advanceWidth: 80,
    strokes: [
      ...chain(
        65,
        89,
        [
          [49, 75, 34, 58, 23, 41],
          [16, 29, 19, 14, 33, 13],
          [47, 12, 52, 25, 43, 38],
          [34, 49, 13, 58, 12, 74],
          [11, 89, 28, 95, 45, 89],
          [55, 84, 63, 72, 69, 57],
        ],
        0.0,
        0.94,
        0.98,
        0.76,
        0.74,
      ),
    ],
  },

  ':': {
    char: ':',
    advanceWidth: 30,
    strokes: [
      pearlDot(15, 41, 0.0, 1.40),
      pearlDot(15, 86.5, 0.52, 1.44),
    ],
  },

  "'": {
    char: "'",
    advanceWidth: 28,
    strokes: [seg(16.5, 14, 17, 21, 15, 29, 11.5, 35, 0.0, 1.12, 0.94, 0.62)],
  },

  // =========================================================================
  // 6 GRAND AVANT-GARDE CHINESE HERO GLYPHS: 炽 · 明 · 游 · 野 · 浮 · 穹
  // Metric frame: x in [6..102], y in [9..92]
  // Horizontal beams lift gently 3-5 deg; key junctions breathe 4..7 units open.
  // =========================================================================

  /**
   * 炽 (火 40% + 只 60%) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . . . . . . .
   * 1 . . | . . . . . . .   <- 火 primary tall 竖撇 rises from (24,11), weight 1.08
   * 2 . . | . . +-----+ .   <- 只 upper 口 canopy (x:50..87, y:20..52), top lifts 3.5 deg
   * 3 . | | / . | . . | .   <- 火 left ember-drop & right upper spark; 5u light-gaps in 口
   * 4 . | | . . | . . | .
   * 5 . . | . . +-----+ .   <- 口 serene lifted bottom bar (57..81)
   * 6 . . | \ . . / . \ .   <- 火 lower-right kick (4.5u gap off spine) + 只 diverging legs
   * 7 . / . \ . / . . . \   <- secondary sweeps 0.90-0.96, primary spine & legs 1.04-1.08
   * 8 . / . . / . . . . \
   * 9 / . . . / . . . . \
   */
  炽: {
    char: '炽',
    advanceWidth: 108,
    isCJK: true,
    strokes: [
      // 火 1: left warm ember-drop breathing beside spine
      seg(12, 34, 11, 39, 10, 44, 9, 49, 0.0, 0.92, 0.72, 0.68),
      // 火 2: right upper buoyant spark
      seg(39, 28, 36, 33, 33, 38, 30, 42, 0.12, 0.88, 0.72, 0.66),
      // 火 3: primary central curving 竖撇
      ...chain(
        24,
        11,
        [
          [25, 32, 24, 50, 21, 65],
          [19, 75, 14, 84, 8, 91],
        ],
        0.18,
        0.40,
        1.08,
        0.74,
        0.64,
      ),
      // 火 4: lower-right gentle ember kick (5-unit breathing light-gap from spine)
      seg(28.5, 58, 33.5, 65, 37.5, 71, 42, 77, 0.44, 0.92, 0.72, 0.66),
      // 只 5: 口 left upright
      bar(50.5, 22, 52.5, 52.5, -1.0, 0.50, 1.0, 0.76, 0.74),
      // 只 6: 口 top horizontal lifting 3.5 deg + rounded shoulder + right vertical (横折)
      ...chain(
        56.5,
        21,
        [
          [67, 20, 76, 19, 81.5, 19.2],
          [85.5, 19.5, 86.5, 21.5, 86.5, 26],
          [86.5, 34, 85.5, 42.5, 84.5, 51],
        ],
        0.58,
        0.74,
        1.0,
        0.74,
        0.74,
      ),
      // 只 7: 口 serene bottom closing bar (5-unit light-gaps on left & right)
      bar(57.5, 52, 80.5, 50.5, 0.9, 0.78, 0.94, 0.74, 0.74),
      // 只 8: lower-left sweeping leg (撇)
      seg(61, 63, 57, 73, 51, 82, 43.5, 91, 0.85, 1.04, 0.74, 0.64),
      // 只 9: lower-right expansive leg (点/捺)
      seg(74, 63, 80, 72, 86.5, 81, 93.5, 90, 0.94, 1.06, 0.74, 0.68),
    ],
    beads: [{ x: 37, y: 16.5, radius: 3.3, colorRole: 'persimmon' }],
  },

  /**
   * 明 (日 42% + 月 58%) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . . . . . . .
   * 1 . . . . . +-----+ .   <- 月 tall moon-river frame (x:55..88, y:12..91), top lifts 3.5 deg
   * 2 . +---+ . | . . | .   <- 日 buoyant sun window (x:13..42, y:20..76), 5u corner breath-gaps
   * 3 . | . | . | . . | .
   * 4 . | . | . | --- | .   <- 月 upper floating bar (61..80, 5.5u light-gaps both ends)
   * 5 . | - | . | . . | .   <- 日 inner floating bar (20..35, weight 0.90)
   * 6 . | . | . | --- | .   <- 月 lower floating bar (60..80, lifts 3.5 deg)
   * 7 . | . | . | . . | .   <- primary outer frames 1.02-1.06, inner floating bars 0.90
   * 8 . +---+ . / . . | .
   * 9 . . . . / . . . J .   <- 月 graceful left 竖撇 sweep + warm inward foot hook
   */
  明: {
    char: '明',
    advanceWidth: 108,
    isCJK: true,
    strokes: [
      // 日 1: left upright stroke
      bar(14, 21, 14, 76, -1.1, 0.0, 1.02, 0.74, 0.74),
      // 日 2: lifted top bar + rounded shoulder + right upright (横折, 5u top-left breath gap)
      ...chain(
        19,
        21.5,
        [
          [27, 20.5, 34, 19.5, 37.5, 19.8],
          [40.5, 20.2, 41.5, 22.5, 41.5, 26.5],
          [41.5, 41, 41.5, 58, 41.5, 74.5],
        ],
        0.12,
        0.34,
        1.0,
        0.74,
        0.74,
      ),
      // 日 3: inner floating sun bar (6-unit breathing light-gaps on both sides)
      bar(20, 47.5, 35.5, 46, -0.8, 0.38, 0.90, 0.74, 0.74),
      // 日 4: serene bottom bar
      bar(19, 75, 39, 73.5, 1.0, 0.46, 0.96, 0.74, 0.74),
      // 月 5: tall left 竖撇 gliding softly outward at foot
      ...chain(
        56,
        13,
        [
          [56, 37, 56, 58, 53, 73],
          [51, 80, 48, 86, 43, 91.5],
        ],
        0.52,
        0.68,
        1.04,
        0.74,
        0.64,
      ),
      // 月 6: lifted top bar + smooth C1 shoulder + tall right spine + velvety foot hook (横折钩)
      ...chain(
        61,
        13.8,
        [
          [71, 12.8, 78.5, 12.0, 82.5, 12.6],
          [86.5, 13.2, 87.5, 16.5, 87.5, 22.0],
          [87.5, 42, 87.5, 65, 86.5, 80.5],
          [85.8, 89.2, 81.2, 91.5, 72.5, 86.8],
        ],
        0.66,
        0.88,
        1.06,
        0.74,
        0.68,
      ),
      // 月 7: upper inner floating bar (5.5-unit light-gaps)
      bar(61.5, 38, 80.5, 36.5, -0.8, 0.90, 0.90, 0.74, 0.74),
      // 月 8: lower inner floating bar
      bar(60.5, 59.5, 80.5, 58, -0.8, 0.98, 0.90, 0.74, 0.74),
    ],
    beads: [{ x: 27.5, y: 34, radius: 3.1, colorRole: 'saffron' }],
  },

  /**
   * 游 (氵 22% + 方 33% + 𠂉/子 45%) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . . . . . . .
   * 1 . . . . \ . . / . .   <- 方 zenith dot (39,12) + 𠂉 sheltering 撇 (68,12)
   * 2 . \ . . . . / --- .   <- 氵 drop 1 + 𠂉 lifted horizontal beam (66..95)
   * 3 . . . ---- / . . .    <- 方 lifted horizontal bar (26..53, y=30->27.5)
   * 4 \ . . . | . . --- .   <- 氵 drop 2 + 子 横撇 (64..86)
   * 5 . . . . +-+ . / . .   <- 方 airy 横折钩 (41..54) with generous breathing counter
   * 6 . / . / . | . | . .   <- 氵 upward 提 + 子 wide floating horizontal wing (58..98)
   * 7 . / . / . | ----- .   <- secondary 氵 & upper bars 0.88-0.94, main hooks & wing 1.00
   * 8 / . / . . | . | . .
   * 9 . . / . J . . J . .   <- 方 sweeping left 撇 & hook, 子 curving bottom 弯钩
   */
  游: {
    char: '游',
    advanceWidth: 112,
    isCJK: true,
    strokes: [
      // 氵 1: upper sunlit water droplet
      seg(10, 17, 13, 20, 16, 22.5, 19.5, 25.5, 0.0, 0.88, 0.72, 0.68),
      // 氵 2: middle droplet
      seg(7, 41, 10.5, 43.5, 13.5, 46, 17, 49, 0.08, 0.88, 0.72, 0.68),
      // 氵 3: lower buoyant upward sweep (提)
      seg(9, 84, 13, 76, 16.5, 68, 20.5, 59, 0.16, 0.94, 0.74, 0.64),
      // 方 4: airy zenith dot
      seg(37, 12.5, 39, 15.5, 40, 18.5, 41, 21.5, 0.24, 0.90, 0.72, 0.68),
      // 方 5: lifted horizontal bar (4 deg upward)
      bar(26, 30.5, 53, 28, -1.0, 0.30, 0.94, 0.74, 0.74),
      // 方 6: sweeping left 撇 with generous breathing counter
      seg(38, 34, 36.5, 50, 32.5, 66, 25, 86, 0.38, 0.96, 0.74, 0.64),
      // 方 7: branching warm 横折钩 (4.5u gap off spine)
      ...chain(
        41,
        49.5,
        [
          [46.5, 48.5, 51, 48.5, 53, 51],
          [55, 55, 54, 72.5, 50, 85],
          [48.5, 89.5, 44.5, 89.5, 41, 85],
        ],
        0.44,
        0.58,
        0.92,
        0.74,
        0.68,
      ),
      // 𠂉 8: top-right sheltering 撇
      seg(68, 12, 65.5, 20, 62, 28, 58, 36, 0.62, 0.94, 0.74, 0.64),
      // 𠂉 9: lifted top-right horizontal beam
      bar(66.5, 25, 94.5, 22.5, -1.1, 0.68, 0.94, 0.74, 0.74),
      // 子 10: upper 横撇 with rounded warm shoulder
      ...chain(
        65,
        42,
        [
          [73, 41, 80, 40, 84, 41],
          [88, 42, 88, 46, 84, 49],
          [81, 51, 79, 53, 77, 55],
        ],
        0.74,
        0.82,
        0.90,
        0.74,
        0.70,
      ),
      // 子 11: central warm curving vertical with bottom hook (弯钩)
      ...chain(
        76,
        56.5,
        [
          [79, 66, 79, 76.5, 77, 88],
          [76, 92, 71.5, 92, 66.5, 87],
        ],
        0.84,
        0.92,
        1.0,
        0.76,
        0.68,
      ),
      // 子 12: expansive lifted floating horizontal arm (横)
      bar(58.5, 66.5, 98.5, 63, -1.6, 0.96, 1.0, 0.74, 0.74),
    ],
  },

  /**
   * 野 (里 46% + 予 54%) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . . . . . . .
   * 1 . . . . . . . . . .
   * 2 . +---+ . . ----+ .   <- 里·田 canopy (12..45, y:17..51) + 予 upper 横撇 (57..86)
   * 3 . | + | . . . \ / .   <- 田 inner bar (5u light-gaps) + 予 nestled sunlit dot
   * 4 . | | | . . . . . .
   * 5 . +---+ . . ----- .   <- 田 base + 予 wide lifted 横钩 (53..92, y:47->44.5)
   * 6 . . | . . . . | . .   <- 里 central spine (28,20->80) + 予 commanding 竖钩 (72,50->89)
   * 7 . ----- . . . | . .   <- 里·土 mid bar (14..43)
   * 8 . / | . . . . | . .   <- 里 buoyant rising 提 base (11,84 -> 47,73)
   * 9 . . . . . . J | . .   <- primary 竖钩 & rising 提 1.02-1.06, inner 田 bars 0.88
   */
  野: {
    char: '野',
    advanceWidth: 108,
    isCJK: true,
    strokes: [
      // 里·田 1: left vertical
      bar(12, 17, 14, 51, -0.8, 0.0, 0.96, 0.74, 0.74),
      // 里·田 2: lifted top bar + rounded shoulder + right vertical (横折, 5u top-left gap)
      ...chain(
        17,
        17.5,
        [
          [27, 16.5, 36, 15.5, 41, 16.2],
          [45, 16.8, 46, 19, 45.5, 23],
          [45, 32, 44, 41.5, 43, 50],
        ],
        0.08,
        0.24,
        0.96,
        0.74,
        0.74,
      ),
      // 里·田 3: inner horizontal bar (5-unit light-gaps)
      bar(18, 33.5, 39.5, 32, -0.6, 0.28, 0.88, 0.74, 0.74),
      // 里·田 4: base of 田
      bar(18, 49.5, 40.5, 48, 0.7, 0.34, 0.92, 0.74, 0.74),
      // 里 5: central vertical spine linking 田 and 土
      bar(28, 19.5, 28, 79, -0.6, 0.40, 0.98, 0.74, 0.76),
      // 里·土 6: lower-mid lifted horizontal bar
      bar(14, 65.5, 43, 63, -0.8, 0.48, 0.94, 0.74, 0.74),
      // 里·土 7: buoyant rising base stroke (提)
      seg(11, 84, 23, 81.5, 35, 77.5, 47, 73, 0.56, 1.02, 0.74, 0.66),
      // 予 8: upper 横撇 (乛)
      ...chain(
        57,
        17.5,
        [
          [67, 16.5, 77, 15.5, 83, 16.5],
          [87, 17.5, 86, 20.5, 83, 23.5],
          [80, 26.5, 76, 29.5, 73, 32.5],
        ],
        0.64,
        0.74,
        0.96,
        0.74,
        0.68,
      ),
      // 予 9: nestled sunlit warm dot
      seg(67, 32, 71, 34, 74, 37, 77, 40, 0.78, 0.92, 0.72, 0.68),
      // 予 10: expansive lifted horizontal sweeping into soft hook (横钩)
      ...chain(
        53,
        47,
        [
          [66, 45.8, 78, 44, 86.5, 44.8],
          [92, 45.8, 92, 49.8, 88, 52.8],
          [86, 54.8, 84, 56.8, 82, 57.8],
        ],
        0.82,
        0.90,
        0.98,
        0.74,
        0.68,
      ),
      // 予 11: commanding central descending stem with buoyant left hook (竖钩)
      ...chain(
        72,
        49.5,
        [
          [73, 64.5, 73, 78, 72, 87.5],
          [71, 92, 66.5, 92, 59.5, 86.5],
        ],
        0.92,
        1.0,
        1.06,
        0.76,
        0.68,
      ),
    ],
  },

  /**
   * 浮 (氵 25% + 爫/子 75%) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . . . . . . .
   * 1 . . . . . . . / . .   <- 爫 sweeping flat canopy 平撇 (84,11 -> 35,20), weight 1.04
   * 2 . \ . . ---- / . .    <- 氵 drop 1
   * 3 . . . . \ . | . / .   <- 爫 three evenly spaced organic dew-strokes (0.88-0.94)
   * 4 \ . . . . . . / . .   <- 氵 drop 2
   * 5 . . . . -----+ . .    <- 子 lifted 横撇 (42..80, y:47.5->46)
   * 6 . / . . . . / . . .   <- 氵 upward buoyant 提
   * 7 . / . ---------- .    <- 子 expansive floating horizontal wing (31..94, lifts 4 deg)
   * 8 / . . . . . | . . .
   * 9 . . . . . J | . . .   <- 子 graceful central 弯钩 (weight 1.06)
   */
  浮: {
    char: '浮',
    advanceWidth: 108,
    isCJK: true,
    strokes: [
      // 氵 1: upper water-light drop
      seg(12.5, 16, 16.5, 19, 19.5, 21.5, 22.5, 24.5, 0.0, 0.90, 0.72, 0.68),
      // 氵 2: middle water-light drop
      seg(8.5, 40, 12.5, 43, 15.5, 45.5, 19.5, 48.5, 0.09, 0.90, 0.72, 0.68),
      // 氵 3: lower buoyant rising flick (提)
      seg(10.5, 84, 14.5, 76, 19.5, 67, 24.5, 58, 0.18, 0.96, 0.74, 0.64),
      // 爫 4: sweeping warm flat canopy (平撇)
      seg(84, 11, 69, 14, 52, 17, 35, 20, 0.28, 1.04, 0.74, 0.66),
      // 爫 5: left dew stroke
      seg(39, 27, 41, 31, 42, 34, 44, 38, 0.38, 0.88, 0.72, 0.68),
      // 爫 6: center dew stroke
      seg(57, 25, 59, 29, 60, 33, 61, 37, 0.46, 0.88, 0.72, 0.68),
      // 爫 7: right slant-claw 撇
      seg(85, 22, 81, 28, 77, 34, 72.5, 40, 0.54, 0.94, 0.74, 0.64),
      // 子 8: buoyant lifted 横撇 with velvety shoulder
      ...chain(
        42,
        47.5,
        [
          [55, 46.5, 67, 45.5, 75.5, 46.2],
          [81, 47.2, 81, 50.5, 76, 53.5],
          [72, 55.5, 67, 57.5, 63, 59.5],
        ],
        0.62,
        0.76,
        0.96,
        0.74,
        0.70,
      ),
      // 子 9: graceful curving central spine with warm bottom hook (弯钩)
      ...chain(
        62.5,
        60.5,
        [
          [66, 70, 66, 79.5, 64, 88.5],
          [62, 92.5, 57.5, 92.5, 51, 87.5],
        ],
        0.78,
        0.90,
        1.06,
        0.76,
        0.68,
      ),
      // 子 10: expansive lifted horizontal arm floating across lower frame
      bar(31, 69, 94, 65, -2.0, 0.96, 1.02, 0.74, 0.74),
    ],
  },

  /**
   * 穹 (穴 44% top + 弓 56% bottom) — 10x10 Structural Blueprint
   *
   *   0 1 2 3 4 5 6 7 8 9
   * 0 . . . . \ . . . . .   <- 穴 zenith dot (49,9 -> 53,18)
   * 1 . . . . . . . . . .
   * 2 . / ----------+ . .   <- 穴 monumental sky-vault roof 横钩 (21..86, 4.5u gap off left drop)
   * 3 . | . / . . \ / . .   <- 穴 symmetric open 八 breath-strokes (weight 0.94)
   * 4 . . / . . . . \ . .
   * 5 . . . -----+ . . .    <- 弓 upper 横折 (30..73, y:48->61, lifts 3 deg)
   * 6 . . . +----+ . . .    <- 弓 serene middle bar (33..67, 4.5u light-gaps)
   * 7 . . . | ----+ . . .   <- 弓 clean sculptural 竖折折钩 (32,64 -> 29,74 -> 75,72 -> arch)
   * 8 . . . . . . | . . .
   * 9 . . . . . J / . . .   <- soaring molten-light bottom bow + buoyant foot hook (weight 1.06)
   */
  穹: {
    char: '穹',
    advanceWidth: 108,
    isCJK: true,
    strokes: [
      // 穴 1: zenith top dot
      seg(48.5, 9, 50.5, 12, 51.5, 15, 53.5, 18, 0.0, 0.96, 0.72, 0.70),
      // 穴 2: left canopy drop (左点)
      seg(18, 20.5, 16, 25.5, 14, 30.5, 12, 34.5, 0.10, 0.96, 0.72, 0.68),
      // 穴 3: broad arched sky-vault roof (横钩, 4.5u left breath gap)
      ...chain(
        22,
        22.5,
        [
          [43, 19.5, 65, 19.2, 82.5, 21.2],
          [87.5, 22, 87.5, 25.5, 84.5, 28.5],
          [82.5, 30.5, 81, 31.8, 79, 33.5],
        ],
        0.18,
        0.38,
        1.02,
        0.74,
        0.68,
      ),
      // 穴 4: inner left sunlit breath-撇
      seg(41, 29.5, 36, 34.5, 30, 38.5, 23, 43.5, 0.42, 0.94, 0.74, 0.66),
      // 穴 5: inner right sunlit breath-点
      seg(61.5, 29.5, 67.5, 34.5, 73.5, 38.5, 80.5, 42.5, 0.50, 0.94, 0.74, 0.66),
      // 弓 6: upper lifted horizontal + smooth rounded shoulder down (横折)
      ...chain(
        30,
        48,
        [
          [45, 47, 59, 46, 69, 46.8],
          [73, 47.6, 74, 50, 73, 53.5],
          [72, 56.5, 71, 58.5, 70, 61],
        ],
        0.58,
        0.70,
        0.98,
        0.74,
        0.74,
      ),
      // 弓 7: serene middle horizontal bar
      bar(33.5, 61.5, 66.5, 60, -0.8, 0.74, 0.94, 0.74, 0.74),
      // 弓 8: monumental clean sculptural S-bow (竖折折钩) — silky C1 knee, soaring arch & warm hook
      ...chain(
        33,
        64.5,
        [
          [31.5, 68.5, 29.8, 71.8, 30.8, 74.2],
          [31.8, 76.6, 36.5, 76.4, 44.5, 75.2],
          [55.5, 73.6, 65.5, 72.2, 71.5, 72.6],
          [77.5, 73.0, 78.2, 79.2, 75.2, 85.4],
          [72.2, 91.6, 66.8, 93.2, 60.5, 91.8],
          [57.0, 91.0, 54.0, 89.2, 51.5, 86.2],
        ],
        0.80,
        1.0,
        1.06,
        0.76,
        0.68,
      ),
    ],
    beads: [{ x: 51.5, y: 33.5, radius: 3.1, colorRole: 'cerulean' }],
  },
};

/**
 * Precision Optical Kerning Table (68 pairs, normalized em units).
 * Explicitly includes AV, AW, AT, LA, LT, LY, NO, OO, TA, TO, WA, WE, WI, YO and full poetic coverage.
 */
export const KERNING_TABLE: KerningTable = {
  AT: -7,
  AV: -8,
  AW: -7,
  AY: -8,
  AO: -3,
  AC: -3,
  AG: -3,
  FA: -7,
  FO: -3,
  LA: -2,
  LT: -7,
  LV: -7,
  LW: -6,
  LY: -8,
  LO: -3,
  NO: -2,
  OO: -2,
  ON: -2,
  OA: -3,
  OV: -3,
  OW: -3,
  OY: -4,
  OU: -2,
  OR: -1,
  PA: -7,
  PO: -2,
  PE: -2,
  RT: -3,
  RV: -3,
  RY: -4,
  RO: -1,
  RE: -1,
  TA: -7,
  TC: -4,
  TG: -4,
  TO: -5,
  TQ: -4,
  TS: -3,
  TU: -3,
  TH: -2,
  TR: -2,
  VA: -8,
  VC: -4,
  VG: -4,
  VO: -4,
  VS: -3,
  WA: -7,
  WC: -3,
  WE: -3,
  WI: -2,
  WO: -4,
  YA: -8,
  YC: -4,
  YO: -5,
  YS: -3,
  IT: -2,
  IG: -2,
  HT: -2,
  UT: -4,
  LU: -3,
  UM: -2,
  MA: -3,
  AI: -2,
  IA: -2,
  AR: -2,
  FR: -2,
  ER: -1,
  NT: -2,
};
