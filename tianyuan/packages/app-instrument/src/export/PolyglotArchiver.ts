import {
  decodeGlyphLut,
  type OpticsAssetData,
} from "@tianyuan/gpu-optics";
import type { NcaDeterministicState } from "@tianyuan/gpu-nca";
import type { ContinuumQuantumState } from "@tianyuan/gpu-physics";
import {
  CIE_1931_XYZ_3X8,
  D65_ILLUMINANT_8,
  MINERAL_REFLECTANCE,
  MMIO,
  REC2020_TO_SRGB_3X3,
  SCREEN_COLS,
  SCREEN_ROWS,
  SPECTRAL_BANDS,
  TIANYUAN_SEED,
  XYZ_TO_REC2020_3X3,
  Xoshiro256PlusPlus,
  decodePolarityWord,
  q4_12ToFloat,
  q8_8ToFloat,
} from "@tianyuan/shared-abi";
import type { CosmicSnapshot } from "@tianyuan/sim-wasm";
import { encodePolyglotV2, wrapPolyglotV2Token } from "./PolyglotCodecV2.ts";
import type { UniverseSnapshotV2 } from "../temporal/UniverseSnapshot.ts";

export const POLYGLOT_MAGIC = "TY16POLY";
export const POLYGLOT_VERSION = 1;
export const POLYGLOT_TOKEN_PREFIX = "TY16P1:";

export interface GoldenColophonRegion {
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
  readonly localEntropyBits: number;
  readonly inkDensity: number;
  readonly entropyHeatmap: Float32Array;
  readonly gridCols: number;
  readonly gridRows: number;
}

export interface ShoushanSealGeometry {
  readonly polygonPoints: readonly (readonly [number, number])[];
  readonly chipCircles: readonly (readonly [number, number, number])[];
  readonly cinnabarHex: string;
  readonly seedHex: string;
}

export interface PolyglotMetadata {
  readonly version: number;
  readonly cosmicJdUt: number;
  readonly cosmicDriftTotal: number;
  readonly scaleLog10: number;
  readonly frameIndex: number;
  readonly epigraphyText: string;
  readonly ramSha256Hex: string;
  readonly solarTermName: string;
  readonly ganzhiSummary: string;
  readonly huangjiSummary: string;
  readonly exportPaused?: boolean;
  readonly continuumState?: ContinuumQuantumState;
  readonly ncaState?: NcaDeterministicState;
  /** Round 11 five-strata configuration (architecture is otherwise restored from RAM). */
  readonly r11Preset?: number;
  readonly r11WindMm?: number;
}

export interface PolyglotSnapshotInput {
  readonly ram: Uint16Array;
  readonly regs: Uint16Array;
  readonly pc: number;
  readonly sp: number;
  readonly cpsr: number;
  readonly cycles: number;
  readonly intercalaryReservoir: number;
  readonly vmStateBytes: Uint8Array;
  readonly wearMap: Float32Array;
  readonly cosmic: CosmicSnapshot;
  readonly scaleLog10: number;
  readonly frameIndex: number;
  readonly epigraphyText: string;
  readonly quantizedCells?: Uint32Array;
  readonly spectralField?: Float32Array;
  readonly glyphCodepointResolver?: (glyphId: number) => number;
  readonly exportPaused?: boolean;
  readonly continuumState?: ContinuumQuantumState;
  readonly ncaState?: NcaDeterministicState;
}

export interface ParsedPolyglotPayload {
  readonly vmStateBytes: Uint8Array;
  readonly wearMap: Float32Array;
  readonly metadata: PolyglotMetadata;
  readonly payloadSha256Hex: string;
}

// ============================================================================
// 1. Synchronous FIPS 180-4 / RFC 6234 SHA-256 (zero dependencies)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.byteLength * 8;
  const paddedLen = Math.ceil((data.byteLength + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.byteLength] = 0x80;
  const dv = new DataView(buf.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  dv.setUint32(paddedLen - 8, hiBits, false);
  dv.setUint32(paddedLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = dv.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false);
  outDv.setUint32(28, h7, false);
  return out;
}

export function sha256Hex(data: Uint8Array): string {
  const digest = sha256Bytes(data);
  let hex = "";
  for (let i = 0; i < digest.length; i += 1) {
    hex += digest[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function ramToLeBytes(ram: Uint16Array): Uint8Array {
  const len = Math.min(32768, ram.length);
  const out = new Uint8Array(len * 2);
  for (let i = 0; i < len; i += 1) {
    const w = ram[i] ?? 0;
    out[i * 2] = w & 0xff;
    out[i * 2 + 1] = (w >> 8) & 0xff;
  }
  return out;
}

// ============================================================================
// 2. 8-Band CIE Spectral -> Rec.2020 -> ACES -> sRGB Mineral Palette
// ============================================================================

function acesFilmic(x: number): number {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return Math.max(0, Math.min(1, (x * (a * x + b)) / (x * (c * x + d) + e)));
}

function linearToSrgbByte(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  const s =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255);
}

export function spectral8ToSrgbRgb(bands: ArrayLike<number>, exposure = 1.0): readonly [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let b = 0; b < SPECTRAL_BANDS; b += 1) {
    const rad = (bands[b] ?? 0) * (D65_ILLUMINANT_8[b] ?? 1) * exposure;
    x += rad * (CIE_1931_XYZ_3X8[0]?.[b] ?? 0);
    y += rad * (CIE_1931_XYZ_3X8[1]?.[b] ?? 0);
    z += rad * (CIE_1931_XYZ_3X8[2]?.[b] ?? 0);
  }
  const r20 = XYZ_TO_REC2020_3X3[0] * x + XYZ_TO_REC2020_3X3[1] * y + XYZ_TO_REC2020_3X3[2] * z;
  const g20 = XYZ_TO_REC2020_3X3[3] * x + XYZ_TO_REC2020_3X3[4] * y + XYZ_TO_REC2020_3X3[5] * z;
  const b20 = XYZ_TO_REC2020_3X3[6] * x + XYZ_TO_REC2020_3X3[7] * y + XYZ_TO_REC2020_3X3[8] * z;

  const rLin = REC2020_TO_SRGB_3X3[0] * r20 + REC2020_TO_SRGB_3X3[1] * g20 + REC2020_TO_SRGB_3X3[2] * b20;
  const gLin = REC2020_TO_SRGB_3X3[3] * r20 + REC2020_TO_SRGB_3X3[4] * g20 + REC2020_TO_SRGB_3X3[5] * b20;
  const bLin = REC2020_TO_SRGB_3X3[6] * r20 + REC2020_TO_SRGB_3X3[7] * g20 + REC2020_TO_SRGB_3X3[8] * b20;

  return [
    linearToSrgbByte(acesFilmic(Math.max(0, rLin))),
    linearToSrgbByte(acesFilmic(Math.max(0, gLin))),
    linearToSrgbByte(acesFilmic(Math.max(0, bLin))),
  ];
}

function rgbToHex(rgb: readonly [number, number, number]): string {
  return `#${rgb[0].toString(16).padStart(2, "0")}${rgb[1].toString(16).padStart(2, "0")}${rgb[2].toString(16).padStart(2, "0")}`;
}

export function computePhysicalMineralPalette(): {
  readonly paperHex: string;
  readonly inkHex: string;
  readonly cinnabarHex: string;
  readonly azuriteHex: string;
  readonly goldHex: string;
} {
  return {
    paperHex: rgbToHex(spectral8ToSrgbRgb(MINERAL_REFLECTANCE.XUAN_PAPER, 1.35)),
    inkHex: rgbToHex(spectral8ToSrgbRgb(MINERAL_REFLECTANCE.PINE_SOOT_INK, 1.0)),
    cinnabarHex: rgbToHex(spectral8ToSrgbRgb(MINERAL_REFLECTANCE.CINNABAR_HGS, 1.65)),
    azuriteHex: rgbToHex(spectral8ToSrgbRgb(MINERAL_REFLECTANCE.AZURITE_CUCO3, 1.65)),
    goldHex: rgbToHex(spectral8ToSrgbRgb(MINERAL_REFLECTANCE.GOLD_LEAF_AU, 1.4)),
  };
}

// ============================================================================
// 3. 2D Sliding-Window Shannon Entropy Heatmap & Golden Colophon Placement
// ============================================================================

/**
 * Compute 2D local Shannon entropy H(x,y) over the 256x128 character matrix and
 * locate the quietest golden-whitespace block for Song-block colophon & seal placement.
 */
export function findGoldenColophonRegion(
  charCodes: Uint32Array,
  winWidth = 22,
  winHeight = 24,
): GoldenColophonRegion {
  const cols = SCREEN_COLS;
  const rows = SCREEN_ROWS;
  const heatmap = new Float32Array(cols * rows);
  const hist = new Uint32Array(64);

  const stride = 2;
  const marginX = 6;
  const marginY = 4;
  const maxX0 = Math.max(marginX, cols - winWidth - marginX);
  const maxY0 = Math.max(marginY, rows - winHeight - marginY);
  const winArea = winWidth * winHeight;

  let bestScore = Infinity;
  let bestX = maxX0;
  let bestY = marginY;
  let bestEntropy = 0;
  let bestDensity = 0;

  for (let y0 = marginY; y0 <= maxY0; y0 += stride) {
    for (let x0 = marginX; x0 <= maxX0; x0 += stride) {
      hist.fill(0);
      let nonSpace = 0;
      for (let dy = 0; dy < winHeight; dy += 1) {
        const rowBase = (y0 + dy) * cols;
        for (let dx = 0; dx < winWidth; dx += 1) {
          const code = charCodes[rowBase + x0 + dx] ?? 0x20;
          if (code !== 0x20 && code !== 0x3000 && code !== 0) {
            nonSpace += 1;
          }
          const bucket = (Math.imul(code + 1, 2654435761) >>> 26) & 63;
          hist[bucket] = (hist[bucket] ?? 0) + 1;
        }
      }

      let entropy = 0;
      for (let b = 0; b < 64; b += 1) {
        const c = hist[b]!;
        if (c > 0) {
          const p = c / winArea;
          entropy -= p * Math.log2(p);
        }
      }

      const density = nonSpace / winArea;
      // Fill 2x2 heatmap block
      for (let sy = 0; sy < stride && y0 + sy < rows; sy += 1) {
        for (let sx = 0; sx < stride && x0 + sx < cols; sx += 1) {
          heatmap[(y0 + sy) * cols + (x0 + sx)] = entropy;
        }
      }

      // Golden-ratio corner aesthetic preference: lower-left or upper-right/lower-right quiet margin
      const cxNorm = (x0 + winWidth * 0.5) / cols;
      const cyNorm = (y0 + winHeight * 0.5) / rows;
      const distCenter = Math.hypot(cxNorm - 0.5, cyNorm - 0.5);
      const edgeBonus = Math.min(0.35, distCenter * 0.5);
      const score = entropy * 0.72 + density * 6.5 - edgeBonus;

      if (score < bestScore) {
        bestScore = score;
        bestX = x0;
        bestY = y0;
        bestEntropy = entropy;
        bestDensity = density;
      }
    }
  }

  return {
    x0: bestX,
    y0: bestY,
    width: winWidth,
    height: winHeight,
    localEntropyBits: bestEntropy,
    inkDensity: bestDensity,
    entropyHeatmap: heatmap,
    gridCols: cols,
    gridRows: rows,
  };
}

// ============================================================================
// 4. Song-Block Colophon & Procedural Shoushan Stone Cinnabar Seal
// ============================================================================

export function isFullWidthCodepoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6)
  );
}

export function buildSongColophonColumns(
  cosmic: CosmicSnapshot,
  ramSha8: string,
): readonly string[] {
  const hj = cosmic.huangji;
  const gz = cosmic.ganzhi;
  const lonInt = Math.floor(((cosmic.solarLongitudeDeg % 360) + 360) % 360);
  const col1 = `元${hj.yuan}${hj.huiBranch}会运${hj.yun}世${hj.shi}·${hj.nianHex}`;
  const col2 = `日躔${lonInt}度·${cosmic.solarTermName}`;
  const col3 = `${gz.year}${gz.month}${gz.day}${gz.shichen}`;
  const col4 = `印校${ramSha8.toUpperCase()}`;
  return [col1, col2, col3, col4];
}

/**
 * Generate a deterministic Shoushan-stone chipped cinnabar seal polygon & micro-fissure circles
 * seeded from the 64KB RAM SHA-256 hash (zero Math.random()).
 */
export function generateShoushanSealGeometry(ramSha256Hex: string): ShoushanSealGeometry {
  const seedHex = ramSha256Hex.slice(0, 16).padEnd(16, "0");
  const seed = BigInt(`0x${seedHex}`) ^ TIANYUAN_SEED;
  const rng = new Xoshiro256PlusPlus(seed);
  const palette = computePhysicalMineralPalette();

  const pts: [number, number][] = [];
  const segsPerSide = 6;
  const jitter = () => (Number(rng.nextU32() & 0xffff) / 65535 - 0.5) * 0.055;
  const chipDepth = () => {
    const u = Number(rng.nextU32() & 0xffff) / 65535;
    return u > 0.72 ? 0.045 * (u - 0.72) * 3.5 : 0;
  };

  // Top edge (0 -> 1, y ~ 0)
  for (let i = 0; i < segsPerSide; i += 1) {
    const t = i / segsPerSide;
    pts.push([Math.max(0, Math.min(1, t + jitter() * 0.3)), Math.max(0, chipDepth() + Math.abs(jitter()) * 0.4)]);
  }
  // Right edge (x ~ 1, y: 0 -> 1)
  for (let i = 0; i < segsPerSide; i += 1) {
    const t = i / segsPerSide;
    pts.push([Math.min(1, 1 - chipDepth() - Math.abs(jitter()) * 0.4), Math.max(0, Math.min(1, t + jitter() * 0.3))]);
  }
  // Bottom edge (x: 1 -> 0, y ~ 1)
  for (let i = 0; i < segsPerSide; i += 1) {
    const t = 1 - i / segsPerSide;
    pts.push([Math.max(0, Math.min(1, t + jitter() * 0.3)), Math.min(1, 1 - chipDepth() - Math.abs(jitter()) * 0.4)]);
  }
  // Left edge (x ~ 0, y: 1 -> 0)
  for (let i = 0; i < segsPerSide; i += 1) {
    const t = 1 - i / segsPerSide;
    pts.push([Math.max(0, chipDepth() + Math.abs(jitter()) * 0.4), Math.max(0, Math.min(1, t + jitter() * 0.3))]);
  }

  const chipCircles: [number, number, number][] = [];
  for (let c = 0; c < 18; c += 1) {
    const cx = Number(rng.nextU32() & 0xffff) / 65535;
    const cy = Number(rng.nextU32() & 0xffff) / 65535;
    const r = 0.014 + (Number(rng.nextU32() & 0xffff) / 65535) * 0.036;
    chipCircles.push([cx, cy, r]);
  }

  return {
    polygonPoints: pts,
    chipCircles,
    cinnabarHex: palette.cinnabarHex,
    seedHex,
  };
}

// ============================================================================
// 5. Character Matrix Decoding & Exact 256-Column UTF-8 Formatting
// ============================================================================

export function buildGlyphIdToCodepointTable(lutBuffer: ArrayBuffer): Uint32Array {
  const { records } = decodeGlyphLut(lutBuffer);
  let maxId = 2560;
  for (const r of records) {
    if (r.glyphId >= maxId) maxId = r.glyphId + 1;
  }
  const table = new Uint32Array(maxId).fill(0x20);
  for (const r of records) {
    table[r.glyphId] = r.codepoint;
  }
  return table;
}

export function extractScreenCharMatrix(input: PolyglotSnapshotInput): Uint32Array {
  const out = new Uint32Array(SCREEN_COLS * SCREEN_ROWS);
  const ram = input.ram;
  for (let y = 0; y < SCREEN_ROWS; y += 1) {
    for (let x = 0; x < SCREEN_COLS; x += 1) {
      const addr = (y << 8) | x;
      let cp = 0x20;
      if (input.quantizedCells !== undefined && input.glyphCodepointResolver !== undefined) {
        const gid = input.quantizedCells[addr * 4] ?? 0xffffffff;
        if (gid !== 0xffffffff) {
          cp = input.glyphCodepointResolver(gid);
        }
      }
      // Always preserve exact epigraphy & wall semantics where RAM owns display directly
      if (addr >= 0x6000 && addr < 0x7c00) {
        const w = ram[addr] ?? 0;
        if (w >= 0x20 && w !== 0x7f) cp = w;
      } else if (addr >= 0x3000 && addr < 0x6000) {
        const w = ram[addr] ?? 0;
        const density = w & 0xff;
        if (density >= 180) cp = 0x2588; // █
        else if (density >= 128) cp = 0x2593; // ▓
      } else if (addr >= 0x2080 && addr < 0x3000) {
        const w = ram[addr] ?? 0;
        if (w !== 0) cp = 0x2800 + (w & 0xff);
      } else if (cp === 0x20) {
        const w = ram[addr] ?? 0;
        if (w !== 0) {
          cp = "0123456789ABCDEF".charCodeAt(w & 0x0f);
        }
      }
      out[addr] = cp;
    }
  }
  return out;
}

/**
 * Format 256x128 codepoints with embedded vertical Song colophon inside the golden-whitespace
 * zone into an exact 256-display-column-wide UTF-8 tapestry (fullwidth CJK = 2 cols).
 */
export function renderUtf8Tapestry(
  charCodes: Uint32Array,
  colophon: GoldenColophonRegion,
  columns: readonly string[],
): string {
  const buf = new Uint32Array(charCodes);
  const x0 = colophon.x0;
  const y0 = colophon.y0;
  const w = colophon.width;
  const h = colophon.height;

  // Stamp Song-block colophon border in the golden-whitespace region
  for (let dy = 0; dy < h; dy += 1) {
    for (let dx = 0; dx < w; dx += 1) {
      const gx = x0 + dx;
      const gy = y0 + dy;
      if (gx >= SCREEN_COLS || gy >= SCREEN_ROWS) continue;
      let cp = 0x20;
      if (dy === 0 && dx === 0) cp = 0x2554;
      else if (dy === 0 && dx === w - 1) cp = 0x2557;
      else if (dy === h - 1 && dx === 0) cp = 0x255a;
      else if (dy === h - 1 && dx === w - 1) cp = 0x255d;
      else if (dy === 0 || dy === h - 1) cp = 0x2550;
      else if (dx === 0 || dx === w - 1) cp = 0x2551;
      buf[gy * SCREEN_COLS + gx] = cp;
    }
  }

  // Write vertical columns right-to-left in traditional woodblock order
  const colSpacing = Math.max(3, Math.floor((w - 4) / Math.max(1, columns.length)));
  for (let c = 0; c < columns.length; c += 1) {
    const colStr = columns[c] ?? "";
    const gx = x0 + w - 4 - c * colSpacing;
    if (gx <= x0 + 1) break;
    for (let r = 0; r < colStr.length && r + 2 < h - 1; r += 1) {
      const gy = y0 + 2 + r;
      buf[gy * SCREEN_COLS + gx] = colStr.charCodeAt(r);
    }
  }
  // Cinnabar seal mark at lower-left corner of colophon frame
  if (h >= 6 && w >= 8) {
    const sy = y0 + h - 3;
    const sx = x0 + 2;
    buf[sy * SCREEN_COLS + sx] = 0x5929; // 天
    buf[(sy + 1) * SCREEN_COLS + sx] = 0x5143; // 元
  }

  const lines: string[] = [];
  for (let y = 0; y < SCREEN_ROWS; y += 1) {
    let line = "";
    let col = 0;
    let x = 0;
    while (col < SCREEN_COLS && x < SCREEN_COLS) {
      const cp = buf[y * SCREEN_COLS + x] ?? 0x20;
      const safeCp = cp === 0 || cp === 0x0a || cp === 0x0d ? 0x20 : cp;
      const cw = isFullWidthCodepoint(safeCp) ? 2 : 1;
      if (col + cw > SCREEN_COLS) {
        line += " ";
        col += 1;
        break;
      }
      line += String.fromCharCode(safeCp);
      col += cw;
      x += cw;
    }
    while (col < SCREEN_COLS) {
      line += " ";
      col += 1;
    }
    lines.push(line);
  }
  return lines.join("\n");
}

// ============================================================================
// 6. Base64url + deflate-raw Polyglot Binary Payload Serialization
// ============================================================================

export function encodeBase64Url(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const trip = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(trip >> 18) & 63];
    out += alphabet[(trip >> 12) & 63];
    if (i + 1 < bytes.length) out += alphabet[(trip >> 6) & 63];
    if (i + 2 < bytes.length) out += alphabet[trip & 63];
  }
  return out;
}

export function decodeBase64Url(str: string): Uint8Array {
  const clean = str.replace(/\s+/g, "").replace(/=+$/, "");
  const lut = new Int16Array(128).fill(-1);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (let i = 0; i < alphabet.length; i += 1) {
    lut[alphabet.charCodeAt(i)] = i;
  }
  const fullQuads = Math.floor(clean.length / 4);
  const rem = clean.length % 4;
  if (rem === 1) throw new Error("Invalid Base64url payload length");
  const outLen = fullQuads * 3 + (rem === 2 ? 1 : rem === 3 ? 2 : 0);
  const out = new Uint8Array(outLen);
  let wi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = lut[clean.charCodeAt(i)] ?? -1;
    const c1 = lut[clean.charCodeAt(i + 1)] ?? -1;
    const c2 = i + 2 < clean.length ? (lut[clean.charCodeAt(i + 2)] ?? -1) : 0;
    const c3 = i + 3 < clean.length ? (lut[clean.charCodeAt(i + 3)] ?? -1) : 0;
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error("Corrupt Base64url character in Polyglot scroll");
    }
    const trip = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[wi++] = (trip >> 16) & 0xff;
    if (i + 2 < clean.length) out[wi++] = (trip >> 8) & 0xff;
    if (i + 3 < clean.length) out[wi++] = trip & 0xff;
  }
  return out;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  // Attach a no-op catch so a stream error never surfaces as an unhandled
  // rejection; the readable side still reports the real failure.
  const writePromise = writer.write(copy).then(() => writer.close()).catch(() => undefined);
  try {
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } finally {
    await writePromise;
  }
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  // Swallow the writer-side rejection; the readable side raises the real error.
  const writePromise = writer.write(copy).then(() => writer.close()).catch(() => undefined);
  try {
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  } finally {
    await writePromise;
  }
}

export function packPolyglotBinaryPayload(
  vmStateBytes: Uint8Array,
  wearMap: Float32Array,
  metadata: PolyglotMetadata,
): Uint8Array {
  const metaJson = new TextEncoder().encode(JSON.stringify(metadata));
  const wearByteLen = 32768 * 4;
  const headerLen = 28;
  const bodyLen = headerLen + vmStateBytes.byteLength + wearByteLen + metaJson.byteLength;
  const total = new Uint8Array(bodyLen + 32);
  const dv = new DataView(total.buffer);

  for (let i = 0; i < 8; i += 1) {
    total[i] = POLYGLOT_MAGIC.charCodeAt(i);
  }
  dv.setUint32(8, POLYGLOT_VERSION, true);
  dv.setUint32(12, 0, true);
  dv.setUint32(16, vmStateBytes.byteLength, true);
  dv.setUint32(20, wearByteLen, true);
  dv.setUint32(24, metaJson.byteLength, true);

  let off = headerLen;
  total.set(vmStateBytes, off);
  off += vmStateBytes.byteLength;

  for (let i = 0; i < 32768; i += 1) {
    dv.setFloat32(off + i * 4, wearMap[i] ?? 0, true);
  }
  off += wearByteLen;

  total.set(metaJson, off);
  off += metaJson.byteLength;

  const digest = sha256Bytes(total.subarray(0, bodyLen));
  total.set(digest, bodyLen);
  return total;
}

export function unpackPolyglotBinaryPayload(raw: Uint8Array): ParsedPolyglotPayload {
  if (raw.byteLength < 60) {
    throw new Error("Polyglot payload truncated");
  }
  const magic = String.fromCharCode(...raw.subarray(0, 8));
  if (magic !== POLYGLOT_MAGIC) {
    throw new Error(`Invalid Polyglot magic header: ${magic}`);
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const version = dv.getUint32(8, true);
  if (version !== POLYGLOT_VERSION) {
    throw new Error(`Unsupported Polyglot version: ${version}`);
  }
  const vmLen = dv.getUint32(16, true);
  const wearLen = dv.getUint32(20, true);
  const metaLen = dv.getUint32(24, true);
  const bodyLen = 28 + vmLen + wearLen + metaLen;
  if (raw.byteLength !== bodyLen + 32) {
    throw new Error("Polyglot payload length mismatch");
  }
  const expectedSha = raw.subarray(bodyLen, bodyLen + 32);
  const actualSha = sha256Bytes(raw.subarray(0, bodyLen));
  for (let i = 0; i < 32; i += 1) {
    if (expectedSha[i] !== actualSha[i]) {
      throw new Error("Polyglot SHA-256 integrity verification failed");
    }
  }

  let off = 28;
  const vmStateBytes = raw.slice(off, off + vmLen);
  off += vmLen;
  const wearMap = new Float32Array(32768);
  const wearCount = Math.min(32768, Math.floor(wearLen / 4));
  for (let i = 0; i < wearCount; i += 1) {
    wearMap[i] = dv.getFloat32(off + i * 4, true);
  }
  off += wearLen;
  const metaJsonStr = new TextDecoder().decode(raw.subarray(off, off + metaLen));
  const metadata = JSON.parse(metaJsonStr) as PolyglotMetadata;

  let payloadSha256Hex = "";
  for (let i = 0; i < 32; i += 1) {
    payloadSha256Hex += actualSha[i]!.toString(16).padStart(2, "0");
  }

  return {
    vmStateBytes,
    wearMap,
    metadata,
    payloadSha256Hex,
  };
}

// ============================================================================
// 7. PolyglotArchiver: 4 Lossless Export Formats & Drag-Drop Cold-Boot Restore
// ============================================================================

export class PolyglotArchiver {
  private readonly glyphToCodepoint: Uint32Array | null;

  public constructor(assets?: OpticsAssetData) {
    this.glyphToCodepoint = assets ? buildGlyphIdToCodepointTable(assets.lut) : null;
  }

  public resolveGlyphCodepoint(glyphId: number): number {
    if (this.glyphToCodepoint === null) return 0x20;
    return this.glyphToCodepoint[glyphId] ?? 0x20;
  }

  /**
   * 1. Export Self-Hosting Executable `.tianyuan.txt` Polyglot Scroll:
   * - Top half: exact 256x128 UTF-8 character edition with entropy-placed Song colophon
   * - Bottom half: Song-border encapsulated `deflate-raw + Base64url` complete hardware state
   */
  public async exportPolyglot(input: PolyglotSnapshotInput): Promise<{
    readonly text: string;
    readonly ramSha256Hex: string;
    readonly colophon: GoldenColophonRegion;
    readonly seal: ShoushanSealGeometry;
  }> {
    const parts = this.buildScrollParts(input);
    const ramSha256Hex = parts.ramSha256Hex;
    const ramSha8 = ramSha256Hex.slice(0, 8).toUpperCase();
    const colophon = parts.colophon;
    const tapestry = parts.tapestry;
    const seal = parts.seal;

    const hj = input.cosmic.huangji;
    const gz = input.cosmic.ganzhi;
    const huangjiSummary = `Yuan=${hj.yuan} Hui=${hj.huiBranch} Yun=${hj.yun} Shi=${hj.shi} Nian=${hj.nian} (${hj.nianHex})`;
    const ganzhiSummary = `${gz.year}/${gz.month}/${gz.day}/${gz.shichen}`;

    const metadata: PolyglotMetadata = {
      version: POLYGLOT_VERSION,
      cosmicJdUt: input.cosmic.jdUt,
      cosmicDriftTotal: input.cosmic.intercalaryDriftTotal,
      scaleLog10: input.scaleLog10,
      frameIndex: input.frameIndex,
      epigraphyText: input.epigraphyText,
      ramSha256Hex,
      solarTermName: input.cosmic.solarTermName,
      ganzhiSummary,
      huangjiSummary,
      r11Preset: (input.ram[MMIO.STRATA_PRESET] ?? 0) & 3,
      r11WindMm: (input.ram[MMIO.STRATA_WIND_MM] ?? 0) / 256,
      ...(input.exportPaused !== undefined ? { exportPaused: input.exportPaused } : {}),
      ...(input.continuumState ? { continuumState: input.continuumState } : {}),
      ...(input.ncaState ? { ncaState: input.ncaState } : {}),
    };

    const packed = packPolyglotBinaryPayload(input.vmStateBytes, input.wearMap, metadata);
    const compressed = await deflateRaw(packed);
    const b64 = encodeBase64Url(compressed);
    const token = `${POLYGLOT_TOKEN_PREFIX}${b64}`;

    const footer = wrapPolyglotV2Token(
      token,
      `TIANYUAN-16 POLYGLOT SCROLL · ${input.cosmic.solarTermName} · SHA256:${ramSha8}`,
      `SHAO-YONG:${huangjiSummary.slice(0, 48)} | ${ganzhiSummary}`,
    );

    return {
      text: `${tapestry}\n${footer}`,
      ramSha256Hex,
      colophon,
      seal,
    };
  }

  /**
   * Round 15 — the V2 scroll.
   *
   * The same self-hosting tapestry as V1, but the payload block now carries a
   * complete `UniverseSnapshotV2`: the VM, the continuum solvers, the NCA,
   * the acoustic grid, the Qi ink field and the five optical strata. A
   * restored V2 scroll therefore resumes the *physics*, not only the
   * picture.
   */
  public async exportPolyglotV2(
    input: PolyglotSnapshotInput,
    snapshot: UniverseSnapshotV2,
  ): Promise<{
    readonly text: string;
    readonly ramSha256Hex: string;
    readonly colophon: GoldenColophonRegion;
    readonly seal: ShoushanSealGeometry;
    readonly physicalHash: string;
  }> {
    const parts = this.buildScrollParts(input);
    const ramSha256Hex = parts.ramSha256Hex;
    const token = await encodePolyglotV2(snapshot);
    const hj = input.cosmic.huangji;
    const gz = input.cosmic.ganzhi;
    const huangjiSummary = `Yuan=${hj.yuan} Hui=${hj.huiBranch} Yun=${hj.yun} Shi=${hj.shi} Nian=${hj.nian} (${hj.nianHex})`;
    const ganzhiSummary = `${gz.year}/${gz.month}/${gz.day}/${gz.shichen}`;
    const footer = wrapPolyglotV2Token(
      token,
      `TIANYUAN-16 POLYGLOT SCROLL V2 · ${input.cosmic.solarTermName} · SHA256:${ramSha256Hex.slice(0, 8).toUpperCase()}`,
      `SHAO-YONG:${huangjiSummary.slice(0, 48)} | ${ganzhiSummary}`,
    );
    return {
      text: `${parts.tapestry}\n${footer}`,
      ramSha256Hex,
      colophon: parts.colophon,
      seal: parts.seal,
      physicalHash: snapshot.physicalHash,
    };
  }

  /** The shared tapestry / colophon / seal construction of both scroll formats. */
  private buildScrollParts(input: PolyglotSnapshotInput): {
    readonly tapestry: string;
    readonly ramSha256Hex: string;
    readonly colophon: GoldenColophonRegion;
    readonly seal: ShoushanSealGeometry;
  } {
    const ramSha256Hex = sha256Hex(ramToLeBytes(input.ram));
    const ramSha8 = ramSha256Hex.slice(0, 8).toUpperCase();
    const charCodes = extractScreenCharMatrix({
      ...input,
      glyphCodepointResolver: input.glyphCodepointResolver ?? ((g) => this.resolveGlyphCodepoint(g)),
    });
    const colophon = findGoldenColophonRegion(charCodes);
    const columns = buildSongColophonColumns(input.cosmic, ramSha8);
    const tapestry = renderUtf8Tapestry(charCodes, colophon, columns);
    const seal = generateShoushanSealGeometry(ramSha256Hex);
    return { tapestry, ramSha256Hex, colophon, seal };
  }

  /**
   * Parse and SHA-256 verify any `.tianyuan.txt` Polyglot scroll for instant cold-boot recovery.
   */
  public async parsePolyglot(text: string): Promise<ParsedPolyglotPayload> {
    const startIdx = text.indexOf(POLYGLOT_TOKEN_PREFIX);
    if (startIdx < 0) {
      throw new Error("No TY16P1 payload block found in .tianyuan.txt file");
    }
    const endBoxIdx = text.indexOf("╚", startIdx);
    const rawBlock = endBoxIdx > startIdx ? text.slice(startIdx, endBoxIdx) : text.slice(startIdx);
    const payloadChars = rawBlock
      .slice(POLYGLOT_TOKEN_PREFIX.length)
      .replace(/[║\s]/g, "");
    const compressed = decodeBase64Url(payloadChars);
    const raw = await inflateRaw(compressed);
    return unpackPolyglotBinaryPayload(raw);
  }

  /**
   * 2. Export Infinite-Scaling Vector SVG (`viewBox="0 0 3840 2160"`) with physical
   * spectral palette, grid-locked glyphs, Song colophon & Shoushan stone cinnabar seal.
   */
  public exportSvg(input: PolyglotSnapshotInput): string {
    const W = 3840;
    const H = 2160;
    const cellW = W / SCREEN_COLS; // 15
    const cellH = H / SCREEN_ROWS; // 16.875
    const palette = computePhysicalMineralPalette();
    const polarity = decodePolarityWord(input.ram[MMIO.POLARITY_INVERT] ?? 0);
    const isYin = polarity >= 0.5;
    const bg = isYin ? "#050608" : palette.paperHex;
    const fg = isYin ? palette.paperHex : palette.inkHex;

    const ramSha256Hex = sha256Hex(ramToLeBytes(input.ram));
    const ramSha8 = ramSha256Hex.slice(0, 8).toUpperCase();
    const charCodes = extractScreenCharMatrix({
      ...input,
      glyphCodepointResolver: input.glyphCodepointResolver ?? ((g) => this.resolveGlyphCodepoint(g)),
    });
    const colophon = findGoldenColophonRegion(charCodes);
    const columns = buildSongColophonColumns(input.cosmic, ramSha8);
    const seal = generateShoushanSealGeometry(ramSha256Hex);

    const escapeXml = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    const glyphElements: string[] = [];
    for (let y = 0; y < SCREEN_ROWS; y += 1) {
      for (let x = 0; x < SCREEN_COLS; x += 1) {
        if (
          x >= colophon.x0 &&
          x < colophon.x0 + colophon.width &&
          y >= colophon.y0 &&
          y < colophon.y0 + colophon.height
        ) {
          continue;
        }
        const cp = charCodes[y * SCREEN_COLS + x] ?? 0x20;
        if (cp === 0x20 || cp === 0) continue;
        const px = (x * cellW + cellW * 0.5).toFixed(2);
        const py = (y * cellH + cellH * 0.78).toFixed(2);
        const addr = (y << 8) | x;
        const fill =
          addr >= 0x2000 && addr < 0x2080
            ? palette.goldHex
            : addr >= 0x2080 && addr < 0x3000
              ? palette.azuriteHex
              : addr >= 0x6000 && addr < 0x7c00
                ? palette.cinnabarHex
                : fg;
        glyphElements.push(
          `<text x="${px}" y="${py}" fill="${fill}">${escapeXml(String.fromCharCode(cp))}</text>`,
        );
      }
    }

    // Colophon box + vertical Song calligraphy + chipped Shoushan cinnabar seal
    const bx = colophon.x0 * cellW;
    const by = colophon.y0 * cellH;
    const bw = colophon.width * cellW;
    const bh = colophon.height * cellH;

    const colophonTexts: string[] = [];
    const colSpacingPx = (bw - cellW * 4) / Math.max(1, columns.length);
    for (let c = 0; c < columns.length; c += 1) {
      const colStr = columns[c] ?? "";
      const cx = bx + bw - cellW * 2 - c * colSpacingPx;
      for (let r = 0; r < colStr.length; r += 1) {
        const cy = by + cellH * (2.5 + r);
        if (cy >= by + bh - cellH * 1.5) break;
        colophonTexts.push(
          `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" fill="${fg}" font-size="14">${escapeXml(colStr[r]!)}</text>`,
        );
      }
    }

    const sealSize = 54;
    const sealX = bx + 22;
    const sealY = by + bh - sealSize - 18;
    const sealPoints = seal.polygonPoints
      .map(([nx, ny]) => `${(sealX + nx * sealSize).toFixed(2)},${(sealY + ny * sealSize).toFixed(2)}`)
      .join(" ");
    const sealChips = seal.chipCircles
      .map(
        ([cx, cy, r]) =>
          `<circle cx="${(sealX + cx * sealSize).toFixed(2)}" cy="${(sealY + cy * sealSize).toFixed(2)}" r="${(r * sealSize).toFixed(2)}" fill="${bg}"/>`,
      )
      .join("");

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
      `<rect width="${W}" height="${H}" fill="${bg}"/>`,
      `<g font-family="'Noto Serif CJK SC','Songti SC','IBM Plex Mono',monospace" font-size="13.5" text-anchor="middle">`,
      glyphElements.join(""),
      `</g>`,
      `<g>`,
      `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${bg}" fill-opacity="0.92" stroke="${fg}" stroke-width="2.5"/>`,
      `<rect x="${(bx + 5).toFixed(1)}" y="${(by + 5).toFixed(1)}" width="${(bw - 10).toFixed(1)}" height="${(bh - 10).toFixed(1)}" fill="none" stroke="${fg}" stroke-width="1"/>`,
      `<g font-family="'Noto Serif CJK SC','Songti SC',serif" text-anchor="middle">${colophonTexts.join("")}</g>`,
      `<polygon points="${sealPoints}" fill="${seal.cinnabarHex}"/>`,
      sealChips,
      `<text x="${(sealX + sealSize * 0.5).toFixed(1)}" y="${(sealY + sealSize * 0.44).toFixed(1)}" fill="${bg}" font-family="serif" font-size="18" font-weight="bold" text-anchor="middle">天</text>`,
      `<text x="${(sealX + sealSize * 0.5).toFixed(1)}" y="${(sealY + sealSize * 0.84).toFixed(1)}" fill="${bg}" font-family="serif" font-size="18" font-weight="bold" text-anchor="middle">元</text>`,
      `</g>`,
      `</svg>`,
    ].join("\n");
  }

  /**
   * 3. Export Lossless 4K Optical Woodblock Print PNG (`3840×2160`)
   */
  public async exportPng4k(
    input: PolyglotSnapshotInput,
    sourceCanvas?: HTMLCanvasElement,
  ): Promise<Blob> {
    const W = 3840;
    const H = 2160;
    const offscreen = new OffscreenCanvas(W, H);
    const ctx = offscreen.getContext("2d");
    if (ctx === null) {
      throw new Error("OffscreenCanvas 2D context unavailable for 4K export");
    }

    const palette = computePhysicalMineralPalette();
    const polarity = decodePolarityWord(input.ram[MMIO.POLARITY_INVERT] ?? 0);
    const isYin = polarity >= 0.5;
    const bg = isYin ? "#050608" : palette.paperHex;
    const fg = isYin ? palette.paperHex : palette.inkHex;

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // If live WebGPU/WebGL2 optical canvas is supplied, upscale crisp optical radiance backdrop
    if (sourceCanvas !== undefined && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sourceCanvas, 0, 0, W, H);
    } else if (input.spectralField !== undefined) {
      const tmp = new OffscreenCanvas(512, 256);
      const tCtx = tmp.getContext("2d")!;
      const img = tCtx.createImageData(512, 256);
      for (let i = 0; i < 512 * 256; i += 1) {
        const bands = input.spectralField.subarray(i * 8, i * 8 + 8);
        const [r, g, b] = spectral8ToSrgbRgb(bands, 1.0);
        img.data[i * 4 + 0] = r;
        img.data[i * 4 + 1] = g;
        img.data[i * 4 + 2] = b;
        img.data[i * 4 + 3] = 255;
      }
      tCtx.putImageData(img, 0, 0);
      ctx.drawImage(tmp, 0, 0, W, H);
    }

    const ramSha256Hex = sha256Hex(ramToLeBytes(input.ram));
    const ramSha8 = ramSha256Hex.slice(0, 8).toUpperCase();
    const charCodes = extractScreenCharMatrix({
      ...input,
      glyphCodepointResolver: input.glyphCodepointResolver ?? ((g) => this.resolveGlyphCodepoint(g)),
    });
    const colophon = findGoldenColophonRegion(charCodes);
    const columns = buildSongColophonColumns(input.cosmic, ramSha8);
    const seal = generateShoushanSealGeometry(ramSha256Hex);

    const cellW = W / SCREEN_COLS;
    const cellH = H / SCREEN_ROWS;

    // If no live sourceCanvas was provided, draw crisp vector character grid
    if (sourceCanvas === undefined) {
      ctx.font = '13.5px "Noto Serif CJK SC", "IBM Plex Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = fg;
      for (let y = 0; y < SCREEN_ROWS; y += 1) {
        for (let x = 0; x < SCREEN_COLS; x += 1) {
          const cp = charCodes[y * SCREEN_COLS + x] ?? 0x20;
          if (cp === 0x20 || cp === 0) continue;
          ctx.fillText(String.fromCharCode(cp), (x + 0.5) * cellW, (y + 0.5) * cellH);
        }
      }
    }

    // Stamp Song-block colophon & chipped Shoushan stone cinnabar seal into golden whitespace
    const bx = colophon.x0 * cellW;
    const by = colophon.y0 * cellH;
    const bw = colophon.width * cellW;
    const bh = colophon.height * cellH;

    ctx.save();
    ctx.fillStyle = bg;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(bx, by, bw, bh);
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.lineWidth = 1.0;
    ctx.strokeRect(bx + 6, by + 6, bw - 12, bh - 12);

    ctx.fillStyle = fg;
    ctx.font = '15px "Noto Serif CJK SC", "Songti SC", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const colSpacingPx = (bw - cellW * 4) / Math.max(1, columns.length);
    for (let c = 0; c < columns.length; c += 1) {
      const colStr = columns[c] ?? "";
      const cx = bx + bw - cellW * 2 - c * colSpacingPx;
      for (let r = 0; r < colStr.length; r += 1) {
        const cy = by + cellH * (2.5 + r);
        if (cy >= by + bh - cellH * 1.5) break;
        ctx.fillText(colStr[r]!, cx, cy);
      }
    }

    // Procedural Shoushan stone chipped cinnabar seal
    const sealSize = 54;
    const sealX = bx + 22;
    const sealY = by + bh - sealSize - 18;
    ctx.beginPath();
    for (let i = 0; i < seal.polygonPoints.length; i += 1) {
      const [nx, ny] = seal.polygonPoints[i]!;
      const px = sealX + nx * sealSize;
      const py = sealY + ny * sealSize;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = seal.cinnabarHex;
    ctx.fill();

    ctx.fillStyle = bg;
    for (const [cx, cy, r] of seal.chipCircles) {
      ctx.beginPath();
      ctx.arc(sealX + cx * sealSize, sealY + cy * sealSize, r * sealSize, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = 'bold 18px "Noto Serif CJK SC", serif';
    ctx.fillText("天", sealX + sealSize * 0.5, sealY + sealSize * 0.36);
    ctx.fillText("元", sealX + sealSize * 0.5, sealY + sealSize * 0.72);
    ctx.restore();

    return offscreen.convertToBlob({ type: "image/png" });
  }

  /**
   * 4. Format Industrial Dot-Matrix Scientific Survey Report for `@media print` (`Ctrl+P`).
   */
  public formatPrintSurveyReport(input: PolyglotSnapshotInput): string {
    const ramSha = sha256Hex(ramToLeBytes(input.ram)).toUpperCase();
    const charCodes = extractScreenCharMatrix({
      ...input,
      glyphCodepointResolver: input.glyphCodepointResolver ?? ((g) => this.resolveGlyphCodepoint(g)),
    });
    const colophon = findGoldenColophonRegion(charCodes);
    const columns = buildSongColophonColumns(input.cosmic, ramSha.slice(0, 8));
    const tapestry = renderUtf8Tapestry(charCodes, colophon, columns);

    const regsLine1 = Array.from({ length: 8 }, (_, i) =>
      `R${i.toString().padStart(2, "0")}=${(input.regs[i] ?? 0).toString(16).padStart(4, "0")}`,
    ).join(" ");
    const regsLine2 = Array.from({ length: 8 }, (_, i) =>
      `R${(i + 8).toString().padStart(2, "0")}=${(input.regs[i + 8] ?? 0).toString(16).padStart(4, "0")}`,
    ).join(" ");

    const mmioSummary = [
      `OPT_ATT=${q8_8ToFloat(input.ram[MMIO.OPTICS_CASCADE_ATTEN] ?? 0).toFixed(3)}`,
      `W_SLICE=${q4_12ToFloat(input.ram[MMIO.SO4_W_SLICE] ?? 0).toFixed(3)}`,
      `SCALE_10=${input.scaleLog10.toFixed(3)}`,
      `HBAR_EFF=${q8_8ToFloat(input.ram[MMIO.TDSE_HBAR_EFF] ?? 0).toFixed(3)}`,
      `FDTD_C=${q8_8ToFloat(input.ram[MMIO.FDTD_WAVE_C] ?? 0).toFixed(4)}`,
      `POL=${(input.ram[MMIO.POLARITY_INVERT] ?? 0) !== 0 ? "YIN" : "YANG"}`,
    ].join(" | ");

    const hj = input.cosmic.huangji;
    const gz = input.cosmic.ganzhi;
    return [
      "================================================================================================================================",
      "  TIANYUAN-16 COMPUTATIONAL MONUMENT :: INDUSTRIAL DOT-MATRIX SURVEY ARCHIVE (CTRL+P)",
      "================================================================================================================================",
      `  EPOCH / JD(UT) : ${input.cosmic.jdUt.toFixed(6)}   | SOLAR TERM : ${input.cosmic.solarTermName} (${input.cosmic.solarLongitudeDeg.toFixed(4)} deg)`,
      `  SHAO-YONG      : Yuan ${hj.yuan} Hui ${hj.huiBranch} Yun ${hj.yun} Shi ${hj.shi} Nian ${hj.nian} [${hj.yunHex}/${hj.shiHex}/${hj.nianHex}]`,
      `  GAN-ZHI        : ${gz.year}年 ${gz.month}月 ${gz.day}日 ${gz.shichen}时  | FRAME=${input.frameIndex} | CYCLES=${input.cycles}`,
      `  VM REGISTERS   : PC=0x${input.pc.toString(16).padStart(4, "0")} SP=0x${input.sp.toString(16).padStart(4, "0")} CPSR=0x${input.cpsr.toString(16).padStart(4, "0")} DRIFT=${input.intercalaryReservoir.toFixed(8)}`,
      `  ${regsLine1}`,
      `  ${regsLine2}`,
      `  MMIO TELEMETRY : ${mmioSummary}`,
      `  RAM SHA-256    : ${ramSha}`,
      `  COLOPHON ZONE  : (${colophon.x0},${colophon.y0}) ${colophon.width}x${colophon.height} H=${colophon.localEntropyBits.toFixed(3)} bits`,
      "--------------------------------------------------------------------------------------------------------------------------------",
      tapestry,
      "================================================================================================================================",
    ].join("\n");
  }
}
