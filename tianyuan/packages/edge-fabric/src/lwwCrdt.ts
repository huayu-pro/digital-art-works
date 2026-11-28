import {
  CRDT_HEAP_BYTES,
  CRDT_HEAP_END,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  EdgeOpcode,
} from "@tianyuan/shared-abi";
import type { EdgeFrame } from "./binaryProtocol.ts";

export interface WordMetadata {
  readonly wordAddr: number;
  readonly wordValue: number;
  readonly lastWriteTs: number;
  readonly wearLevel: number;
}

export function isNewerLww(
  tsA: number,
  seqA: number,
  clientA: number,
  tsB: number,
  seqB: number,
  clientB: number,
): boolean {
  if (tsA !== tsB) return tsA > tsB;
  if (seqA !== seqB) return seqA > seqB;
  return clientA > clientB;
}

/**
 * Byte-level LWW-Register CRDT over the `0x6000..0x7BFF` 7K-Word (14,336-Byte)
 * shared epigraphy heap, plus per-word last-write timestamp & monotonic wear-level.
 *
 * Merge is strictly associative, commutative, and idempotent under any message
 * reordering, duplication, or network partition recovery.
 */
export class EpigraphyHeapCrdt {
  public readonly bytes = new Uint8Array(CRDT_HEAP_BYTES);
  public readonly byteTs = new Float64Array(CRDT_HEAP_BYTES);
  public readonly byteSeq = new Uint8Array(CRDT_HEAP_BYTES);
  public readonly byteClient = new Uint16Array(CRDT_HEAP_BYTES);

  public readonly wordLastTs = new Float64Array(CRDT_HEAP_WORDS);
  public readonly wordWear = new Uint16Array(CRDT_HEAP_WORDS);

  private localCounter = 0;

  public reset(): void {
    this.bytes.fill(0);
    this.byteTs.fill(0);
    this.byteSeq.fill(0);
    this.byteClient.fill(0);
    this.wordLastTs.fill(0);
    this.wordWear.fill(0);
    this.localCounter = 0;
  }

  private nextCounter(): number {
    this.localCounter = (this.localCounter + 1) & 0xff;
    return this.localCounter;
  }

  public readWord(wordAddr: number): number {
    if (wordAddr < CRDT_HEAP_START || wordAddr > CRDT_HEAP_END) return 0;
    const bIdx = (wordAddr - CRDT_HEAP_START) * 2;
    return (this.bytes[bIdx] ?? 0) | ((this.bytes[bIdx + 1] ?? 0) << 8);
  }

  public exportWords(out = new Uint16Array(CRDT_HEAP_WORDS)): Uint16Array {
    for (let w = 0; w < CRDT_HEAP_WORDS; w += 1) {
      const b = w * 2;
      out[w] = (this.bytes[b] ?? 0) | ((this.bytes[b + 1] ?? 0) << 8);
    }
    return out;
  }

  /** Local write to a 16-bit word in `0x6000..0x7BFF`, returning the wire frame. */
  public writeLocalWord(
    wordAddr: number,
    value: number,
    clientId: number,
    timestampMs = Date.now(),
  ): EdgeFrame | null {
    if (wordAddr < CRDT_HEAP_START || wordAddr > CRDT_HEAP_END) return null;
    const seq = this.nextCounter();
    const frame: EdgeFrame = {
      opcode: EdgeOpcode.MEM_WRITE_WORD,
      clientId: clientId & 0xffff,
      addrOrX: wordAddr & 0xffff,
      valueOrY: value & 0xffff,
      timestamp48: timestampMs,
      seqOrFlags: seq,
    };
    this.applyFrame(frame);
    return frame;
  }

  /** Local write to a single byte offset `[0..14335]`, returning the wire frame. */
  public writeLocalByte(
    byteOffset: number,
    value: number,
    clientId: number,
    timestampMs = Date.now(),
  ): EdgeFrame | null {
    if (byteOffset < 0 || byteOffset >= CRDT_HEAP_BYTES) return null;
    const seq = this.nextCounter();
    const frame: EdgeFrame = {
      opcode: EdgeOpcode.MEM_WRITE_BYTE,
      clientId: clientId & 0xffff,
      addrOrX: byteOffset & 0xffff,
      valueOrY: value & 0xff,
      timestamp48: timestampMs,
      seqOrFlags: seq,
    };
    this.applyFrame(frame);
    return frame;
  }

  /** Local monotonic wear increment for a word in `0x6000..0x7BFF`, returning a lattice frame. */
  public incrementLocalWear(
    wordAddr: number,
    deltaU16: number,
    clientId: number,
    timestampMs = Date.now(),
  ): EdgeFrame | null {
    if (wordAddr < CRDT_HEAP_START || wordAddr > CRDT_HEAP_END) return null;
    const wIdx = wordAddr - CRDT_HEAP_START;
    const nextWear = Math.min(0xffff, (this.wordWear[wIdx] ?? 0) + (deltaU16 & 0xffff));
    const frame: EdgeFrame = {
      opcode: EdgeOpcode.WEAR_DELTA,
      clientId: clientId & 0xffff,
      addrOrX: wordAddr & 0xffff,
      valueOrY: nextWear,
      timestamp48: timestampMs,
      seqOrFlags: this.nextCounter(),
    };
    this.applyFrame(frame);
    return frame;
  }

  /** Apply an incoming 16-byte CRDT frame. Returns true if state changed. */
  public applyFrame(frame: EdgeFrame): boolean {
    const seq = frame.seqOrFlags & 0xff;
    const ts = frame.timestamp48;
    const cid = frame.clientId & 0xffff;

    if (frame.opcode === EdgeOpcode.MEM_WRITE_BYTE) {
      const bIdx = frame.addrOrX;
      if (bIdx < 0 || bIdx >= CRDT_HEAP_BYTES) return false;
      return this.mergeByte(bIdx, frame.valueOrY & 0xff, ts, seq, cid);
    }

    if (frame.opcode === EdgeOpcode.MEM_WRITE_WORD) {
      const addr = frame.addrOrX;
      if (addr < CRDT_HEAP_START || addr > CRDT_HEAP_END) return false;
      const wIdx = addr - CRDT_HEAP_START;
      const b0 = wIdx * 2;
      const lo = frame.valueOrY & 0xff;
      const hi = (frame.valueOrY >>> 8) & 0xff;
      const c0 = this.mergeByte(b0, lo, ts, seq, cid);
      const c1 = this.mergeByte(b0 + 1, hi, ts, seq, cid);
      return c0 || c1;
    }

    if (frame.opcode === EdgeOpcode.WEAR_DELTA) {
      const addr = frame.addrOrX;
      if (addr < CRDT_HEAP_START || addr > CRDT_HEAP_END) return false;
      const wIdx = addr - CRDT_HEAP_START;
      const incoming = frame.valueOrY & 0xffff;
      if (incoming > (this.wordWear[wIdx] ?? 0)) {
        this.wordWear[wIdx] = incoming;
        if (ts > (this.wordLastTs[wIdx] ?? 0)) {
          this.wordLastTs[wIdx] = ts;
        }
        return true;
      }
      return false;
    }

    return false;
  }

  public mergeByte(
    bIdx: number,
    value: number,
    ts: number,
    seq: number,
    clientId: number,
  ): boolean {
    if (
      !isNewerLww(
        ts,
        seq,
        clientId,
        this.byteTs[bIdx] ?? 0,
        this.byteSeq[bIdx] ?? 0,
        this.byteClient[bIdx] ?? 0,
      )
    ) {
      return false;
    }
    this.bytes[bIdx] = value & 0xff;
    this.byteTs[bIdx] = ts;
    this.byteSeq[bIdx] = seq & 0xff;
    this.byteClient[bIdx] = clientId & 0xffff;

    const wIdx = bIdx >> 1;
    if (ts >= (this.wordLastTs[wIdx] ?? 0)) {
      this.wordLastTs[wIdx] = ts;
    }
    return true;
  }

  /** Export non-zero/modified words as compact 16-byte frames for anti-entropy sync. */
  public exportStateFrames(): EdgeFrame[] {
    const frames: EdgeFrame[] = [];
    for (let w = 0; w < CRDT_HEAP_WORDS; w += 1) {
      const b0 = w * 2;
      const b1 = b0 + 1;
      const ts0 = this.byteTs[b0] ?? 0;
      const ts1 = this.byteTs[b1] ?? 0;
      if (ts0 > 0 || ts1 > 0) {
        if (
          ts0 === ts1 &&
          this.byteSeq[b0] === this.byteSeq[b1] &&
          this.byteClient[b0] === this.byteClient[b1]
        ) {
          frames.push({
            opcode: EdgeOpcode.MEM_WRITE_WORD,
            clientId: this.byteClient[b0] ?? 0,
            addrOrX: CRDT_HEAP_START + w,
            valueOrY: (this.bytes[b0] ?? 0) | ((this.bytes[b1] ?? 0) << 8),
            timestamp48: ts0,
            seqOrFlags: this.byteSeq[b0] ?? 0,
          });
        } else {
          if (ts0 > 0) {
            frames.push({
              opcode: EdgeOpcode.MEM_WRITE_BYTE,
              clientId: this.byteClient[b0] ?? 0,
              addrOrX: b0,
              valueOrY: this.bytes[b0] ?? 0,
              timestamp48: ts0,
              seqOrFlags: this.byteSeq[b0] ?? 0,
            });
          }
          if (ts1 > 0) {
            frames.push({
              opcode: EdgeOpcode.MEM_WRITE_BYTE,
              clientId: this.byteClient[b1] ?? 0,
              addrOrX: b1,
              valueOrY: this.bytes[b1] ?? 0,
              timestamp48: ts1,
              seqOrFlags: this.byteSeq[b1] ?? 0,
            });
          }
        }
      }
      const wear = this.wordWear[w] ?? 0;
      if (wear > 0) {
        frames.push({
          opcode: EdgeOpcode.WEAR_DELTA,
          clientId: 0,
          addrOrX: CRDT_HEAP_START + w,
          valueOrY: wear,
          timestamp48: this.wordLastTs[w] ?? 0,
          seqOrFlags: 0,
        });
      }
    }
    return frames;
  }

  public getWordMetadata(wordAddr: number): WordMetadata {
    const wIdx = Math.max(0, Math.min(CRDT_HEAP_WORDS - 1, wordAddr - CRDT_HEAP_START));
    return {
      wordAddr: CRDT_HEAP_START + wIdx,
      wordValue: this.readWord(CRDT_HEAP_START + wIdx),
      lastWriteTs: this.wordLastTs[wIdx] ?? 0,
      wearLevel: this.wordWear[wIdx] ?? 0,
    };
  }

  public async computeSha256Hex(): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", this.bytes);
    const arr = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < arr.length; i += 1) {
      hex += (arr[i] ?? 0).toString(16).padStart(2, "0");
    }
    return hex;
  }
}
