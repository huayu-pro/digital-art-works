// Offscreen Optical Blackness Calibrator & 2D (Density x Angle) Hysteresis Rich-Glyph Selector

import { CONFIG, GLYPH_MATRIX, GLYPH_VARIANTS } from './config.js';

const DEFAULT_THRESHOLDS = new Float32Array([0.44, 0.57, 0.71, 0.85]);

export function calibrateGlyphs(
  fontFamily = CONFIG.FONT_MONO,
  fontSize = CONFIG.LAYERS.main.fontSize,
  lineHeightRatio = CONFIG.LAYERS.main.lineHeightRatio
) {
  const defaultCellW = fontSize * 0.62;
  const defaultCellH = fontSize * lineHeightRatio;

  if (typeof document === 'undefined') {
    return {
      cellW: defaultCellW,
      cellH: defaultCellH,
      aspect: defaultCellW / defaultCellH,
      thresholds: new Float32Array(DEFAULT_THRESHOLDS),
      inkCoverages: [0, 0.06, 0.14, 0.24, 0.36],
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = 36;
  canvas.height = 36;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      cellW: defaultCellW,
      cellH: defaultCellH,
      aspect: defaultCellW / defaultCellH,
      thresholds: new Float32Array(DEFAULT_THRESHOLDS),
      inkCoverages: [0, 0.06, 0.14, 0.24, 0.36],
    };
  }

  ctx.font = `400 ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const metrics = ctx.measureText('M');
  const cellW = metrics.width > 2 ? metrics.width : defaultCellW;
  const cellH = fontSize * lineHeightRatio;
  const aspect = cellW / cellH;

  // Measure real pixel ink coverage per density row (1..4)
  const inkCoverages = [0];
  for (let level = 1; level <= 4; level++) {
    const row = GLYPH_MATRIX[level];
    let rowSum = 0;
    for (let col = 0; col < row.length; col++) {
      ctx.clearRect(0, 0, 36, 36);
      ctx.fillStyle = '#000000';
      ctx.fillText(row[col], 18, 18);
      const data = ctx.getImageData(0, 0, 36, 36).data;
      let alphaSum = 0;
      for (let p = 3; p < data.length; p += 4) {
        alphaSum += data[p];
      }
      rowSum += alphaSum / (255 * 36 * 36);
    }
    inkCoverages.push(rowSum / row.length);
  }

  const maxCov = Math.max(inkCoverages[4], 0.05);
  const norm1 = Math.min(1, inkCoverages[1] / maxCov);
  const norm2 = Math.min(1, inkCoverages[2] / maxCov);
  const norm3 = Math.min(1, inkCoverages[3] / maxCov);

  const t0 = 0.44;
  const span = 0.43;
  const thresholds = new Float32Array([
    t0,
    t0 + span * Math.max(0.28, Math.min(0.42, norm1 * 0.6 + 0.26)),
    t0 + span * Math.max(0.58, Math.min(0.74, norm2 * 0.55 + 0.44)),
    t0 + span * Math.max(0.84, Math.min(0.97, norm3 * 0.45 + 0.64)),
  ]);

  return {
    cellW,
    cellH,
    aspect,
    thresholds,
    inkCoverages,
  };
}

// Quantize direction to 5 columns: 0=Horiz, 1=Up-Right, 2=Vert, 3=Down-Right, 4=Vortex/Stagnant
// Optional variantKey (>= 0) picks from the expanded rich 80-glyph vocabulary deterministically.
export function pickDirectionalGlyph(
  density,
  vx,
  vy,
  prevLevel,
  thresholds = DEFAULT_THRESHOLDS,
  outState,
  variantKey = -1
) {
  const band = CONFIG.HYSTERESIS_BAND;
  let level = prevLevel;

  while (level < 4 && density > thresholds[level] + band) {
    level++;
  }
  while (level > 0 && density < thresholds[level - 1] - band) {
    level--;
  }

  if (level === 0) {
    outState.level = 0;
    outState.char = ' ';
    return outState;
  }

  const speedSq = vx * vx + vy * vy;
  const stagnantSq = CONFIG.STAGNANT_SPEED * CONFIG.STAGNANT_SPEED;
  let dirCol = 4;

  if (speedSq >= stagnantSq) {
    let angle = Math.atan2(vy, vx);
    if (angle < 0) angle += Math.PI;

    if (angle < 0.39269908 || angle >= 2.74889357) {
      dirCol = 0;
    } else if (angle < 1.17809725) {
      dirCol = 3;
    } else if (angle < 1.96349541) {
      dirCol = 2;
    } else {
      dirCol = 1;
    }
  }

  outState.level = level;
  if (variantKey >= 0) {
    const variants = GLYPH_VARIANTS[level][dirCol];
    outState.char = variants[variantKey % variants.length];
  } else {
    outState.char = GLYPH_MATRIX[level][dirCol];
  }
  return outState;
}
