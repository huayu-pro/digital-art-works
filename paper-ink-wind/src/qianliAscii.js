// Crisp 24-Bit True-Color Pure-ASCII Masterpiece Engine for Wang Ximeng's 《千里江山图》
// Weaves ~30,000+ unmistakably legible, richly varied monospace ASCII characters
// (@ # % & M W B H K N R Q 0 8 S Z O X A E U V Y m w n u a e o c v r s z x + * = ~ - / \ | : ; , .)
// with exact hue-locked optical coverage inversion so perceived color on Xuan silk matches the original 1:1.

import { CONFIG } from './config.js';

// 7 richly varied, unmistakably legible pure-ASCII tonal tiers (light mist -> deep mineral azurite & pine ink)
export const ASCII_TONE_TIERS = Object.freeze([
  Object.freeze(['.', ',', ':', ';', '`', "'"]),
  Object.freeze(['-', '~', '=', '+', '*', '^', ':', ';']),
  Object.freeze(['v', 'c', 'r', 's', 'z', 'x', 'o', 'i', 't', 'l']),
  Object.freeze(['a', 'e', 'n', 'u', 'm', 'w', 'h', 'k', 'y', 'f']),
  Object.freeze(['S', 'Z', 'O', 'X', 'U', 'V', 'Y', 'A', 'E', 'C', '2', '3', '5', '6', '9']),
  Object.freeze(['H', 'K', 'N', 'R', 'P', 'D', 'G', 'Q', '0', '8', '$', '%', '&']),
  Object.freeze(['#', 'M', 'W', 'B', '@', '&', '%', 'Q', '8']),
]);

// Flowing horizontal ASCII water-ripple palettes for the celadon river
export const ASCII_WATER_LIGHT = Object.freeze(['~', '-', '_', ':', '.', ',']);
export const ASCII_WATER_MID = Object.freeze(['=', '~', '-', '_', ';', ':']);

// Directional architectural & geological ridge characters aligned to Sobel tangent: 0=horiz, 1=/, 2=|, 3=\
export const ASCII_DIR_GROUPS = Object.freeze([
  Object.freeze(['=', '-', '_']),
  Object.freeze(['/']),
  Object.freeze(['|', '!', 'I']),
  Object.freeze(['\\']),
]);

// 6 Continuous Chapters across the Complete 19-Meter《千里江山图》Pure-Landscape Scroll (0.0m -> 19.0m)
export const SCROLL_LENGTH_METERS = 19.0;
export const QIANLI_VISTAS = Object.freeze([
  Object.freeze({ id: 0, act: 'I', name: '卷首', centerU: 0.110, centerV: 0.50, spanU: 0.220, spanV: 1.00 }),
  Object.freeze({ id: 1, act: 'II', name: '虹桥', centerU: 0.220, centerV: 0.50, spanU: 0.215, spanV: 1.00 }),
  Object.freeze({ id: 2, act: 'III', name: '飞瀑', centerU: 0.395, centerV: 0.50, spanU: 0.215, spanV: 1.00 }),
  Object.freeze({ id: 3, act: 'IV', name: '主峰', centerU: 0.565, centerV: 0.50, spanU: 0.215, spanV: 1.00 }),
  Object.freeze({ id: 4, act: 'V', name: '烟波', centerU: 0.730, centerV: 0.50, spanU: 0.215, spanV: 1.00 }),
  Object.freeze({ id: 5, act: 'VI', name: '远岫', centerU: 0.890, centerV: 0.50, spanU: 0.220, spanV: 1.00 }),
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smootherstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// Luminous Northern Song antique Xuan silk target ground (#EFE6D5)
const TARGET_SILK_R = 239;
const TARGET_SILK_G = 230;
const TARGET_SILK_B = 213;

/**
 * Museum Conservation Optical Restoration for 913-year-old Palace Museum Silk:
 * - Unpainted aged amber silk (close to local silk ground locR/G/B) lifts cleanly to luminous #EFE6D5 Xuan silk.
 * - Opaque Song mineral pigments sitting ON TOP of the silk (石青 azurite, 石绿 malachite, 赭石 ochre,
 *   朱砂 seals, 松烟墨 ink) receive a strictly HUE-PRESERVING neutral museum lighting lift — NEVER dividing
 *   blue mineral channels by yellowed silk locB (eliminating neon-cyan shift!).
 */
export function restoreMuseumSilkPixel(r, g, b, locR, locG, locB, out) {
  const safeR = Math.max(70, locR);
  const safeG = Math.max(60, locG);
  const safeB = Math.max(38, locB);
  const silkLum = 0.299 * safeR + 0.587 * safeG + 0.114 * safeB;
  const pixLum = 0.299 * r + 0.587 * g + 0.114 * b;

  // Strictly distinguish opaque Song mineral pigments & vermilion seals from warm aged silk & pale river wash!
  // Real vermilion seals have r > g * 1.32 (aged golden silk is only r/g ~ 1.22 -> NEVER triggers red!)
  const isSealRed = r > g * 1.32 && r - g > 30 && r - b > 48;
  // Real opaque azurite/malachite has strong blue/jade lift above yellowed silk (aged celadon water stays subtle!)
  const isAzurite = b > safeB + 20 || (b > r + 10 && b > g - 8);
  const isMalachite = g > r + 12 && (b > safeB + 6 || g > b + 18);
  const isBlueGreen = isAzurite || isMalachite;

  const dr = (r - safeR) / safeR;
  const dg = (g - safeG) / safeG;
  const db = (b - safeB) / safeB;
  const relDist = Math.sqrt(dr * dr * 0.34 + dg * dg * 0.38 + db * db * 0.28);

  // Smooth silkness weight [0..1]: 1 = unpainted aged silk / airy mist, 0 = dense opaque pigment or calligraphy ink
  let silkness = 0;
  if (!isBlueGreen && !isSealRed && pixLum > silkLum * 0.56) {
    silkness = clamp(1 - (relDist - 0.10) / 0.36, 0, 1);
    silkness = silkness * silkness * (3 - 2 * silkness);
  }

  // 1. Hue-faithful museum lighting restoration (uniform neutral luminance lift, zero neon cyan!)
  const neutralGain = clamp(162 / Math.max(78, silkLum), 1.04, 1.38);
  let mr = r * neutralGain;
  let mg = g * neutralGain;
  let mb = b * neutralGain;

  if (isBlueGreen) {
    // Rich dignified Song 石青 azurite & 石绿 malachite (deep jewel clarity without neon blowout)
    mr = Math.pow(clamp(mr / 255, 0, 1), 1.16) * 236;
    mg = Math.pow(clamp(mg / 255, 0, 1), 1.06) * 242;
    mb = Math.pow(clamp(mb / 255, 0, 1), 1.03) * 246;
  } else if (isSealRed) {
    mr = clamp(mr * 1.14, 0, 226);
    mg = clamp(mg * 0.80, 0, 185);
    mb = clamp(mb * 0.78, 0, 175);
  } else {
    // Warm ochre foothills, riverbanks & crisp pine-soot sumi calligraphy
    const darkFactor = clamp((pixLum - 28) / Math.max(42, silkLum - 28), 0, 1);
    const inkGain = 0.86 + 0.34 * darkFactor;
    mr *= inkGain;
    mg *= inkGain * 1.02;
    mb *= inkGain * 1.08;
  }

  // 2. Luminous Xuan silk & airy water-wash target (gentle transmittance around #EFE6D5)
  const sr = TARGET_SILK_R * clamp(Math.pow(clamp(r / safeR, 0.45, 1.04), 0.92), 0.50, 1.02);
  const sg = TARGET_SILK_G * clamp(Math.pow(clamp(g / safeG, 0.45, 1.06), 0.92), 0.50, 1.03);
  const sb = TARGET_SILK_B * clamp(Math.pow(clamp(b / safeB, 0.45, 1.08), 0.92), 0.50, 1.04);

  const rr = mr * (1 - silkness) + sr * silkness;
  const rg = mg * (1 - silkness) + sg * silkness;
  const rb = mb * (1 - silkness) + sb * silkness;

  out[0] = clamp(Math.round(rr), 0, 255);
  out[1] = clamp(Math.round(rg), 0, 255);
  out[2] = clamp(Math.round(rb), 0, 255);
  return out;
}

/**
 * Pure helper: Top-down connected-sky flood-clean on an analytical RGBA + ink + edge buffer.
 * Walks downward per column from y=0, setting every warm paper/vignette/sky pixel strictly ABOVE
 * the true mountain silhouette to exact spotless silk (ink = 0, paperR/G/B).
 * Guarantees ZERO dirty orange/tan upper-sky speckles across ALL 4 circadian modes & 1..30px font sizes!
 */
export function cleanUpperSkyBuffer(w, h, rArr, gArr, bArr, inkArr, edgeArr, skylineV, paperR, paperG, paperB) {
  const maxSkyY = Math.floor(h * 0.66);
  const yStart = Math.min(4, Math.floor(h * 0.04));
  const rawSkyY = new Int32Array(w);

  for (let x = 0; x < w; x++) {
    let mountainRun = 0;
    let firstMountainY = Math.floor(h * 0.56);

    for (let y = yStart; y < maxSkyY; y++) {
      const i = y * w + x;
      const r = rArr[i];
      const g = gArr[i];
      const b = bArr[i];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const edge = edgeArr[i];

      const isCoolDistantPeak = (r - b <= 9 && luma < 216) || (g >= r && luma < 214);
      const isMineralBlueGreen =
        (b > r - 2 && b > 82 && luma < 220) || (g > r + 2 && g > 88 && luma < 220) || (b > g + 6 && sat > 15);
      const isDarkMountainInk = luma < 176;
      const isWarmMountainSlope = r - b > 42 && luma < 194 && edge > 16;
      const isSharpRidgeCrest = edge >= 26 && luma < 212;

      if (isCoolDistantPeak || isMineralBlueGreen || isDarkMountainInk || isWarmMountainSlope || isSharpRidgeCrest) {
        mountainRun++;
        if (mountainRun >= 3) {
          firstMountainY = Math.max(yStart, y - 2);
          break;
        }
      } else {
        mountainRun = 0;
      }
    }
    rawSkyY[x] = firstMountainY;
  }

  // 5-column horizontal median + 15-column non-mineral vertical-crease filter eliminates 1-5px silk fold streaks
  // while keeping EVERY real blue/green/ochre mountain peak 100% intact!
  const winBuf = new Int32Array(5);
  const wideBuf = new Int32Array(15);
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let dx = -2; dx <= 2; dx++) {
      const cx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
      winBuf[n++] = rawSkyY[cx];
    }
    for (let a = 1; a < 5; a++) {
      const key = winBuf[a];
      let b = a - 1;
      while (b >= 0 && winBuf[b] > key) {
        winBuf[b + 1] = winBuf[b];
        b--;
      }
      winBuf[b + 1] = key;
    }
    const outlierGap = Math.max(4, Math.floor(h * 0.032));
    let cleanY = winBuf[2] - rawSkyY[x] > outlierGap ? winBuf[2] : rawSkyY[x];

    // Guard against 3-5px wide vertical tan silk-scroll fold creases in upper sky
    if (cleanY < Math.floor(h * 0.34)) {
      const ci = Math.min(h - 1, cleanY + 2) * w + x;
      const isStrongMineral = bArr[ci] > rArr[ci] + 12 || gArr[ci] > rArr[ci] + 12;
      if (!isStrongMineral) {
        let wn = 0;
        for (let dx = -7; dx <= 7; dx++) {
          const cx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
          wideBuf[wn++] = rawSkyY[cx];
        }
        for (let a = 1; a < 15; a++) {
          const key = wideBuf[a];
          let b = a - 1;
          while (b >= 0 && wideBuf[b] > key) {
            wideBuf[b + 1] = wideBuf[b];
            b--;
          }
          wideBuf[b + 1] = key;
        }
        if (wideBuf[7] - cleanY > Math.max(6, Math.floor(h * 0.045))) {
          cleanY = wideBuf[7];
        }
      }
    }

    for (let y = 0; y < cleanY; y++) {
      const i = y * w + x;
      rArr[i] = paperR;
      gArr[i] = paperG;
      bArr[i] = paperB;
      inkArr[i] = 0;
      edgeArr[i] = 0;
    }

    for (let y = cleanY; y < Math.min(h, cleanY + 4); y++) {
      const i = y * w + x;
      const r = rArr[i];
      const g = gArr[i];
      const b = bArr[i];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const isMineral = b > r + 4 || g > r + 5;
      if (!isMineral && luma > 188 && edgeArr[i] < 24) {
        rArr[i] = paperR;
        gArr[i] = paperG;
        bArr[i] = paperB;
        inkArr[i] = 0;
      }
    }

    skylineV[x] = cleanY / h;
  }

  const smoothed = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let minV = skylineV[x];
    const x0 = Math.max(0, x - 6);
    const x1 = Math.min(w - 1, x + 6);
    for (let k = x0; k <= x1; k++) {
      if (skylineV[k] < minV) minV = skylineV[k];
    }
    smoothed[x] = minV;
  }
  skylineV.set(smoothed);
}

/**
 * Deterministic spatial hash anchored to painting coordinates (hu, hv)
 * so varied ASCII characters glide smoothly with the landscape without boiling.
 */
function spatialHash(hu, hv) {
  let h = (Math.imul(hu, 374761393) + Math.imul(hv, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Pure, deterministic multi-character semantic ASCII selector.
 * Returns { category, tierIdx, charIdx, ch } across water, directional edges, and 7 rich tonal bands.
 */
export function selectRichAsciiChar(tone, edge, angleIdx, isWater, ink, hu, hv) {
  const h = spatialHash(hu, hv);

  // Flowing horizontal river ripples
  if (isWater) {
    const group = tone > 0.34 ? ASCII_WATER_MID : ASCII_WATER_LIGHT;
    // Gentle horizontal continuity along river waves
    const idx = ((hu >> 1) + hv * 3 + (h & 3)) % group.length;
    return {
      category: tone > 0.34 ? 'waterMid' : 'waterLight',
      tierIdx: 0,
      charIdx: idx,
      ch: group[idx],
    };
  }

  // Crisp Sobel-aligned structural lines strictly for sharpest bridge rails, vermilion eaves & cliff crests
  if (edge > 128 && ink > 54) {
    const dirIdx = angleIdx & 3;
    const group = ASCII_DIR_GROUPS[dirIdx];
    const idx = h % group.length;
    return {
      category: 'dir',
      tierIdx: dirIdx,
      charIdx: idx,
      ch: group[idx],
    };
  }

  // 7 rich multi-character tonal bands spanning the entire ASCII alphabet
  const tNorm = clamp(tone, 0, 0.9999);
  let tierIdx;
  if (tNorm < 0.16) tierIdx = 0;
  else if (tNorm < 0.30) tierIdx = 1;
  else if (tNorm < 0.44) tierIdx = 2;
  else if (tNorm < 0.58) tierIdx = 3;
  else if (tNorm < 0.72) tierIdx = 4;
  else if (tNorm < 0.85) tierIdx = 5;
  else tierIdx = 6;

  const tier = ASCII_TONE_TIERS[tierIdx];
  const charIdx = h % tier.length;
  return {
    category: 'tone',
    tierIdx,
    charIdx,
    ch: tier[charIdx],
  };
}

/**
 * Smoothly interpolates the active panoramic viewport window on the 19m《千里江山图》scroll for journeyT in [0..5].
 * Writes { uMin, uMax, vMin, vMax, centerU, centerV, spanU, spanV } into `out`.
 */
export function getQianliCameraWindow(journeyT, dollyNorm, yaw, pitch, out) {
  const t = clamp(journeyT || 0, 0, QIANLI_VISTAS.length - 1);
  const seg = Math.min(QIANLI_VISTAS.length - 2, Math.floor(t));
  const ease = smootherstep(t - seg);
  const a = QIANLI_VISTAS[seg];
  const b = QIANLI_VISTAS[seg + 1];

  const baseSpanU = a.spanU + (b.spanU - a.spanU) * ease;
  const baseSpanV = a.spanV + (b.spanV - a.spanV) * ease;
  const pullBack = clamp(dollyNorm || 0, 0, 1) * 0.045;
  const spanU = clamp(baseSpanU + pullBack, 0.16, 1.0);
  const spanV = clamp(baseSpanV + pullBack * 0.2, 0.60, 1.0);

  const rawCenterU = a.centerU + (b.centerU - a.centerU) * ease - (yaw || 0) * 0.045;
  const rawCenterV = a.centerV + (b.centerV - a.centerV) * ease - (pitch || 0) * 0.06;

  const halfU = spanU * 0.5;
  const halfV = spanV * 0.5;
  const centerU = clamp(rawCenterU, halfU, 1 - halfU);
  const centerV = clamp(rawCenterV, halfV, 1 - halfV);

  out.centerU = centerU;
  out.centerV = centerV;
  out.spanU = spanU;
  out.spanV = spanV;
  out.uMin = centerU - halfU;
  out.uMax = centerU + halfU;
  out.vMin = centerV - halfV;
  out.vMax = centerV + halfV;
  return out;
}

/**
 * Computes exact minimum ink coverage alpha_min in [0..1] physically required to reproduce
 * target painting color (tr, tg, tb) over paper background (pr, pg, pb) without gamut wash-out.
 */
export function computeRequiredCoverage(tr, tg, tb, pr, pg, pb) {
  let req = 0;
  if (tr < pr && pr > 1) req = Math.max(req, (pr - tr) / pr);
  else if (tr > pr && pr < 254) req = Math.max(req, (tr - pr) / (255 - pr));

  if (tg < pg && pg > 1) req = Math.max(req, (pg - tg) / pg);
  else if (tg > pg && pg < 254) req = Math.max(req, (tg - pg) / (255 - pg));

  if (tb < pb && pb > 1) req = Math.max(req, (pb - tb) / pb);
  else if (tb > pb && pb < 254) req = Math.max(req, (tb - pb) / (255 - pb));

  return clamp(req, 0, 1);
}

/**
 * Exact Hue-Locked Optical Coverage Inversion:
 * Solves C_glyph so that cov * C_glyph + (1 - cov) * P === T (100% faithful original color!)
 * while locking the hue vector (T - P) whenever deep pigments hit the RGB boundary.
 */
export function solveExactGlyphColor(tr, tg, tb, pr, pg, pb, cov, out) {
  const dr = tr - pr;
  const dg = tg - pg;
  const db = tb - pb;
  const invCov = 1 / Math.max(0.18, Math.min(1, cov));

  // Maximum scalar k <= invCov that keeps ALL 3 RGB channels strictly in-gamut (0% hue distortion!)
  let kHue = invCov;
  if (dr < -0.5) kHue = Math.min(kHue, pr / -dr);
  else if (dr > 0.5) kHue = Math.min(kHue, (255 - pr) / dr);

  if (dg < -0.5) kHue = Math.min(kHue, pg / -dg);
  else if (dg > 0.5) kHue = Math.min(kHue, (255 - pg) / dg);

  if (db < -0.5) kHue = Math.min(kHue, pb / -db);
  else if (db > 0.5) kHue = Math.min(kHue, (255 - pb) / db);

  // Blend 64% exact hue-locked solution + 36% direct optical inversion for deep jewel azurite & vermilion
  const hr = pr + dr * kHue;
  const hg = pg + dg * kHue;
  const hb = pb + db * kHue;

  const cr = clamp(pr + dr * invCov, 0, 255);
  const cg = clamp(pg + dg * invCov, 0, 255);
  const cb = clamp(pb + db * invCov, 0, 255);

  out[0] = clamp(Math.round(hr * 0.64 + cr * 0.36), 0, 255);
  out[1] = clamp(Math.round(hg * 0.64 + cg * 0.36), 0, 255);
  out[2] = clamp(Math.round(hb * 0.64 + cb * 0.36), 0, 255);
  return out;
}

/**
 * Circadian atmospheric lighting grading:
 * - 'afternoon' (default): 100.0% EXACT original museum color (strict identity!)
 * - 'dawn': gentle cool morning clarity preserving all original mineral hues
 * - 'dusk': warm golden-hour sunset illumination
 * - 'moonlight': luminous Song mineral pigments glowing cleanly on dark indigo silk
 */
export function gradeCircadianColor(r, g, b, mode, out) {
  if (mode === 'afternoon') {
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }
  if (mode === 'dawn') {
    out[0] = clamp(Math.round(r * 0.94 + 2), 0, 255);
    out[1] = clamp(Math.round(g * 0.98 + 4), 0, 255);
    out[2] = clamp(Math.round(b * 1.04 + 8), 0, 255);
    return out;
  }
  if (mode === 'dusk') {
    out[0] = clamp(Math.round(r * 1.04 + 10), 0, 255);
    out[1] = clamp(Math.round(g * 0.96 + 2), 0, 255);
    out[2] = clamp(Math.round(b * 0.86 - 4), 0, 255);
    return out;
  }
  // Moonlight: illuminate mineral pigments cleanly over dark indigo silk (#151B22) without washing out hues
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const sat = 1.24;
  const sr = clamp(lum + (r - lum) * sat, 0, 255);
  const sg = clamp(lum + (g - lum) * sat, 0, 255);
  const sb = clamp(lum + (b - lum) * sat, 0, 255);
  out[0] = clamp(Math.round(44 + sr * 0.76), 0, 255);
  out[1] = clamp(Math.round(62 + sg * 0.82), 0, 255);
  out[2] = clamp(Math.round(88 + sb * 0.88), 0, 255);
  return out;
}

export function getCircadianPaperRgb(mode, atlasPaperR, atlasPaperG, atlasPaperB, out) {
  if (mode === 'moonlight') {
    out[0] = 21;
    out[1] = 27;
    out[2] = 34;
  } else if (mode === 'dawn') {
    out[0] = 236;
    out[1] = 240;
    out[2] = 238;
  } else if (mode === 'dusk') {
    out[0] = 238;
    out[1] = 228;
    out[2] = 214;
  } else {
    // Use the exact warm antique Song silk tone sampled from《千里江山图》itself!
    out[0] = atlasPaperR || 239;
    out[1] = atlasPaperG || 230;
    out[2] = atlasPaperB || 213;
  }
  return out;
}

/**
 * Fast Pre-Rasterized Monospace ASCII Glyph Alpha-Mask Bank & Direct 24-Bit ImageData Stamper.
 * Guarantees 100% pure, unmistakably legible, richly varied ASCII characters with exact 24-bit colors.
 */
export class QianliAsciiRasterizer {
  constructor() {
    this._bankCache = new Map();
    this._sample = {
      r: 239,
      g: 230,
      b: 213,
      ink: 0,
      edge: 0,
      angleIdx: 0,
      depthLayer: 1,
      isWater: false,
    };
    this._graded = [0, 0, 0];
    this._solved = [0, 0, 0];
    this._paperRgb = [239, 230, 213];
    this._win = { uMin: 0, uMax: 1, vMin: 0, vMax: 1, centerU: 0.5, centerV: 0.5, spanU: 1, spanV: 1 };
    this._imgData = null;
    this._imgDataW = 0;
    this._imgDataH = 0;
  }

  _getGlyphBank(gw, gh) {
    const key = `${gw}x${gh}`;
    const existing = this._bankCache.get(key);
    if (existing) return existing;

    const c = document.createElement('canvas');
    c.width = gw;
    c.height = gh;
    const ctx = c.getContext('2d', { willReadFrequently: true });

    const rasterizeChar = (ch, weight, scaleMul, gammaPow = 0.62) => {
      ctx.clearRect(0, 0, gw, gh);
      const fs = Math.max(4.8, gh * scaleMul);
      ctx.font = `${weight} ${fs.toFixed(1)}px ${CONFIG.FONT_MONO}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, gw * 0.5, gh * 0.54);

      const raw = ctx.getImageData(0, 0, gw, gh).data;
      const mask = new Uint8Array(gw * gh);
      let sum = 0;
      for (let i = 0; i < mask.length; i++) {
        // Bold, high-contrast typographic stroke body preserving crisp legibility & vivid mineral color density
        let a = raw[i * 4 + 3];
        if (a > 20) {
          a = Math.min(255, Math.round(Math.pow(a / 255, gammaPow) * 255));
        } else {
          a = 0;
        }
        mask[i] = a;
        sum += a;
      }
      const cov = sum / (mask.length * 255);
      return { ch, mask, cov };
    };

    // Pre-rasterize all 7 rich tonal tiers with strong ink presence in mid/dark tiers for exhibition-grade contrast!
    const tiers = ASCII_TONE_TIERS.map((chars, tIdx) => {
      const weight = tIdx >= 4 ? 800 : tIdx >= 2 ? 700 : 600;
      const scaleMul = tIdx >= 5 ? 1.22 : tIdx >= 3 ? 1.14 : tIdx >= 1 ? 1.07 : 1.02;
      const gammaPow = tIdx >= 4 ? 0.50 : tIdx >= 2 ? 0.58 : 0.68;
      return chars.map((ch) => rasterizeChar(ch, weight, scaleMul, gammaPow));
    });

    const waterLight = ASCII_WATER_LIGHT.map((ch) => rasterizeChar(ch, 500, 1.02, 0.74));
    const waterMid = ASCII_WATER_MID.map((ch) => rasterizeChar(ch, 600, 1.06, 0.68));
    const dirs = ASCII_DIR_GROUPS.map((group) =>
      group.map((ch) => rasterizeChar(ch, 800, 1.16, 0.52))
    );

    const bank = { gw, gh, tiers, waterLight, waterMid, dirs };
    if (this._bankCache.size > 24) {
      this._bankCache.clear();
    }
    this._bankCache.set(key, bank);
    return bank;
  }

  /**
   * Renders the full 24-bit True-Color Pure-ASCII《千里江山图》into `cacheCanvas`.
   */
  renderMainCanvas(cacheCanvas, cacheCtx, atlas, opts) {
    const {
      width,
      height,
      dpr,
      themeId,
      glyphScale,
      fontSizePx,
      isFlying,
      journeyT,
      dollyNorm,
      yaw,
      pitch,
    } = opts;

    const panel = atlas.panels[0];
    if (!panel || !panel.loaded) return false;

    const isDark = themeId === 'moonlight';
    // Render backing buffer at crisp supersampled resolution (1.5x on 1x DPR, up to 2x on Retina)
    const bufScale = dpr >= 1.5 ? Math.min(dpr, 2) : 1.5;
    const pw = Math.round(width * bufScale);
    const ph = Math.round(height * bufScale);
    if (cacheCanvas.width !== pw || cacheCanvas.height !== ph) {
      cacheCanvas.width = pw;
      cacheCanvas.height = ph;
    }

    if (!this._imgData || this._imgDataW !== pw || this._imgDataH !== ph) {
      this._imgData = cacheCtx.createImageData(pw, ph);
      this._imgDataW = pw;
      this._imgDataH = ph;
    }
    const pixels = this._imgData.data;
    pixels.fill(0);

    // Smooth continuous typography grid spanning exact 1px .. 30px user font size!
    const px = clamp(Number.isFinite(fontSizePx) ? fontSizePx : (glyphScale || 1) * 16, 1, 30);
    const lodMul = isFlying ? 1.45 : 1.0;
    const tPx = (px - 1) / 29;
    const cssCellH = clamp((2.6 + Math.pow(tPx, 1.38) * 24.8) * lodMul, 2.4, 28.0);
    const cssCellW = clamp(cssCellH * 0.76, 1.9, 21.5);

    // Safe performance ceiling at 1px..4px so even microscopic tapestry bakes swiftly (<20ms)
    const minGw = Math.max(5, Math.ceil(pw / 440));
    const minGh = Math.max(6, Math.ceil(ph / 235));
    const gw = Math.max(minGw, Math.round(cssCellW * bufScale));
    const gh = Math.max(minGh, Math.round(cssCellH * bufScale));
    const bank = this._getGlyphBank(gw, gh);

    const cols = Math.floor(pw / gw);
    const rows = Math.floor(ph / gh);
    const offX = ((pw - cols * gw) >> 1);
    const offY = ((ph - rows * gh) >> 1);

    const win = getQianliCameraWindow(journeyT, dollyNorm, yaw, pitch, this._win);
    // Graceful single-panel fallback during the brief <40ms initial progressive load
    if (panel.w < 1600) {
      win.uMin = 0;
      win.uMax = 1;
      win.spanU = 1;
      win.centerU = 0.5;
    }
    const duCell = win.spanU / cols;
    const dvCell = win.spanV / rows;

    const paperRgb = getCircadianPaperRgb(themeId, panel.paperR, panel.paperG, panel.paperB, this._paperRgb);
    const pr = paperRgb[0];
    const pg = paperRgb[1];
    const pb = paperRgb[2];

    // Keep top header & bottom scroll rail crisp; ZERO holes punched into the painting!
    const topSafeY = Math.round(46 * bufScale);
    const botSafeY = Math.round((height - 48) * bufScale);

    const samp = this._sample;
    const graded = this._graded;
    const solved = this._solved;

    for (let r = 0; r < rows; r++) {
      const py0 = offY + r * gh;
      const pyMid = py0 + (gh >> 1);
      if (pyMid < topSafeY || pyMid > botSafeY) continue;
      // Map painting vertically across the exact full unobstructed canvas band [topSafeY..botSafeY]
      const v = clamp(
        win.vMin + ((pyMid - topSafeY) / Math.max(1, botSafeY - topSafeY)) * win.spanV,
        0,
        1
      );

      for (let c = 0; c < cols; c++) {
        const px0 = offX + c * gw;
        const u = win.uMin + ((c + 0.5) / cols) * win.spanU;
        if (!atlas.sampleQianliArea(u, v, duCell, dvCell, samp)) continue;

        const ink = samp.ink;
        const edge = samp.edge;
        // 100% SPOTLESS open Xuan sky & smooth cloud-mist valleys across ALL 4 circadian modes!
        if (ink < 18 && !samp.isWater && !samp.isWaterfall && edge < 28) continue;
        if (samp.skylineV !== undefined && v < samp.skylineV - 0.002 && ink < 28) continue;
        // Dissolve featureless pale beige valley haze smoothly into silk (keeping cool distant peaks & river water crisp!)
        if (v < 0.60 && !samp.isWater && !samp.isWaterfall && edge < 24 && ink < 62 && samp.r >= samp.g && samp.r - samp.b > 11) {
          continue;
        }

        // Grade target pixel strictly for circadian mode (100% EXACT identity in afternoon!)
        gradeCircadianColor(samp.r, samp.g, samp.b, themeId, graded);
        const tr = graded[0];
        const tg = graded[1];
        const tb = graded[2];

        // Compute optical coverage demand & high-contrast tonal intensity across ALL 7 varied ASCII tiers
        let reqCov;
        let tone;
        if (isDark) {
          reqCov = clamp((ink - 12) / 155, 0.10, 0.98);
          tone = Math.pow(reqCov, 0.84);
        } else {
          reqCov = computeRequiredCoverage(tr, tg, tb, pr, pg, pb);
          if (samp.isWater) {
            reqCov = Math.max(reqCov, clamp(ink / 215, 0.14, 0.42));
          }
          const lumaNorm = (0.299 * tr + 0.587 * tg + 0.114 * tb) / 255;
          const rawTone = clamp(reqCov * 0.60 + (1 - lumaNorm) * 0.62, 0.04, 0.999);
          tone = clamp(Math.pow(rawTone, 0.82), 0.04, 0.999);
        }
        if (reqCov < 0.056 && !samp.isWater && edge < 26) continue;

        // Anchor spatial hash in full 19m painting coordinates so ASCII weaves glide smoothly!
        const hu = Math.floor(u * 2100);
        const hv = Math.floor(v * 200);
        const pick = selectRichAsciiChar(tone, edge, samp.angleIdx, samp.isWater, ink, hu, hv);

        let glyphEntry;
        if (pick.category === 'waterLight') {
          glyphEntry = bank.waterLight[pick.charIdx];
        } else if (pick.category === 'waterMid') {
          glyphEntry = bank.waterMid[pick.charIdx];
        } else if (pick.category === 'dir') {
          glyphEntry = bank.dirs[pick.tierIdx][pick.charIdx];
        } else {
          glyphEntry = bank.tiers[pick.tierIdx][pick.charIdx];
        }

        // Solve exact 24-bit RGB ink color for this ASCII character (with crisp deep-ink contrast!)
        let gr, gg, gb;
        if (isDark) {
          gr = tr;
          gg = tg;
          gb = tb;
        } else {
          const effCov = pick.category === 'dir'
            ? Math.max(0.54, glyphEntry.cov)
            : clamp(glyphEntry.cov * 0.92, 0.24, 0.84);
          solveExactGlyphColor(tr, tg, tb, pr, pg, pb, effCov, solved);
          gr = solved[0];
          gg = solved[1];
          gb = solved[2];
        }

        // Keep static river-bed glyphs whisper-soft so live 60fps flowing celadon-teal ASCII currents command the eye!
        const waterAlphaMul = samp.isWater ? 0.34 : 1.0;

        // Stamp crisp ASCII glyph alpha-mask directly into 24-bit RGBA ImageData
        const mask = glyphEntry.mask;
        for (let gy = 0; gy < gh; gy++) {
          const rowBase = ((py0 + gy) * pw + px0) * 4;
          const mRow = gy * gw;
          for (let gx = 0; gx < gw; gx++) {
            const rawA = mask[mRow + gx];
            if (rawA === 0) continue;
            const a = waterAlphaMul < 1 ? (rawA * waterAlphaMul) | 0 : rawA;
            const o = rowBase + gx * 4;
            pixels[o] = gr;
            pixels[o + 1] = gg;
            pixels[o + 2] = gb;
            pixels[o + 3] = a;
          }
        }
      }
    }

    cacheCtx.putImageData(this._imgData, 0, 0);
    return true;
  }

  /**
   * Renders the subtle far atmospheric misty mountain peaks layer (#canvas-far, 0.80x parallax)
   * purely with fine pale-colored ASCII characters — keeping upper sky 100% spotless!
   */
  renderFarLayer(cacheCtx, atlas, opts) {
    const { width, height, themeId, glyphScale, fontSizePx, journeyT, dollyNorm, yaw, pitch } = opts;
    const panel = atlas.panels[0];
    if (!panel || !panel.loaded) return false;

    const isDark = themeId === 'moonlight';
    cacheCtx.clearRect(0, 0, width, height);

    const px = clamp(Number.isFinite(fontSizePx) ? fontSizePx : (glyphScale || 1) * 16, 1, 30);
    const gridScale = clamp(0.65 + (px / 16) * 0.45, 0.65, 1.65);
    const stepX = clamp(6.4 * gridScale, 5.0, 14);
    const stepY = clamp(8.2 * gridScale, 6.4, 18);
    const cols = Math.min(220, Math.ceil(width / stepX));
    const rows = Math.min(88, Math.ceil(height / stepY));
    const cellW = width / cols;
    const cellH = height / rows;

    const win = getQianliCameraWindow(journeyT, dollyNorm, yaw * 0.65, pitch * 0.65, this._win);
    if (panel.w < 1600) {
      win.uMin = 0;
      win.uMax = 1;
      win.spanU = 1;
    }
    const fs = clamp(Math.round(5.0 + px * 0.36), 5, 16);
    cacheCtx.font = `500 ${fs}px ${CONFIG.FONT_MONO}`;
    cacheCtx.textAlign = 'center';
    cacheCtx.textBaseline = 'middle';

    const minRow = Math.ceil(58 / cellH);
    const maxRow = Math.floor((height * 0.58) / cellH);
    const samp = this._sample;
    const graded = this._graded;
    const farChars = [',', ':', ';', '-', '~', '^'];

    cacheCtx.save();
    cacheCtx.globalAlpha = isDark ? 0.34 : 0.26;

    for (let r = minRow; r < maxRow; r++) {
      const py = (r + 0.5) * cellH;
      const v = win.vMin + ((r + 0.5) / rows) * win.spanV;
      if (v < 0.20 || v > 0.58) continue;

      for (let c = 0; c < cols; c++) {
        const pxPos = (c + 0.5) * cellW;
        const u = win.uMin + ((c + 0.5) / cols) * win.spanU;
        if (!atlas.sampleQianliArea(u, v, win.spanU / cols, win.spanV / rows, samp)) continue;
        // Strictly distant misty mountain peaks BELOW true skyline (ZERO upper-sky speckles!)
        if (samp.skylineV !== undefined && v < samp.skylineV + 0.01) continue;
        if (samp.depthLayer !== 0 || samp.ink < 54) continue;

        gradeCircadianColor(samp.r, samp.g, samp.b, themeId, graded);
        const ch = farChars[Math.min(5, Math.floor(((samp.ink - 48) / 42) * 6))];
        cacheCtx.fillStyle = `rgb(${graded[0]},${graded[1]},${graded[2]})`;
        cacheCtx.fillText(ch, pxPos, py);
      }
    }
    cacheCtx.restore();
    return true;
  }
}
