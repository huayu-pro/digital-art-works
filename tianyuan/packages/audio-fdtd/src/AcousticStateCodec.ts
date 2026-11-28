/**
 * Round 15 — FDTD acoustic state codec.
 *
 * The archive must be able to resume the *sound* of a moment, not just its
 * picture: the pressure field, the reflective walls and the voice table all
 * take part in the universe comparison.
 *
 * Binary layout (little-endian):
 *
 *   0   8   magic "TYACOU01"
 *   8   4   version
 *  12   4   flags (bit0 = field payload present)
 *  16   4   grid width
 *  20   4   grid height
 *  24   8   processed block counter
 *  32   4   dropped command counter
 *  36   4   voice count
 *  40   4   payload offset
 *  44   4   payload length
 *  48  ...  payload: walls (f32 x W x H), p_curr (f32), p_prev (f32), voices
 */

export const ACOUSTIC_CODEC_MAGIC = "TYACOU01";
export const ACOUSTIC_CODEC_VERSION = 1;
export const ACOUSTIC_CODEC_HEADER_BYTES = 48;
export const ACOUSTIC_FLAG_FIELD = 1 << 0;

export interface AcousticVoice {
  readonly instrument: number;
  readonly luIndex: number;
  readonly octave: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly velocity: number;
  readonly age: number;
}

export interface AcousticCodecState {
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly blockCount: number;
  readonly droppedCommands: number;
  readonly voices: readonly AcousticVoice[];
  /** The committed wall reflectance field. */
  readonly walls?: Float32Array | undefined;
  /** The current pressure field. */
  readonly pressureCurrent?: Float32Array | undefined;
  /** The previous pressure field (the leapfrog partner). */
  readonly pressurePrevious?: Float32Array | undefined;
}

export function encodeAcousticState(state: AcousticCodecState): Uint8Array {
  const cellCount = state.gridWidth * state.gridHeight;
  const hasField =
    state.walls !== undefined &&
    state.pressureCurrent !== undefined &&
    state.pressurePrevious !== undefined;
  const fieldLength = hasField ? cellCount * 3 * 4 : 0;
  const voicesLength = state.voices.length * 24;
  const payloadLength = fieldLength + voicesLength;
  const out = new Uint8Array(ACOUSTIC_CODEC_HEADER_BYTES + payloadLength);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) out[i] = ACOUSTIC_CODEC_MAGIC.charCodeAt(i);
  view.setUint32(8, ACOUSTIC_CODEC_VERSION, true);
  view.setUint32(12, hasField ? ACOUSTIC_FLAG_FIELD : 0, true);
  view.setUint32(16, state.gridWidth >>> 0, true);
  view.setUint32(20, state.gridHeight >>> 0, true);
  view.setBigUint64(24, BigInt(Math.max(0, Math.floor(state.blockCount))), true);
  view.setUint32(32, state.droppedCommands >>> 0, true);
  view.setUint32(36, state.voices.length, true);
  view.setUint32(40, ACOUSTIC_CODEC_HEADER_BYTES, true);
  view.setUint32(44, payloadLength, true);
  let cursor = ACOUSTIC_CODEC_HEADER_BYTES;
  if (hasField) {
    writeFloats(view, out, cursor, state.walls!, cellCount);
    cursor += cellCount * 4;
    writeFloats(view, out, cursor, state.pressureCurrent!, cellCount);
    cursor += cellCount * 4;
    writeFloats(view, out, cursor, state.pressurePrevious!, cellCount);
    cursor += cellCount * 4;
  }
  for (const voice of state.voices) {
    view.setUint32(cursor, voice.instrument >>> 0, true);
    view.setUint32(cursor + 4, voice.luIndex >>> 0, true);
    view.setUint32(cursor + 8, voice.octave >>> 0, true);
    view.setUint32(cursor + 12, voice.gridX | 0, true);
    view.setUint32(cursor + 16, voice.gridY | 0, true);
    view.setFloat32(cursor + 20, voice.velocity, true);
    cursor += 24;
  }
  return out;
}

export function decodeAcousticState(bytes: Uint8Array): AcousticCodecState {
  if (bytes.byteLength < ACOUSTIC_CODEC_HEADER_BYTES) throw new Error("Acoustic state is truncated");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== ACOUSTIC_CODEC_MAGIC.charCodeAt(i)) throw new Error("Acoustic state magic mismatch");
  }
  const version = view.getUint32(8, true);
  if (version !== ACOUSTIC_CODEC_VERSION) throw new Error(`Unsupported acoustic codec version ${version}`);
  const flags = view.getUint32(12, true);
  const gridWidth = view.getUint32(16, true);
  const gridHeight = view.getUint32(20, true);
  const blockCount = Number(view.getBigUint64(24, true));
  const droppedCommands = view.getUint32(32, true);
  const voiceCount = view.getUint32(36, true);
  const payloadOffset = view.getUint32(40, true);
  const cellCount = gridWidth * gridHeight;
  let cursor = payloadOffset;
  let walls: Float32Array | undefined;
  let pressureCurrent: Float32Array | undefined;
  let pressurePrevious: Float32Array | undefined;
  if ((flags & ACOUSTIC_FLAG_FIELD) !== 0) {
    walls = readFloats(view, bytes, cursor, cellCount);
    cursor += cellCount * 4;
    pressureCurrent = readFloats(view, bytes, cursor, cellCount);
    cursor += cellCount * 4;
    pressurePrevious = readFloats(view, bytes, cursor, cellCount);
    cursor += cellCount * 4;
  }
  const voices: AcousticVoice[] = [];
  for (let i = 0; i < voiceCount; i += 1) {
    voices.push({
      instrument: view.getUint32(cursor, true),
      luIndex: view.getUint32(cursor + 4, true),
      octave: view.getUint32(cursor + 8, true),
      gridX: view.getInt32(cursor + 12, true),
      gridY: view.getInt32(cursor + 16, true),
      velocity: view.getFloat32(cursor + 20, true),
      age: 0,
    });
    cursor += 24;
  }
  return {
    gridWidth,
    gridHeight,
    blockCount,
    droppedCommands,
    voices,
    walls,
    pressureCurrent,
    pressurePrevious,
  };
}

function writeFloats(view: DataView, out: Uint8Array, offset: number, values: Float32Array, count: number): void {
  for (let i = 0; i < count; i += 1) {
    view.setFloat32(offset + i * 4, values[i] ?? 0, true);
  }
  void out;
}

function readFloats(view: DataView, bytes: Uint8Array, offset: number, count: number): Float32Array {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) out[i] = view.getFloat32(offset + i * 4, true);
  void bytes;
  return out;
}
