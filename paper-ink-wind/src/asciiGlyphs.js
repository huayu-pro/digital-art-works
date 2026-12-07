// Pure Deterministic High-Detail ASCII Sculpture Engine (60+ Curated Calligraphic & Typographic Glyphs)
// 1. Rasterizes any Chinese character into high-resolution multi-tone 3D-relief ASCII with flowing glyph streams
// 2. Generates the detailed perched ASCII ink sparrow on a 3D sweeping plum branch with localized prismatic corridor
// 3. Builds flowing living ASCII character cells for monumental 3D sculptures & "投字入风"

const CORE_GLYPHS = Object.freeze(['◈', '❖', '#', '※', '§', '⊕', '≡', '%', '✦', '╬', '┼', '◆']);
const MID_GLYPHS = Object.freeze(['%', '≡', '=', '※', '⊕', '✦', '⌒', '±', '×', '+', '~', '─', '╱', '╲']);
const EDGE_H_GLYPHS = Object.freeze(['─', '=', '~', '-', '≡', '⌒']);
const EDGE_V_GLYPHS = Object.freeze(['│', '|', '║', '¦', '┆', ':']);
const EDGE_D1_GLYPHS = Object.freeze(['╱', '/', '∕', '⌒', '~']);
const EDGE_D2_GLYPHS = Object.freeze(['╲', '\\', '∖', '×', ';']);
const MIST_GLYPHS = Object.freeze(['+', '×', '÷', '*', '∗', '☆', '✧', '°', '◦', '·', '•', ':', ';', '⌒', '~', '-']);

// Flowing glyph ribbons by density tier so characters visibly stream & breathe internally without alphanumeric gibberish
const FLOW_TIERS = Object.freeze([
  Object.freeze(['·', '◦', '°', '✧', '☆', '~', ':', ';', '÷', '∗', '+', '⌒']),
  Object.freeze(['─', '~', '-', '╱', '╲', '│', '=', '±', '×', '+', '⌒', '✦']),
  Object.freeze(['%', '≡', '=', '※', '⊕', '✦', '⌒', '±', '×', '~', '╱', '╲']),
  Object.freeze(['◈', '❖', '#', '※', '§', '⊕', '≡', '%', '✦', '╬', '┼', '◆']),
]);

function hash2D(c, r, seed = 13) {
  let h = (c * 374761393 + r * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/**
 * Deterministically picks a flowing glyph for a living ASCII sculpture cell based on density & wave tick.
 */
export function pickFlowingSculptureGlyph(baseChar, density, isEdge, waveStep, seedHash) {
  if (density < 0.28) {
    const arr = FLOW_TIERS[0];
    return arr[Math.abs(waveStep + seedHash) % arr.length];
  }
  if (isEdge && density < 0.52) {
    const arr = FLOW_TIERS[1];
    return (waveStep + seedHash) % 3 === 0 ? arr[Math.abs(waveStep + seedHash) % arr.length] : baseChar;
  }
  const tier = density > 0.74 ? 3 : 2;
  const arr = FLOW_TIERS[tier];
  // Keep 65% anchored to base calligraphic stroke texture while 35% streams fluidly along the wind!
  if ((waveStep + seedHash) % 5 === 0) {
    return arr[Math.abs(waveStep + seedHash * 3) % arr.length];
  }
  return baseChar;
}

let _sharedCanvas = null;
let _sharedCtx = null;

function sampleAlphaGridBrowser(char, cols, rows) {
  if (typeof document === 'undefined') return null;
  if (!_sharedCanvas) {
    _sharedCanvas = document.createElement('canvas');
    _sharedCtx = _sharedCanvas.getContext('2d', { willReadFrequently: true });
  }
  const cw = cols * 4;
  const ch = rows * 6;
  if (_sharedCanvas.width !== cw || _sharedCanvas.height !== ch) {
    _sharedCanvas.width = cw;
    _sharedCanvas.height = ch;
  }
  const ctx = _sharedCtx;
  if (!ctx) return null;

  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#000';
  const fontSize = Math.floor(Math.min(cw, ch) * 0.90);
  ctx.font = `700 ${fontSize}px 'Noto Serif SC', 'Ma Shan Zheng', 'Songti SC', 'KaiTi', serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(char, cw * 0.5, ch * 0.52);

  const img = ctx.getImageData(0, 0, cw, ch).data;
  const grid = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const py0 = Math.floor((r + 0.12) * (ch / rows));
    const py1 = Math.min(ch - 1, Math.floor((r + 0.88) * (ch / rows)));
    for (let c = 0; c < cols; c++) {
      const px0 = Math.floor((c + 0.12) * (cw / cols));
      const px1 = Math.min(cw - 1, Math.floor((c + 0.88) * (cw / cols)));
      let sum = 0;
      let n = 0;
      for (let py = py0; py <= py1; py++) {
        for (let px = px0; px <= px1; px++) {
          sum += img[(py * cw + px) * 4 + 3] / 255;
          n++;
        }
      }
      grid[r * cols + c] = n > 0 ? sum / n : 0;
    }
  }
  return grid;
}

// Analytical sculptural fallback for headless Node.js tests or missing font glyphs
function sampleAlphaGridAnalytical(char, cols, rows) {
  const code = (char && char.codePointAt(0)) || 0x98ce;
  const grid = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const ny = (r / Math.max(1, rows - 1)) * 2 - 1;
    for (let c = 0; c < cols; c++) {
      const nx = (c / Math.max(1, cols - 1)) * 2 - 1;
      const topBar = Math.exp(-Math.pow((ny + 0.66) * 6.5, 2)) * (Math.abs(nx) < 0.7 ? 1 : 0);
      const leftArc = Math.exp(-Math.pow((nx + 0.56 - ny * 0.14) * 5.8, 2)) * (ny > -0.68 && ny < 0.78 ? 1 : 0);
      const rightSweep = Math.exp(-Math.pow((nx - 0.48 - ny * 0.22) * 5.6, 2)) * (ny > -0.68 && ny < 0.82 ? 1 : 0);
      const innerCross1 = Math.exp(-Math.pow((nx * 0.72 + ny * 0.65) * 5.5, 2)) * (Math.hypot(nx, ny) < 0.54 ? 0.92 : 0);
      const innerCross2 = Math.exp(-Math.pow((nx * 0.7 - ny * 0.72 + ((code % 5) - 2) * 0.05) * 5.5, 2)) * (Math.hypot(nx, ny) < 0.52 ? 0.85 : 0);
      grid[r * cols + c] = Math.min(1, Math.max(topBar, leftArc, rightSweep, innerCross1, innerCross2));
    }
  }
  return grid;
}

function edgeGlyphFromGradient(gx, gy, h) {
  const angle = Math.atan2(gy, gx);
  let tang = angle + Math.PI * 0.5;
  while (tang < 0) tang += Math.PI;
  while (tang >= Math.PI) tang -= Math.PI;
  if (tang < 0.34 || tang >= Math.PI - 0.34) {
    return EDGE_H_GLYPHS[Math.floor(h * EDGE_H_GLYPHS.length)];
  }
  if (tang < 1.18) {
    return EDGE_D2_GLYPHS[Math.floor(h * EDGE_D2_GLYPHS.length)];
  }
  if (tang < 1.96) {
    return EDGE_V_GLYPHS[Math.floor(h * EDGE_V_GLYPHS.length)];
  }
  return EDGE_D1_GLYPHS[Math.floor(h * EDGE_D1_GLYPHS.length)];
}

/**
 * Deterministically converts any Chinese character into a high-resolution, 3D-relief sculptural ASCII art matrix.
 * Returns { char, cols, rows, lines, text, cells: Array<{c, r, ch, density, isEdge, zRelief, seedHash}> }
 */
export function rasterizeChineseAscii(rawChar, cols = 34, rows = 22) {
  const char = String(rawChar || '风').trim().slice(0, 1) || '风';
  const seed = char.codePointAt(0) || 1;
  let alpha = sampleAlphaGridBrowser(char, cols, rows);

  let maxA = 0;
  if (alpha) {
    for (let i = 0; i < alpha.length; i++) {
      if (alpha[i] > maxA) maxA = alpha[i];
    }
  }
  if (!alpha || maxA < 0.15) {
    alpha = sampleAlphaGridAnalytical(char, cols, rows);
  }

  const lines = [];
  const cells = [];

  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const a = alpha[idx];
      const aL = c > 0 ? alpha[idx - 1] : 0;
      const aR = c < cols - 1 ? alpha[idx + 1] : 0;
      const aU = r > 0 ? alpha[idx - cols] : 0;
      const aD = r < rows - 1 ? alpha[idx + cols] : 0;
      const neighborMax = Math.max(aL, aR, aU, aD);
      const h = hash2D(c, r, seed);
      const seedHash = Math.floor(h * 997);

      let ch = ' ';
      let isEdge = false;

      if (a > 0.7) {
        ch = CORE_GLYPHS[Math.floor(h * CORE_GLYPHS.length)];
      } else if (a > 0.42) {
        ch = MID_GLYPHS[Math.floor(h * MID_GLYPHS.length)];
      } else if (a > 0.16) {
        isEdge = true;
        const gx = aR - aL;
        const gy = aD - aU;
        ch = Math.hypot(gx, gy) > 0.1 ? edgeGlyphFromGradient(gx, gy, h) : MIST_GLYPHS[Math.floor(h * MIST_GLYPHS.length)];
      } else if (neighborMax > 0.44 && h > 0.56) {
        isEdge = true;
        ch = MIST_GLYPHS[Math.floor(h * MIST_GLYPHS.length)];
      }

      line += ch;
      if (ch !== ' ') {
        // Volumetric 3D relief: dense ink cores bulge forward (+z), wispy edges recede (-z)
        const zRelief = (a - 0.35) * 48 + (h - 0.5) * 18;
        cells.push({
          c,
          r,
          ch,
          density: Math.max(a, neighborMax * 0.35),
          isEdge,
          zRelief,
          seedHash,
        });
      }
    }
    lines.push(line);
  }

  return {
    char,
    cols,
    rows,
    lines,
    text: lines.join('\n'),
    cells,
  };
}

// High-Detail Perched ASCII Ink Sparrow on a 3D Sweeping Plum Branch (honoring user's reference image)
// Rich multi-family character palette (@ M W # % & 0 1 ☆ ✧ ° ÷ ± ╱ ╲ │ ─ ~ ≈ ◈)
// with a compact, localized prismatic iridescence corridor on the lower-right branch segment.
const BIRD_BRANCH_ART = Object.freeze([
  '                                          │ ║                       ',
  '            ` · , ✧ `           ·         │ ║          ,  ·   °  ✧  ',
  '        , ╱     │  : , `  + · °   + × + ∗   ╲ ·        │  ∗ `       ',
  '      ,   `   0             0      + + ° ◦   ╲        , ╱           ',
  '     0               ` ` · · · · · + ∗ ☆ · `  ╲      ÷ · ° ◦        ',
  '                                     + ╲ `   ╲ ÷ `   ╱ │            ',
  '                                       ╲ + `   ∗ · · │ │            ',
  '                   ,◈@#                 ╲ `   ╲ ∗ · · │             ',
  '                 <@M@##·             `   ╲  `   + ╲ · · │           ',
  '                 @@W@@## ·         ,  `   ╲  `     ╲ · · ╲          ',
  '                 @M@#@##(            `  ,  ╲  ·  °  ☆ · · !         ',
  '                  #@@@M#╲   · · @##+×++#+#% · · ─ ╲ ☆ ✧ · ╲         ',
  '         ` ` , `   ╱ ╲ ##╲  ∗ × + +    · ╱      ∗ ☆ + ∗ · · + ╲     ',
  '          · · · ` · · + + · · · · · °   ╱        ☆ ✧ ☆ · · · ° ╲    ',
  '              · · ∗ + × + + ÷ °       ╱              ☆ ☆ ·  ╲@M     ',
  '        · · · · · │ "       ╱       · · ╱ │                  ╲ !    ',
  '          · ·     `       ∗       ,   ╱   °                   ∗     ',
  '        ÷ `             ╱       0     )                        ·    ',
  '       0       1       ·                                            ',
  '                   0  )                                             ',
  '                     0                                              ',
  '                      1                  0                          ',
  '                         1                                          ',
]);

let _cachedBranchBird = null;

/**
 * Returns structured deterministic 3D cells for the detailed ASCII perched sparrow & branch artwork,
 * marking ONLY a compact lower-right branch corridor with prismWeight > 0 for localized "流光溢彩".
 */
export function getPrismaticBranchBirdAscii() {
  if (_cachedBranchBird) return _cachedBranchBird;

  const rows = BIRD_BRANCH_ART.length;
  const cols = BIRD_BRANCH_ART[0].length;
  const cells = [];

  for (let r = 0; r < rows; r++) {
    const line = BIRD_BRANCH_ART[r];
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === ' ') continue;

      const isBird = r >= 7 && r <= 13 && c >= 16 && c <= 27;
      // Compact localized iridescent corridor along the lower-right branch segment
      const dxPrism = (c - 54.5) / 11.2;
      const dyPrism = (r - 13.0) / 4.8;
      const dPrism = Math.hypot(dxPrism, dyPrism);
      const prismWeight = dPrism < 1.15 ? Math.max(0, 1 - dPrism / 1.15) : 0;

      const tone =
        ch === '@' || ch === '#' || ch === 'M' || ch === 'W' || ch === '◈'
          ? 1.0
          : ch === '+' || ch === '*' || ch === '∗' || ch === '×' || ch === '☆' || ch === '✧' || ch === '<' || ch === '%'
            ? 0.8
            : ch === '/' || ch === '\\' || ch === '╱' || ch === '╲' || ch === '|' || ch === '│' || ch === '║' || ch === '0' || ch === '1'
              ? 0.64
              : 0.46;

      // Real 3D sculptural depth: sparrow perches slightly forward (+45), upper distant twigs recede (-55), lower-right prism branch sweeps forward (+38)
      const zDepth = isBird
        ? 46 + (ch === '@' || ch === 'M' || ch === 'W' ? 14 : 4)
        : prismWeight > 0
          ? 34 * prismWeight + (r - 12) * 3.5
          : (r - 11) * 4.2 - Math.abs(c - 34) * 1.1;

      cells.push({
        col: c,
        row: r,
        ch,
        tone,
        isBird,
        prismWeight,
        zDepth,
        seedHash: Math.floor(hash2D(c, r, 73) * 997),
      });
    }
  }

  _cachedBranchBird = {
    cols,
    rows,
    cells,
    prismCenterNorm: { u: 54.5 / cols, v: 13.0 / rows },
    birdCenterNorm: { u: 21.5 / cols, v: 10.0 / rows },
  };
  return _cachedBranchBird;
}

/**
 * Builds high-resolution positioned ASCII character cells for "投字入风" so cast characters
 * materialize as crisp, flowing sculptural ASCII Chinese calligraphy before blowing away!
 */
export function buildCastAsciiCells(rawChar, cx, cy, spanPx = 295) {
  const art = rasterizeChineseAscii(rawChar, 32, 20);
  const cellW = spanPx / art.cols;
  const cellH = (spanPx * 0.96) / art.rows;
  const left = cx - (art.cols * cellW) * 0.5;
  const top = cy - (art.rows * cellH) * 0.5;

  const out = [];
  for (let i = 0; i < art.cells.length; i++) {
    const cell = art.cells[i];
    out.push({
      x: left + (cell.c + 0.5) * cellW,
      y: top + (cell.r + 0.5) * cellH,
      ch: cell.ch,
      density: cell.density,
      isEdge: cell.isEdge,
      zRelief: cell.zRelief,
      seedHash: cell.seedHash,
      normX: cell.c / Math.max(1, art.cols - 1),
    });
  }
  return { char: art.char, cols: art.cols, rows: art.rows, cells: out };
}
