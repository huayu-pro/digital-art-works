/**
 * Round 15 — MLS-MPM / TDSE state codec.
 *
 * The Polyglot V1 archive only stored the PRNG state, the step counters and
 * the Born-collapse serial, so a restored archive could not continue the
 * continuum: the particles and the wave function were gone. This codec
 * stores the *actual* solver state so a restored archive resumes the same
 * physics.
 *
 * Binary layout (little-endian):
 *
 *   0   8   magic "TYNPHYS1"
 *   8   4   version
 *  12   4   flags (bit0 = MPM payload present, bit1 = TDSE payload present)
 *  16   8   PCG state, low 64 bits
 *  24   8   PCG state, high 64 bits
 *  32   8   PCG increment, low 64 bits
 *  40   8   PCG increment, high 64 bits
 *  48   4   MPM step index
 *  52   4   TDSE step index
 *  56   4   Born-collapse serial
 *  60   4   TDSE ping-pong index (which buffer holds the current psi)
 *  64   4   MPM active particle ratio (f32 bits)
 *  68   4   MPM particle count
 *  72   4   TDSE grid width
 *  76   4   TDSE grid height
 *  80   4   payload offset
 *  84   4   payload length
 *  88   4   section count
 *  92   4   reserved
 *  96  ...  payload
 *
 * The payload is a sequence of length-prefixed sections: `[u32 length][bytes]`.
 */

export const PHYSICAL_CODEC_MAGIC = "TYNPHYS1";
export const PHYSICAL_CODEC_VERSION = 1;
export const PHYSICAL_CODEC_HEADER_BYTES = 96;

export const PHYSICAL_FLAG_MPM = 1 << 0;
export const PHYSICAL_FLAG_TDSE = 1 << 1;

export interface PhysicalStateHeader {
  readonly pcgState: bigint;
  readonly pcgInc: bigint;
  readonly mpmStepIndex: number;
  readonly tdseStepIndex: number;
  readonly collapseSeq: number;
  readonly tdsePingPong: number;
  readonly mpmActiveRatio: number;
  readonly mpmParticleCount: number;
  readonly tdseGridWidth: number;
  readonly tdseGridHeight: number;
}

export interface PhysicalStatePayload {
  /** Raw MPM particle state (position, velocity, C/F, mass, material). */
  readonly mpm?: Uint8Array | undefined;
  /** Raw TDSE psi (real and imaginary parts interleaved). */
  readonly tdse?: Uint8Array | undefined;
}

export interface PhysicalState {
  readonly header: PhysicalStateHeader;
  readonly payload: PhysicalStatePayload;
}

function writeU64(view: DataView, offset: number, value: bigint): void {
  view.setBigUint64(offset, value & 0xffffffffffffffffn, true);
}

function readU64(view: DataView, offset: number): bigint {
  return view.getBigUint64(offset, true);
}

/** Encode the continuum state. */
export function encodePhysicalState(state: PhysicalState): Uint8Array {
  const header = state.header;
  const sections: Uint8Array[] = [];
  let flags = 0;
  if (state.payload.mpm !== undefined) {
    flags |= PHYSICAL_FLAG_MPM;
    sections.push(state.payload.mpm);
  }
  if (state.payload.tdse !== undefined) {
    flags |= PHYSICAL_FLAG_TDSE;
    sections.push(state.payload.tdse);
  }
  let payloadLength = 0;
  for (const section of sections) payloadLength += 4 + section.length;
  const out = new Uint8Array(PHYSICAL_CODEC_HEADER_BYTES + payloadLength);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) out[i] = PHYSICAL_CODEC_MAGIC.charCodeAt(i);
  view.setUint32(8, PHYSICAL_CODEC_VERSION, true);
  view.setUint32(12, flags, true);
  writeU64(view, 16, header.pcgState & 0xffffffffffffffffn);
  writeU64(view, 24, (header.pcgState >> 64n) & 0xffffffffffffffffn);
  writeU64(view, 32, header.pcgInc & 0xffffffffffffffffn);
  writeU64(view, 40, (header.pcgInc >> 64n) & 0xffffffffffffffffn);
  view.setUint32(48, header.mpmStepIndex >>> 0, true);
  view.setUint32(52, header.tdseStepIndex >>> 0, true);
  view.setUint32(56, header.collapseSeq >>> 0, true);
  view.setUint32(60, header.tdsePingPong >>> 0, true);
  view.setFloat32(64, header.mpmActiveRatio, true);
  view.setUint32(68, header.mpmParticleCount >>> 0, true);
  view.setUint32(72, header.tdseGridWidth >>> 0, true);
  view.setUint32(76, header.tdseGridHeight >>> 0, true);
  view.setUint32(80, PHYSICAL_CODEC_HEADER_BYTES, true);
  view.setUint32(84, payloadLength, true);
  view.setUint32(88, sections.length, true);
  view.setUint32(92, 0, true);
  let cursor = PHYSICAL_CODEC_HEADER_BYTES;
  for (const section of sections) {
    view.setUint32(cursor, section.length, true);
    out.set(section, cursor + 4);
    cursor += 4 + section.length;
  }
  return out;
}

/** Decode the continuum state; throws on a magic or version mismatch. */
export function decodePhysicalState(bytes: Uint8Array): PhysicalState {
  if (bytes.byteLength < PHYSICAL_CODEC_HEADER_BYTES) throw new Error("Physical state is truncated");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PHYSICAL_CODEC_MAGIC.charCodeAt(i)) throw new Error("Physical state magic mismatch");
  }
  const version = view.getUint32(8, true);
  if (version !== PHYSICAL_CODEC_VERSION) throw new Error(`Unsupported physical codec version ${version}`);
  const flags = view.getUint32(12, true);
  const pcgState = (readU64(view, 24) << 64n) | readU64(view, 16);
  const pcgInc = (readU64(view, 40) << 64n) | readU64(view, 32);
  const header: PhysicalStateHeader = {
    pcgState,
    pcgInc,
    mpmStepIndex: view.getUint32(48, true),
    tdseStepIndex: view.getUint32(52, true),
    collapseSeq: view.getUint32(56, true),
    tdsePingPong: view.getUint32(60, true),
    mpmActiveRatio: view.getFloat32(64, true),
    mpmParticleCount: view.getUint32(68, true),
    tdseGridWidth: view.getUint32(72, true),
    tdseGridHeight: view.getUint32(76, true),
  };
  const payloadOffset = view.getUint32(80, true);
  const sectionCount = view.getUint32(88, true);
  let cursor = payloadOffset;
  let mpm: Uint8Array | undefined;
  let tdse: Uint8Array | undefined;
  for (let i = 0; i < sectionCount; i += 1) {
    const length = view.getUint32(cursor, true);
    const body = bytes.subarray(cursor + 4, cursor + 4 + length);
    if ((flags & PHYSICAL_FLAG_MPM) !== 0 && mpm === undefined) mpm = body;
    else if ((flags & PHYSICAL_FLAG_TDSE) !== 0 && tdse === undefined) tdse = body;
    cursor += 4 + length;
  }
  return { header, payload: { mpm, tdse } };
}
