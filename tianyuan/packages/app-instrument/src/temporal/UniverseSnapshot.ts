import { sha256Hex } from "../export/PolyglotArchiver.ts";

/**
 * Round 15 — `UniverseSnapshotV2`.
 *
 * One consistent frame of the *whole* universe: the VM, the optical world,
 * the continuum solvers, the NCA, the acoustic grid, the Qi ink field, the
 * five optical strata, the polarity transition and the deterministic input
 * log. The timeline's physical keyframes and the Polyglot V2 archive share
 * this format, so an archive and a keyframe are literally the same bytes.
 *
 * Binary layout (little-endian throughout):
 *
 *   0   8   magic "TY16SNP2"
 *   8   4   schemaVersion (2)
 *  12   4   sectionCount
 *  16   4   headerLength (bytes of the fixed header)
 *  20   4   tableOffset
 *  24   8   frameIndex (u64)
 *  32   8   simTimeMs (f64)
 *  40   8   cycle (u64)
 *  48   8   rngSerial (u64)
 *  56   8   totalPayloadBytes
 *  64  32   physicalHash (SHA-256 of every section except "metadata")
 *  96  32   metadataHash (SHA-256 of the "metadata" section)
 * 128   8   reserved
 * 136  ...  section table
 *
 * Section table entry:
 *   1   nameLength
 *   n   name bytes (UTF-8)
 *   4   offset (relative to the payload base)
 *   4   length
 *  32   SHA-256 of the section bytes
 */

export const SNAPSHOT_MAGIC = "TY16SNP2";
export const SNAPSHOT_SCHEMA_VERSION = 2;
export const SNAPSHOT_HEADER_BYTES = 144;
export const SNAPSHOT_NAME_MAX = 24;

/** The canonical section names. Their order is stable; hashes are order-free. */
export const SNAPSHOT_SECTIONS = Object.freeze({
  vm: "vm",
  world: "world",
  continuum: "continuum",
  nca: "nca",
  acoustic: "acoustic",
  qi: "qi",
  view: "view",
  input: "input",
  metadata: "metadata",
} as const);

export type SnapshotSectionName = (typeof SNAPSHOT_SECTIONS)[keyof typeof SNAPSHOT_SECTIONS];

export interface SnapshotSection {
  readonly name: string;
  readonly bytes: Uint8Array;
  /** SHA-256 of `bytes`, lowercase hex. */
  readonly hash: string;
}

export interface SnapshotHeader {
  readonly frameIndex: number;
  readonly simTimeMs: number;
  readonly cycle: number;
  readonly rngSerial: number;
}

export interface UniverseSnapshotV2 {
  readonly schemaVersion: number;
  readonly header: SnapshotHeader;
  readonly sections: readonly SnapshotSection[];
  /** SHA-256 over every section except "metadata". */
  readonly physicalHash: string;
  /** SHA-256 of the "metadata" section. */
  readonly metadataHash: string;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** SHA-256 over the concatenation of the given sections, in the given order. */
export function hashSections(sections: readonly SnapshotSection[]): string {
  return sha256Hex(concatBytes(sections.map((s) => s.bytes)));
}

/** Build a section from raw bytes, computing its hash. */
export function makeSection(name: string, bytes: Uint8Array): SnapshotSection {
  return { name, bytes, hash: sha256Hex(bytes) };
}

/**
 * Build a snapshot from sections. The physical hash covers every section
 * except "metadata"; the metadata section holds the cosmic clock, the seed
 * and the export timestamp, none of which take part in the universe
 * comparison.
 */
export function buildSnapshot(
  header: SnapshotHeader,
  sections: readonly SnapshotSection[],
): UniverseSnapshotV2 {
  const physical = sections.filter((s) => s.name !== SNAPSHOT_SECTIONS.metadata);
  const metadata = sections.find((s) => s.name === SNAPSHOT_SECTIONS.metadata);
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    header,
    sections,
    physicalHash: hashSections(physical),
    metadataHash: metadata?.hash ?? "",
  };
}

/** Encode a snapshot into its binary form. */
export function encodeSnapshot(snapshot: UniverseSnapshotV2): Uint8Array {
  const encoder = new TextEncoder();
  const names = snapshot.sections.map((s) => encoder.encode(s.name));
  let tableLength = 0;
  for (const name of names) tableLength += 1 + name.length + 4 + 4 + 32;
  const tableOffset = SNAPSHOT_HEADER_BYTES;
  const payloadOffset = tableOffset + tableLength;

  const payloadParts: Uint8Array[] = [];
  let payloadLength = 0;
  for (const section of snapshot.sections) {
    payloadParts.push(section.bytes);
    payloadLength += section.bytes.length;
  }

  const out = new Uint8Array(payloadOffset + payloadLength);
  const view = new DataView(out.buffer);
  out.set(encoder.encode(SNAPSHOT_MAGIC), 0);
  view.setUint32(8, snapshot.schemaVersion, true);
  view.setUint32(12, snapshot.sections.length, true);
  view.setUint32(16, SNAPSHOT_HEADER_BYTES, true);
  view.setUint32(20, tableOffset, true);
  view.setBigUint64(24, BigInt(Math.max(0, Math.floor(snapshot.header.frameIndex))), true);
  view.setFloat64(32, snapshot.header.simTimeMs, true);
  view.setBigUint64(40, BigInt(Math.max(0, Math.floor(snapshot.header.cycle))), true);
  view.setBigUint64(48, BigInt(Math.max(0, Math.floor(snapshot.header.rngSerial))), true);
  view.setBigUint64(56, BigInt(payloadLength), true);

  const physicalHashBytes = hexToBytes(snapshot.physicalHash);
  const metadataHashBytes = hexToBytes(snapshot.metadataHash);
  out.set(physicalHashBytes, 64);
  out.set(metadataHashBytes, 96);

  let tableCursor = tableOffset;
  let payloadCursor = payloadOffset;
  for (let i = 0; i < snapshot.sections.length; i += 1) {
    const section = snapshot.sections[i]!;
    const name = names[i]!;
    out[tableCursor] = name.length;
    tableCursor += 1;
    out.set(name, tableCursor);
    tableCursor += name.length;
    view.setUint32(tableCursor, payloadCursor - payloadOffset, true);
    tableCursor += 4;
    view.setUint32(tableCursor, section.bytes.length, true);
    tableCursor += 4;
    out.set(hexToBytes(section.hash), tableCursor);
    tableCursor += 32;
    out.set(section.bytes, payloadCursor);
    payloadCursor += section.bytes.length;
  }
  return out;
}

/** Decode a snapshot; throws when the magic, version or a section hash is wrong. */
export function decodeSnapshot(bytes: Uint8Array): UniverseSnapshotV2 {
  const decoder = new TextDecoder();
  if (bytes.byteLength < SNAPSHOT_HEADER_BYTES) throw new Error("Snapshot is truncated");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = decoder.decode(bytes.subarray(0, 8));
  if (magic !== SNAPSHOT_MAGIC) throw new Error(`Snapshot magic mismatch: ${magic}`);
  const schemaVersion = view.getUint32(8, true);
  if (schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(`Unsupported snapshot schema version ${schemaVersion}`);
  }
  const sectionCount = view.getUint32(12, true);
  const tableOffset = view.getUint32(20, true);
  const frameIndex = Number(view.getBigUint64(24, true));
  const simTimeMs = view.getFloat64(32, true);
  const cycle = Number(view.getBigUint64(40, true));
  const rngSerial = Number(view.getBigUint64(48, true));

  const sections: SnapshotSection[] = [];
  const payloadStart = payloadBase(tableOffset, bytes, sectionCount);
  let tableCursor = tableOffset;
  for (let i = 0; i < sectionCount; i += 1) {
    const nameLength = bytes[tableCursor]!;
    tableCursor += 1;
    const name = decoder.decode(bytes.subarray(tableCursor, tableCursor + nameLength));
    tableCursor += nameLength;
    const offset = view.getUint32(tableCursor, true);
    tableCursor += 4;
    const length = view.getUint32(tableCursor, true);
    tableCursor += 4;
    const hash = bytesToHex(bytes.subarray(tableCursor, tableCursor + 32));
    tableCursor += 32;
    const sectionBytes = bytes.subarray(payloadStart + offset, payloadStart + offset + length);
    const actual = sha256Hex(sectionBytes);
    if (actual !== hash) {
      throw new Error(`Snapshot section ${name} hash mismatch: expected ${hash}, got ${actual}`);
    }
    sections.push({ name, bytes: sectionBytes, hash });
  }
  const physicalHash = bytesToHex(bytes.subarray(64, 96));
  const metadataHash = bytesToHex(bytes.subarray(96, 128));
  return {
    schemaVersion,
    header: { frameIndex, simTimeMs, cycle, rngSerial },
    sections,
    physicalHash,
    metadataHash,
  };
}

/**
 * The payload base offset: the end of the section table. The table length is
 * not stored, so it is recomputed by walking the table once.
 */
function payloadBase(tableOffset: number, bytes: Uint8Array, sectionCount: number): number {
  let cursor = tableOffset;
  for (let i = 0; i < sectionCount; i += 1) {
    const nameLength = bytes[cursor]!;
    cursor += 1 + nameLength + 4 + 4 + 32;
  }
  return cursor;
}

/** Lowercase hex of a byte array. */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i]!.toString(16).padStart(2, "0");
  return hex;
}

/** Parse a lowercase hex string into bytes; throws on a malformed input. */
export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error("Hex string has an odd length");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    const byte = Number.parseInt(hex.substr(i * 2, 2), 16);
    if (!Number.isFinite(byte)) throw new Error(`Malformed hex byte at ${i}`);
    out[i] = byte;
  }
  return out;
}
