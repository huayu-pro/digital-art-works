import type { NcaDamageRecord, NcaDeterministicState } from "./NcaController.ts";

/**
 * Round 15 — NCA state codec.
 *
 * The V1 archive stored the NCA's PRNG state, the step index and the damage
 * log, but not the *field* itself, so a restored archive restarted the
 * automaton from its seed instead of continuing it. This codec stores the
 * full state texture channels (16 channels of `NCA_GRID_WIDTH x
 * NCA_GRID_HEIGHT` floats) alongside the deterministic scalars.
 *
 * Binary layout (little-endian):
 *
 *   0   8   magic "TYNCAS01"
 *   8   4   version
 *  12   4   flags (bit0 = grid payload present)
 *  16   8   PCG state, low 64 bits
 *  24   8   PCG state, high 64 bits
 *  32   8   PCG increment, low 64 bits
 *  40   8   PCG increment, high 64 bits
 *  48   4   step index
 *  52   4   seed x
 *  56   4   seed y
 *  60   4   grid width
 *  64   4   grid height
 *  68   4   damage record count
 *  72   4   payload offset
 *  76   4   payload length
 *  80  ...  payload: the grid bytes, then the damage records
 *
 * Damage record (36 bytes): shape u32, p0x f32, p0y f32, p1x f32, p1y f32,
 * radius f32, scarAmplitude f32, seed u32.
 */

export const NCA_CODEC_MAGIC = "TYNCAS01";
export const NCA_CODEC_VERSION = 1;
export const NCA_CODEC_HEADER_BYTES = 80;
export const NCA_DAMAGE_RECORD_BYTES = 36;

export const NCA_FLAG_GRID = 1 << 0;

export interface NcaCodecState {
  readonly deterministic: NcaDeterministicState;
  /** The raw state texture: `NCA_GRID_WIDTH * NCA_GRID_HEIGHT * 16` floats. */
  readonly grid?: Uint8Array | undefined;
}

function hexToBigInt(hex: string): bigint {
  if (hex.length === 0) return 0n;
  return BigInt(`0x${hex}`);
}

function bigIntToHex(value: bigint): string {
  return value.toString(16).padStart(16, "0");
}

export function encodeNcaState(state: NcaCodecState): Uint8Array {
  const det = state.deterministic;
  const damageBytes = det.damageLog.length * NCA_DAMAGE_RECORD_BYTES;
  const gridLength = state.grid?.length ?? 0;
  const payloadLength = damageBytes + gridLength;
  const out = new Uint8Array(NCA_CODEC_HEADER_BYTES + payloadLength);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) out[i] = NCA_CODEC_MAGIC.charCodeAt(i);
  view.setUint32(8, NCA_CODEC_VERSION, true);
  view.setUint32(12, gridLength > 0 ? NCA_FLAG_GRID : 0, true);
  const pcgState = hexToBigInt(det.pcgStateHex);
  const pcgInc = hexToBigInt(det.pcgIncHex);
  view.setBigUint64(16, pcgState & 0xffffffffffffffffn, true);
  view.setBigUint64(24, (pcgState >> 64n) & 0xffffffffffffffffn, true);
  view.setBigUint64(32, pcgInc & 0xffffffffffffffffn, true);
  view.setBigUint64(40, (pcgInc >> 64n) & 0xffffffffffffffffn, true);
  view.setUint32(48, det.stepIndex >>> 0, true);
  view.setInt32(52, det.seedX | 0, true);
  view.setInt32(56, det.seedY | 0, true);
  view.setUint32(60, 0, true);
  view.setUint32(64, 0, true);
  view.setUint32(68, det.damageLog.length, true);
  view.setUint32(72, NCA_CODEC_HEADER_BYTES, true);
  view.setUint32(76, payloadLength, true);
  let cursor = NCA_CODEC_HEADER_BYTES;
  for (const record of det.damageLog) {
    view.setUint32(cursor, record.shape >>> 0, true);
    view.setFloat32(cursor + 4, record.p0x, true);
    view.setFloat32(cursor + 8, record.p0y, true);
    view.setFloat32(cursor + 12, record.p1x, true);
    view.setFloat32(cursor + 16, record.p1y, true);
    view.setFloat32(cursor + 20, record.radius, true);
    view.setFloat32(cursor + 24, record.scarAmplitude, true);
    view.setUint32(cursor + 28, record.seed >>> 0, true);
    view.setUint32(cursor + 32, 0, true);
    cursor += NCA_DAMAGE_RECORD_BYTES;
  }
  if (state.grid !== undefined) {
    out.set(state.grid, cursor);
    cursor += gridLength;
  }
  return out;
}

export function decodeNcaState(bytes: Uint8Array): NcaCodecState {
  if (bytes.byteLength < NCA_CODEC_HEADER_BYTES) throw new Error("NCA state is truncated");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== NCA_CODEC_MAGIC.charCodeAt(i)) throw new Error("NCA state magic mismatch");
  }
  const version = view.getUint32(8, true);
  if (version !== NCA_CODEC_VERSION) throw new Error(`Unsupported NCA codec version ${version}`);
  const flags = view.getUint32(12, true);
  const pcgState = (view.getBigUint64(24, true) << 64n) | view.getBigUint64(16, true);
  const pcgInc = (view.getBigUint64(40, true) << 64n) | view.getBigUint64(32, true);
  const damageCount = view.getUint32(68, true);
  const payloadOffset = view.getUint32(72, true);
  const damageLog: NcaDamageRecord[] = [];
  let cursor = payloadOffset;
  for (let i = 0; i < damageCount; i += 1) {
    damageLog.push({
      shape: view.getUint32(cursor, true) as NcaDamageRecord["shape"],
      p0x: view.getFloat32(cursor + 4, true),
      p0y: view.getFloat32(cursor + 8, true),
      p1x: view.getFloat32(cursor + 12, true),
      p1y: view.getFloat32(cursor + 16, true),
      radius: view.getFloat32(cursor + 20, true),
      scarAmplitude: view.getFloat32(cursor + 24, true),
      seed: view.getUint32(cursor + 28, true),
    });
    cursor += NCA_DAMAGE_RECORD_BYTES;
  }
  const deterministic: NcaDeterministicState = {
    pcgStateHex: bigIntToHex(pcgState),
    pcgIncHex: bigIntToHex(pcgInc),
    stepIndex: view.getUint32(48, true),
    seedX: view.getInt32(52, true),
    seedY: view.getInt32(56, true),
    damageLog,
  };
  let grid: Uint8Array | undefined;
  if ((flags & NCA_FLAG_GRID) !== 0) {
    const remaining = bytes.length - cursor;
    if (remaining > 0) grid = bytes.subarray(cursor, cursor + remaining);
  }
  return { deterministic, grid };
}
