import { GLYPH_CELL_PIXELS, RD_ASCII_GLYPH_OFFSET, RD_L1_GLYPH_COUNT } from "@tianyuan/shared-abi";
import { createSourceCell, localSsim, pruneCandidates, quantizeCell, type RdGlyph } from "./rdReference.ts";

export interface SsimSummary { readonly ssim: number; readonly cells: number }

export function sceneNormalLuminance(width: number, height: number, variant = 0): Uint8Array {
  const source = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const nx = (x / width * 2 - 1) * 1.8, ny = (y / height * 2 - 1) * 1.8;
    const radial = Math.sqrt(nx * nx + ny * ny);
    const nx3 = Math.sin(nx * (9 + variant) + ny * 4) * Math.cos(ny * 7);
    const ny3 = Math.cos(ny * 11 - nx * 3) * Math.sin(nx * 5);
    const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, radial * 0.45)));
    const value = Math.max(0, Math.min(1, 0.25 + 0.38 * nx3 + 0.32 * ny3 + 0.3 * nz));
    const offset = (y * width + x) * 4;
    source[offset] = Math.round((nx3 * 0.5 + 0.5) * 255);
    source[offset + 1] = Math.round((ny3 * 0.5 + 0.5) * 255);
    source[offset + 2] = Math.round(nz * 255);
    source[offset + 3] = Math.round(value * 255);
  }
  return source;
}

export function brightnessBaseline(source: SourceCellInput, glyphs: readonly RdGlyph[]): RdGlyph {
  const mean = createSourceCell(source.samples).mean;
  let selected = glyphs[RD_ASCII_GLYPH_OFFSET], best = Infinity;
  for (let i = RD_ASCII_GLYPH_OFFSET; i < RD_ASCII_GLYPH_OFFSET + RD_L1_GLYPH_COUNT; i++) {
    const glyph = glyphs[i];
    if (glyph === undefined) continue;
    const cost = Math.abs(glyph.mean - mean);
    if (cost < best || (cost === best && glyph.id < (selected?.id ?? Infinity))) { selected = glyph; best = cost; }
  }
  if (selected === undefined) throw new Error("Missing ASCII brightness glyph inventory");
  return selected;
}

export interface SourceCellInput { readonly samples: ArrayLike<number> }

export function compareReconstruction(cells: readonly { readonly source: ArrayLike<number>; readonly glyph: RdGlyph }[]): SsimSummary {
  let total = 0;
  for (const cell of cells) {
    const output = new Float32Array(GLYPH_CELL_PIXELS);
    output.set(cell.glyph.coverage);
    total += localSsim(cell.source, output);
  }
  return { ssim: total / Math.max(1, cells.length), cells: cells.length };
}

export function qualityComparison(sources: readonly SourceCellInput[], glyphs: readonly RdGlyph[], candidates: readonly (readonly number[])[]): { readonly rd: number; readonly baseline: number; readonly improvement: number } {
  const rdCells = [], baselineCells = [];
  for (const source of sources) {
    const cell = createSourceCell(source.samples);
    const pool = pruneCandidates(cell, glyphs, candidates);
    const rd = quantizeCell(cell, glyphs, 0.125, 0.003, pool).glyph;
    const baseline = brightnessBaseline(cell, glyphs);
    rdCells.push({ source: cell.samples, glyph: rd }); baselineCells.push({ source: cell.samples, glyph: baseline });
  }
  const rd = compareReconstruction(rdCells).ssim, baseline = compareReconstruction(baselineCells).ssim;
  return { rd, baseline, improvement: (rd - baseline) / Math.max(1e-6, Math.abs(baseline)) };
}
