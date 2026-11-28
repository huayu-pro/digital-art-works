import {
  EDGE_FRAME_BYTES,
  EDGE_FRAME_LAYOUT,
  EDGE_PROTOCOL_MAGIC,
  type EdgeOpcode,
} from "@tianyuan/shared-abi";

export interface EdgeFrame {
  readonly opcode: EdgeOpcode;
  readonly clientId: number;
  readonly addrOrX: number;
  readonly valueOrY: number;
  readonly timestamp48: number;
  readonly seqOrFlags: number;
}

const TWO_POW_32 = 4_294_967_296;

/**
 * Encode one 16-byte compact little-endian binary WebSocket frame.
 * Zero JSON serialization, zero per-frame allocations when `out` is reused.
 */
export function encodeEdgeFrame(
  frame: EdgeFrame,
  out = new Uint8Array(EDGE_FRAME_BYTES),
  byteOffset = 0,
): Uint8Array {
  if (out.byteLength - byteOffset < EDGE_FRAME_BYTES) {
    throw new RangeError(`Need >= ${EDGE_FRAME_BYTES} bytes at offset ${byteOffset}`);
  }
  const view = new DataView(out.buffer, out.byteOffset + byteOffset, EDGE_FRAME_BYTES);
  const ts = Math.max(0, Math.floor(frame.timestamp48));
  const tsLo = ts % TWO_POW_32;
  const tsHi = Math.floor(ts / TWO_POW_32) & 0xffff;

  view.setUint8(EDGE_FRAME_LAYOUT.magic, EDGE_PROTOCOL_MAGIC);
  view.setUint8(EDGE_FRAME_LAYOUT.opcode, frame.opcode & 0xff);
  view.setUint16(EDGE_FRAME_LAYOUT.clientId, frame.clientId & 0xffff, true);
  view.setUint16(EDGE_FRAME_LAYOUT.addrOrX, frame.addrOrX & 0xffff, true);
  view.setUint16(EDGE_FRAME_LAYOUT.valueOrY, frame.valueOrY & 0xffff, true);
  view.setUint32(EDGE_FRAME_LAYOUT.tsLo32, tsLo >>> 0, true);
  view.setUint16(EDGE_FRAME_LAYOUT.tsHi16, tsHi, true);
  view.setUint16(EDGE_FRAME_LAYOUT.seqOrFlags, frame.seqOrFlags & 0xffff, true);
  return out;
}

/**
 * Decode one 16-byte compact binary frame with magic validation.
 */
export function decodeEdgeFrame(
  bytes: Uint8Array,
  byteOffset = 0,
): EdgeFrame {
  if (bytes.byteLength - byteOffset < EDGE_FRAME_BYTES) {
    throw new RangeError(`Truncated edge frame at offset ${byteOffset}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset + byteOffset, EDGE_FRAME_BYTES);
  const magic = view.getUint8(EDGE_FRAME_LAYOUT.magic);
  if (magic !== EDGE_PROTOCOL_MAGIC) {
    throw new Error(`Invalid EdgeFrame magic: 0x${magic.toString(16)}`);
  }
  const opcode = view.getUint8(EDGE_FRAME_LAYOUT.opcode) as EdgeOpcode;
  const clientId = view.getUint16(EDGE_FRAME_LAYOUT.clientId, true);
  const addrOrX = view.getUint16(EDGE_FRAME_LAYOUT.addrOrX, true);
  const valueOrY = view.getUint16(EDGE_FRAME_LAYOUT.valueOrY, true);
  const tsLo = view.getUint32(EDGE_FRAME_LAYOUT.tsLo32, true);
  const tsHi = view.getUint16(EDGE_FRAME_LAYOUT.tsHi16, true);
  const seqOrFlags = view.getUint16(EDGE_FRAME_LAYOUT.seqOrFlags, true);

  return {
    opcode,
    clientId,
    addrOrX,
    valueOrY,
    timestamp48: tsHi * TWO_POW_32 + tsLo,
    seqOrFlags,
  };
}

export function encodeEdgeFrameBatch(frames: readonly EdgeFrame[]): Uint8Array {
  const out = new Uint8Array(frames.length * EDGE_FRAME_BYTES);
  for (let i = 0; i < frames.length; i += 1) {
    encodeEdgeFrame(frames[i]!, out, i * EDGE_FRAME_BYTES);
  }
  return out;
}

export function decodeEdgeFrameBatch(buffer: ArrayBuffer | Uint8Array): EdgeFrame[] {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength % EDGE_FRAME_BYTES !== 0) {
    throw new RangeError(`Batch byteLength ${bytes.byteLength} is not a multiple of ${EDGE_FRAME_BYTES}`);
  }
  const count = bytes.byteLength / EDGE_FRAME_BYTES;
  const out: EdgeFrame[] = new Array<EdgeFrame>(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = decodeEdgeFrame(bytes, i * EDGE_FRAME_BYTES);
  }
  return out;
}
