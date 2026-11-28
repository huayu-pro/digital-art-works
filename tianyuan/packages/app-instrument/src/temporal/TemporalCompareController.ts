import { sha256Hex } from "../export/PolyglotArchiver.ts";

/**
 * Round 15 — 「古今对照镜」the temporal comparison mirror.
 *
 * The mirror places two moments of the same universe side by side: the
 * *anchor* frame (the historical one) on the left and the *head* frame (the
 * live one) on the right. The controller owns the anchor bookkeeping, the
 * split position and the **real** byte-level difference between the two
 * states — the count of the 64 KB words that differ, and their addresses.
 *
 * The difference is computed from the two RAM images, never from a label the
 * UI happened to be showing.
 */

export interface RamDifference {
  /** Number of words that differ. */
  readonly changedWords: number;
  /** Number of differing bytes. */
  readonly changedBytes: number;
  /** The first differing address, or -1. */
  readonly firstAddress: number;
  /** A SHA-256 over the XOR of the two images. */
  readonly xorHash: string;
}

export interface TemporalCompareState {
  readonly open: boolean;
  readonly anchorFrame: number;
  readonly headFrame: number;
  readonly splitX: number;
  readonly difference: RamDifference | null;
}

const EMPTY_DIFFERENCE: RamDifference = Object.freeze({
  changedWords: 0,
  changedBytes: 0,
  firstAddress: -1,
  xorHash: "",
});

export class TemporalCompareController {
  private openState = false;
  private anchorFrame = -1;
  private headFrame = 0;
  private splitX = 0.5;
  private difference: RamDifference | null = null;
  private anchorRam: Uint16Array | null = null;

  public get isOpen(): boolean {
    return this.openState;
  }

  public get anchor(): number {
    return this.anchorFrame;
  }

  public get head(): number {
    return this.headFrame;
  }

  public get split(): number {
    return this.splitX;
  }

  /** Open the mirror with `anchorFrame` as the historical side. */
  public open(anchorFrame: number, headFrame: number, anchorRam: Uint16Array): void {
    this.openState = true;
    this.anchorFrame = anchorFrame;
    this.headFrame = headFrame;
    this.anchorRam = anchorRam.slice();
    this.difference = null;
  }

  /** Close the mirror; the anchor RAM copy is released. */
  public close(): void {
    this.openState = false;
    this.anchorFrame = -1;
    this.anchorRam = null;
    this.difference = null;
  }

  /** Move the split divider, in normalised viewport coordinates. */
  public setSplit(x: number): number {
    this.splitX = Math.min(0.98, Math.max(0.02, x));
    return this.splitX;
  }

  /** Update the live side and recompute the real difference. */
  public update(headFrame: number, currentRam: Uint16Array): void {
    this.headFrame = headFrame;
    if (!this.openState || this.anchorRam === null) return;
    this.difference = computeRamDifference(this.anchorRam, currentRam);
  }

  public snapshot(): TemporalCompareState {
    return {
      open: this.openState,
      anchorFrame: this.anchorFrame,
      headFrame: this.headFrame,
      splitX: this.splitX,
      difference: this.difference ?? EMPTY_DIFFERENCE,
    };
  }
}

/** The real byte-level difference between two 64 KB RAM images. */
export function computeRamDifference(a: Uint16Array, b: Uint16Array): RamDifference {
  const length = Math.min(a.length, b.length);
  let changedWords = 0;
  let changedBytes = 0;
  let firstAddress = -1;
  const xor = new Uint8Array(length * 2);
  for (let i = 0; i < length; i += 1) {
    const wa = a[i] ?? 0;
    const wb = b[i] ?? 0;
    if (wa === wb) continue;
    changedWords += 1;
    if (firstAddress < 0) firstAddress = i;
    const lo = (wa ^ wb) & 0xff;
    const hi = ((wa ^ wb) >> 8) & 0xff;
    if (lo !== 0) changedBytes += 1;
    if (hi !== 0) changedBytes += 1;
    xor[i * 2] = lo;
    xor[i * 2 + 1] = hi;
  }
  return {
    changedWords,
    changedBytes,
    firstAddress,
    xorHash: changedWords === 0 ? "" : sha256Hex(xor),
  };
}
