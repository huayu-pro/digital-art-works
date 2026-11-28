export const URL_BUS_THROTTLE_MS = 250;

export const MULTI_WINDOW_CHANNEL = "tianyuan_cavity_v1";
export const MULTI_WINDOW_STORAGE_KEY = "tianyuan_cavity_peers_v1";
export const CAVITY_PROXIMITY_PX = 120;
export const BULLY_HEARTBEAT_MS = 100;
export const BULLY_PEER_TIMEOUT_MS = 350;

export const CRDT_HEAP_START = 0x6000;
export const CRDT_HEAP_END = 0x7bff;
export const CRDT_HEAP_WORDS = 0x1c00; // 7,168 words
export const CRDT_HEAP_BYTES = CRDT_HEAP_WORDS * 2; // 14,336 bytes (14 KB)

export const EDGE_FRAME_BYTES = 16;
export const EDGE_PROTOCOL_MAGIC = 0xa1;

export const EdgeOpcode = Object.freeze({
  CURSOR_PRESENCE: 1,
  MEM_WRITE_WORD: 2,
  MEM_WRITE_BYTE: 3,
  WEAR_DELTA: 4,
  SNAPSHOT_REQ: 5,
  HEARTBEAT: 6,
} as const);
export type EdgeOpcode = (typeof EdgeOpcode)[keyof typeof EdgeOpcode];

/**
 * 16-Byte Little-Endian Compact Binary WebSocket Frame Layout:
 *  0..1 : magic (u8 = 0xA1)
 *  1..2 : opcode (u8)
 *  2..4 : clientId (u16)
 *  4..6 : addrOrX (u16) — RAM word/byte address or cursor X
 *  6..8 : valueOrY (u16) — u16 word / u8 byte / wearDelta / cursor Y
 *  8..14: timestamp48 (u48 LE, milliseconds)
 * 14..16: seqOrFlags (u16) — CRDT tie-breaker counter (lo u8) + flags (hi u8)
 */
export const EDGE_FRAME_LAYOUT = Object.freeze({
  magic: 0,
  opcode: 1,
  clientId: 2,
  addrOrX: 4,
  valueOrY: 6,
  tsLo32: 8,
  tsHi16: 12,
  seqOrFlags: 14,
});

/**
 * 64-Byte (16 x f32) SharedArrayBuffer layout for 30Hz -> 60Hz lock-free
 * perception state handoff (Head Tracking / Mic Telemetry).
 */
export const PERCEPTION_SAB_FLOATS = 16;
export const PERCEPTION_SAB_BYTES = PERCEPTION_SAB_FLOATS * 4;
export const PERCEPTION_I32 = Object.freeze({
  SEQ: 0,
  STATUS: 1,
  TIMESTAMP_LO: 2,
  TIMESTAMP_HI: 3,
});
export const PERCEPTION_F32 = Object.freeze({
  EYE_X: 4,
  EYE_Y: 5,
  EYE_Z: 6,
  VEL_X: 7,
  VEL_Y: 8,
  VEL_Z: 9,
  CONFIDENCE: 10,
  RMS_DB: 11,
});
