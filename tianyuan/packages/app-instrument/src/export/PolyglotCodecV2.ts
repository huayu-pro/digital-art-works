import {
  decodeSnapshot,
  encodeSnapshot,
  type UniverseSnapshotV2,
} from "../temporal/UniverseSnapshot.ts";
import { decodeBase64Url, encodeBase64Url, sha256Bytes } from "./PolyglotArchiver.ts";

/**
 * Round 15 — Polyglot archive format V2.
 *
 * V1 stored the VM state, the wear map and a JSON metadata blob. It could
 * not restore the physics, so a scroll only ever reproduced the *picture*.
 * V2 stores a complete `UniverseSnapshotV2`: the VM, the world, the
 * continuum solvers, the NCA, the acoustic grid, the Qi ink field, the five
 * optical strata, the polarity transition and the deterministic input log.
 *
 * The container is plain text and stays a valid UTF-8 file:
 *
 *   TY16P2:<crc32-hex>:<sha256-hex>:<compressed-length>:<base64url>
 *
 * `crc32` and `sha256` both cover the *compressed* bytes; the decompressed
 * bytes are the snapshot binary, whose own section table carries a SHA-256
 * per section plus the total physical hash.
 *
 * V1 remains readable: the loader detects the old token and hands the file
 * to the V1 parser.
 */

export const POLYGLOT_V2_TOKEN = "TY16P2:";
export const POLYGLOT_V1_TOKEN = "TY16P1:";
/** Hard ceiling on the decompressed payload; a scroll larger than this is refused. */
export const POLYGLOT_V2_MAX_BYTES = 64 * 1024 * 1024;

const CRC32_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE 802.3), the same polynomial as zlib. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i]!.toString(16).padStart(2, "0");
  return hex;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const writePromise = writer.write(copy).then(() => writer.close()).catch(() => undefined);
  try {
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } finally {
    await writePromise;
  }
}

async function inflateRaw(compressed: Uint8Array, limit: number): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer.write(copy).then(() => writer.close()).catch(() => undefined);
  try {
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value !== undefined) {
        total += value.byteLength;
        // The limit is checked *while* streaming: a decompression bomb is
        // refused before it can exhaust memory.
        if (total > limit) throw new Error("Polyglot payload exceeds the decompression limit");
        chunks.push(value);
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } finally {
    await writePromise;
  }
}

export interface PolyglotV2Document {
  readonly crc32: number;
  readonly sha256Hex: string;
  readonly compressedLength: number;
  readonly base64: string;
}

/** True when the text is a V2 scroll. */
export function isPolyglotV2(text: string): boolean {
  return text.includes(POLYGLOT_V2_TOKEN);
}

/** True when the text is a V1 scroll (kept readable). */
export function isPolyglotV1(text: string): boolean {
  return text.includes(POLYGLOT_V1_TOKEN);
}

/** Encode a snapshot into the V2 token (without the tapestry). */
export async function encodePolyglotV2(snapshot: UniverseSnapshotV2): Promise<string> {
  const binary = encodeSnapshot(snapshot);
  const compressed = await deflateRaw(binary);
  const crc = crc32(compressed);
  const digest = toHex(sha256Bytes(compressed));
  return `${POLYGLOT_V2_TOKEN}${crc.toString(16).padStart(8, "0")}:${digest}:${compressed.byteLength}:${encodeBase64Url(compressed)}`;
}

/** The Song-double-border block that carries the V2 token inside the scroll. */
export function wrapPolyglotV2Token(token: string, title: string, coord: string): string {
  const innerW = 76;
  const lines: string[] = [];
  for (let i = 0; i < token.length; i += innerW) {
    lines.push(`║ ${token.slice(i, i + innerW).padEnd(innerW, " ")} ║`);
  }
  const borderTop = `╔${"═".repeat(innerW + 2)}╗`;
  const borderMid = `╠${"═".repeat(innerW + 2)}╣`;
  const borderBot = `╚${"═".repeat(innerW + 2)}╝`;
  const titleLine = `║ ${title.padEnd(innerW, " ")} ║`;
  const coordLine = `║ ${coord.padEnd(innerW, " ")} ║`;
  return ["", borderTop, titleLine, coordLine, borderMid, ...lines, borderBot, ""].join("\n");
}

/** Parse the V2 container without decompressing it. */
export function parsePolyglotV2Header(text: string): PolyglotV2Document {
  const trimmed = text.trim();
  const startIdx = trimmed.indexOf(POLYGLOT_V2_TOKEN);
  if (startIdx < 0) throw new Error("Not a Polyglot V2 scroll");
  const endBoxIdx = trimmed.indexOf("╚", startIdx);
  const rawBlock = endBoxIdx > startIdx ? trimmed.slice(startIdx, endBoxIdx) : trimmed.slice(startIdx);
  const body = rawBlock.slice(POLYGLOT_V2_TOKEN.length).replace(/[║\s]/g, "");
  const parts = body.split(":");
  if (parts.length < 4) throw new Error("Polyglot V2 scroll is malformed");
  const crc = Number.parseInt(parts[0]!, 16);
  const sha256Hex = parts[1]!;
  const compressedLength = Number.parseInt(parts[2]!, 10);
  const base64 = parts.slice(3).join(":");
  if (!Number.isFinite(crc) || !Number.isFinite(compressedLength)) {
    throw new Error("Polyglot V2 scroll has a malformed header");
  }
  if (!/^[0-9a-f]{64}$/.test(sha256Hex)) {
    throw new Error("Polyglot V2 scroll has a malformed digest");
  }
  return { crc32: crc, sha256Hex, compressedLength, base64 };
}

/** Decode a V2 scroll back into a snapshot; verifies CRC-32 and SHA-256. */
export async function decodePolyglotV2(text: string): Promise<UniverseSnapshotV2> {
  const header = parsePolyglotV2Header(text);
  const compressed = decodeBase64Url(header.base64);
  if (compressed.byteLength !== header.compressedLength) {
    throw new Error(
      `Polyglot V2 length mismatch: header says ${header.compressedLength}, payload is ${compressed.byteLength}`,
    );
  }
  const actualCrc = crc32(compressed);
  if (actualCrc !== header.crc32) {
    throw new Error("Polyglot V2 CRC-32 verification failed");
  }
  const actualSha = toHex(sha256Bytes(compressed));
  if (actualSha !== header.sha256Hex) {
    throw new Error("Polyglot V2 SHA-256 verification failed");
  }
  const binary = await inflateRaw(compressed, POLYGLOT_V2_MAX_BYTES);
  return decodeSnapshot(binary);
}
