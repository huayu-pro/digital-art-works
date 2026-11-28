import {
  ADDRESS_SPACE_WORDS,
  CRDT_HEAP_BYTES,
  CRDT_HEAP_END,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  SCREEN_COLS,
  SCREEN_ROWS,
  TDSE_GRID_CELLS,
  TDSE_GRID_SIZE,
} from "@tianyuan/shared-abi";

export interface PayloadEntropyAnalysis {
  readonly bytes: Uint8Array;
  readonly shannonBitsPerByte: number;
  readonly normalizedEntropy: number;
  readonly histogram256: Uint32Array;
}

export interface CopyRect {
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
}

export interface ClipboardForgeVmTarget {
  views(): { readonly ram: Uint16Array };
  patchWord(address: number, value: number): void;
}

export interface ClipboardForgeOptions {
  readonly vm: ClipboardForgeVmTarget;
  readonly wearPerCopy?: number;
  readonly copyRect?: CopyRect;
  readonly ignoreInputElement?: HTMLInputElement | null;
  readonly onPotentialInjected?: (potential: Float32Array, analysis: PayloadEntropyAnalysis) => void;
  readonly onHeapWritten?: (startAddr: number, words: Uint16Array) => void;
  readonly onWearUpdated?: (wearMap: Float32Array, rect: CopyRect) => void;
}

const DEFAULT_COPY_RECT: CopyRect = {
  x0: 0,
  y0: 0x60, // 0x6000 epigraphy heap top row
  width: 64,
  height: 8,
};

/**
 * Compute Shannon entropy H = -sum(p_i * log2(p_i)) and 256-bin byte histogram.
 */
export function analyzePayloadEntropy(text: string): PayloadEntropyAnalysis {
  const bytes = new TextEncoder().encode(text);
  const histogram256 = new Uint32Array(256);
  const n = bytes.length;
  if (n === 0) {
    return {
      bytes,
      shannonBitsPerByte: 0,
      normalizedEntropy: 0,
      histogram256,
    };
  }
  for (let i = 0; i < n; i += 1) {
    const b = bytes[i]!;
    histogram256[b] = (histogram256[b] ?? 0) + 1;
  }
  let shannon = 0;
  for (let i = 0; i < 256; i += 1) {
    const count = histogram256[i] ?? 0;
    if (count > 0) {
      const p = count / n;
      shannon -= p * Math.log2(p);
    }
  }
  return {
    bytes,
    shannonBitsPerByte: shannon,
    normalizedEntropy: Math.max(0, Math.min(1, shannon / 8)),
    histogram256,
  };
}

/**
 * Map arbitrary pasted bytes & Shannon entropy onto a 256x256 TDSE potential V(x, y),
 * strictly bounded in [0, 4.5] so Split-Step Fourier unitarity error stays < 10^-4.
 */
export function buildTdsePotentialFromBytes(
  analysis: PayloadEntropyAnalysis,
  outPotential: Float32Array,
): Float32Array {
  if (outPotential.length < TDSE_GRID_CELLS) {
    throw new RangeError(`outPotential requires >= ${TDSE_GRID_CELLS} floats`);
  }
  const { bytes, normalizedEntropy, histogram256 } = analysis;
  if (bytes.length === 0) {
    outPotential.fill(0);
    return outPotential;
  }

  const maxBucket = Math.max(1, ...histogram256);
  const len = bytes.length;
  const amp = 0.6 + normalizedEntropy * 3.6;

  for (let y = 0; y < TDSE_GRID_SIZE; y += 1) {
    const rowBase = y * TDSE_GRID_SIZE;
    const ny = (y / TDSE_GRID_SIZE) * Math.PI * 2;
    for (let x = 0; x < TDSE_GRID_SIZE; x += 1) {
      const bIdx = (y * 17 + x) % len;
      const b = bytes[bIdx] ?? 0;
      const byteNorm = b / 255;
      const freqWeight = (histogram256[b] ?? 0) / maxBucket;
      const harmonic = 0.5 + 0.5 * Math.cos(ny + byteNorm * Math.PI * 2);
      const barrier = amp * (0.65 * byteNorm + 0.35 * harmonic * (1 - 0.5 * freqWeight));
      outPotential[rowBase + x] = Math.max(0, Math.min(4.5, barrier));
    }
  }
  return outPotential;
}

/**
 * Safely encode arbitrary UTF-8/UTF-16 text into the `0x6000..0x7BFF` epigraphy heap
 * (max 7,168 words, null-terminated, strictly never overflowing into `0x7C00` stack).
 */
export function encodeEpigraphyHeapWords(
  text: string,
  maxWords = CRDT_HEAP_WORDS,
): Uint16Array {
  const cap = Math.max(1, Math.min(CRDT_HEAP_WORDS, maxWords));
  const usable = Math.min(text.length, cap - 1);
  const out = new Uint16Array(usable + 1);
  for (let i = 0; i < usable; i += 1) {
    out[i] = text.charCodeAt(i) & 0xffff;
  }
  out[usable] = 0;
  return out;
}

/**
 * Format a rectangular block of `TIANYUAN-16` RAM as a clean monospace UTF-8 block.
 */
export function extractRubbingBlock(ram: Uint16Array, rect: CopyRect): string {
  const x0 = Math.max(0, Math.min(SCREEN_COLS - 1, rect.x0 | 0));
  const y0 = Math.max(0, Math.min(SCREEN_ROWS - 1, rect.y0 | 0));
  const x1 = Math.max(x0, Math.min(SCREEN_COLS, x0 + (rect.width | 0)));
  const y1 = Math.max(y0, Math.min(SCREEN_ROWS, y0 + (rect.height | 0)));

  const lines: string[] = [];
  for (let y = y0; y < y1; y += 1) {
    let row = "";
    for (let x = x0; x < x1; x += 1) {
      const addr = ((y & 0x7f) << 8) | (x & 0xff);
      const w = ram[addr] ?? 0;
      if (addr >= CRDT_HEAP_START && addr <= CRDT_HEAP_END) {
        row += w >= 0x20 && w !== 0x7f ? String.fromCharCode(w) : " ";
      } else if (addr >= 0x3000 && addr < 0x6000) {
        const density = w & 0xff;
        row += density >= 180 ? "█" : density >= 128 ? "▓" : " ";
      } else if (addr >= 0x2080 && addr < 0x3000) {
        row += w === 0 ? " " : String.fromCharCode(0x2800 + (w & 0xff));
      } else {
        row += w === 0 ? "·" : (w & 0xf).toString(16).toUpperCase();
      }
    }
    lines.push(row.trimEnd());
  }
  return lines.join("\n");
}

/**
 * Clipboard Physical Forge:
 * - `paste`: computes Shannon entropy & byte distribution -> TDSE V(x,y) + safe write to 0x6000
 * - `copy`: exports clean UTF-8 rubbing block and accumulates per-cell stone `wear_level`
 */
export class ClipboardForge {
  private readonly vm: ClipboardForgeVmTarget;
  private readonly wearPerCopy: number;
  private readonly copyRect: CopyRect;
  private readonly ignoreInputElement: HTMLInputElement | null;
  private readonly onPotentialInjected:
    | ((potential: Float32Array, analysis: PayloadEntropyAnalysis) => void)
    | undefined;
  private readonly onHeapWritten:
    | ((startAddr: number, words: Uint16Array) => void)
    | undefined;
  private readonly onWearUpdated:
    | ((wearMap: Float32Array, rect: CopyRect) => void)
    | undefined;

  private readonly potentialScratch = new Float32Array(TDSE_GRID_CELLS);
  public readonly wearMap = new Float32Array(ADDRESS_SPACE_WORDS);

  private detachListeners: (() => void) | null = null;
  private lastCopyCount = 0;
  private lastEntropyBits = 0;

  public constructor(options: ClipboardForgeOptions) {
    this.vm = options.vm;
    this.wearPerCopy = Math.max(0.005, Math.min(0.5, options.wearPerCopy ?? 0.08));
    this.copyRect = options.copyRect ?? DEFAULT_COPY_RECT;
    this.ignoreInputElement = options.ignoreInputElement ?? null;
    this.onPotentialInjected = options.onPotentialInjected;
    this.onHeapWritten = options.onHeapWritten;
    this.onWearUpdated = options.onWearUpdated;
  }

  public get copyCount(): number {
    return this.lastCopyCount;
  }

  public get lastShannonEntropy(): number {
    return this.lastEntropyBits;
  }

  public attach(target: EventTarget = window): void {
    if (this.detachListeners !== null) return;
    const onPaste = (ev: Event) => {
      if (this.ignoreInputElement !== null && document.activeElement === this.ignoreInputElement) {
        return;
      }
      const clipEv = ev as ClipboardEvent;
      const text = clipEv.clipboardData?.getData("text/plain") ?? "";
      if (text.length === 0) return;
      clipEv.preventDefault();
      this.handlePasteText(text);
    };

    const onCopy = (ev: Event) => {
      if (this.ignoreInputElement !== null && document.activeElement === this.ignoreInputElement) {
        return;
      }
      const clipEv = ev as ClipboardEvent;
      const text = this.handleCopyRubbing();
      if (clipEv.clipboardData) {
        clipEv.preventDefault();
        clipEv.clipboardData.setData("text/plain", text);
      }
    };

    target.addEventListener("paste", onPaste);
    target.addEventListener("copy", onCopy);
    this.detachListeners = () => {
      target.removeEventListener("paste", onPaste);
      target.removeEventListener("copy", onCopy);
    };
  }

  public detach(): void {
    this.detachListeners?.();
    this.detachListeners = null;
  }

  /** Process arbitrary pasted text/code -> Shannon entropy -> TDSE V(x,y) + 0x6000 heap. */
  public handlePasteText(text: string): PayloadEntropyAnalysis {
    const analysis = analyzePayloadEntropy(text);
    this.lastEntropyBits = analysis.shannonBitsPerByte;

    buildTdsePotentialFromBytes(analysis, this.potentialScratch);
    this.onPotentialInjected?.(this.potentialScratch, analysis);

    const words = encodeEpigraphyHeapWords(text, CRDT_HEAP_WORDS);
    const maxSafe = Math.min(words.length, CRDT_HEAP_BYTES / 2);
    for (let i = 0; i < maxSafe; i += 1) {
      this.vm.patchWord(CRDT_HEAP_START + i, words[i] ?? 0);
    }
    this.onHeapWritten?.(CRDT_HEAP_START, words);
    return analysis;
  }

  /** Export clean UTF-8 block and physically wear every copied stone stele cell. */
  public handleCopyRubbing(rect: CopyRect = this.copyRect): string {
    const ram = this.vm.views().ram;
    const text = extractRubbingBlock(ram, rect);

    const x0 = Math.max(0, Math.min(SCREEN_COLS - 1, rect.x0 | 0));
    const y0 = Math.max(0, Math.min(SCREEN_ROWS - 1, rect.y0 | 0));
    const x1 = Math.max(x0, Math.min(SCREEN_COLS, x0 + (rect.width | 0)));
    const y1 = Math.max(y0, Math.min(SCREEN_ROWS, y0 + (rect.height | 0)));

    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const addr = ((y & 0x7f) << 8) | (x & 0xff);
        this.wearMap[addr] = Math.min(1.0, (this.wearMap[addr] ?? 0) + this.wearPerCopy);
      }
    }
    this.lastCopyCount += 1;
    this.onWearUpdated?.(this.wearMap, rect);
    return text;
  }
}
