import { describe, expect, it } from "vitest";
import {
  CRDT_HEAP_START,
  EDGE_FRAME_BYTES,
  EdgeOpcode,
} from "@tianyuan/shared-abi";
import {
  EdgeSyncClient,
  ShardDurableObject,
  computeShardKey,
  decodeEdgeFrame,
  decodeEdgeFrameBatch,
  encodeEdgeFrame,
  encodeEdgeFrameBatch,
  type DurableObjectStateLike,
  type EdgeFrame,
  type EdgePersistenceAdapter,
} from "../src/index.ts";

class InMemorySql {
  public readonly bytes = new Map<number, { byte_idx: number; val: number; ts: number; seq: number; client_id: number }>();
  public readonly words = new Map<number, { word_addr: number; last_write_ts: number; wear_level: number }>();

  public exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): { toArray(): T[] } {
    const q = query.trim();
    if (q.startsWith("CREATE TABLE")) {
      return { toArray: () => [] };
    }
    if (q.startsWith("SELECT byte_idx")) {
      return { toArray: () => Array.from(this.bytes.values()) as unknown as T[] };
    }
    if (q.startsWith("SELECT word_addr")) {
      return { toArray: () => Array.from(this.words.values()) as unknown as T[] };
    }
    if (q.startsWith("INSERT OR REPLACE INTO crdt_bytes")) {
      const [byte_idx, val, ts, seq, client_id] = bindings as [number, number, number, number, number];
      this.bytes.set(byte_idx, { byte_idx, val, ts, seq, client_id });
      return { toArray: () => [] };
    }
    if (q.startsWith("INSERT OR REPLACE INTO crdt_words")) {
      const [word_addr, last_write_ts, wear_level] = bindings as [number, number, number];
      this.words.set(word_addr, { word_addr, last_write_ts, wear_level });
      return { toArray: () => [] };
    }
    return { toArray: () => [] };
  }
}

describe("edge-fabric: 16-Byte Binary Protocol, Durable Object SQLite & Offline Fallback", () => {
  it("encodes and decodes 16-byte compact binary frames without JSON serialization", () => {
    const frame: EdgeFrame = {
      opcode: EdgeOpcode.MEM_WRITE_WORD,
      clientId: 0x1a2b,
      addrOrX: 0x6420,
      valueOrY: 0x798f,
      timestamp48: 1_795_000_123_456,
      seqOrFlags: 42,
    };
    const buf = encodeEdgeFrame(frame);
    expect(buf.byteLength).toBe(EDGE_FRAME_BYTES);
    expect(buf.byteLength).toBe(16);
    const decoded = decodeEdgeFrame(buf);
    expect(decoded).toEqual(frame);

    const batch = encodeEdgeFrameBatch([
      frame,
      {
        opcode: EdgeOpcode.CURSOR_PRESENCE,
        clientId: 7,
        addrOrX: 128,
        valueOrY: 64,
        timestamp48: 1_795_000_123_999,
        seqOrFlags: 0,
      },
    ]);
    expect(batch.byteLength).toBe(32);
    expect(decodeEdgeFrameBatch(batch)).toHaveLength(2);
  });

  it("ShardDurableObject persists LWW words and wear_level to SQLite and restores across restarts", () => {
    const sql = new InMemorySql();
    const state: DurableObjectStateLike = {
      storage: {
        sql,
        transactionSync: (fn) => fn(),
      },
    };

    const shard1 = new ShardDurableObject(state);
    const f1 = encodeEdgeFrameBatch([
      {
        opcode: EdgeOpcode.MEM_WRITE_WORD,
        clientId: 11,
        addrOrX: CRDT_HEAP_START + 5,
        valueOrY: 0x5929,
        timestamp48: 1_700_000_000_100,
        seqOrFlags: 1,
      },
      {
        opcode: EdgeOpcode.WEAR_DELTA,
        clientId: 11,
        addrOrX: CRDT_HEAP_START + 5,
        valueOrY: 4096,
        timestamp48: 1_700_000_000_100,
        seqOrFlags: 2,
      },
    ]);
    shard1.handleBinaryPayload(null, f1);
    expect(shard1.heapCrdt.readWord(CRDT_HEAP_START + 5)).toBe(0x5929);

    // Simulate Durable Object eviction & cold restart from SQLite
    const shard2 = new ShardDurableObject(state);
    const meta = shard2.heapCrdt.getWordMetadata(CRDT_HEAP_START + 5);
    expect(meta.wordValue).toBe(0x5929);
    expect(meta.wearLevel).toBe(4096);
    expect(meta.lastWriteTs).toBe(1_700_000_000_100);
    expect(computeShardKey(128, 64)).toBe("shard:2:2");
  });

  it("EdgeSyncClient silently falls back to local persistence when offline and computes exponential backoff", async () => {
    let savedBytes: Uint8Array | null = null;
    const persistence: EdgePersistenceAdapter = {
      async load() {
        return savedBytes;
      },
      async save(bytes) {
        savedBytes = bytes.slice(0);
      },
    };

    const client1 = new EdgeSyncClient({
      clientId: 101,
      persistence,
      now: () => 1_750_000_000_000,
    });
    await client1.start();
    expect(client1.currentMode).toBe("offline-idb");

    client1.writeWord(0x6010, 0x4e00);
    await client1.flushPersistence();
    expect(savedBytes).not.toBeNull();

    // Cold reload in offline mode restores 0x6010 silently
    const client2 = new EdgeSyncClient({
      clientId: 102,
      persistence,
      now: () => 1_750_000_000_500,
    });
    await client2.start();
    expect(client2.crdt.readWord(0x6010)).toBe(0x4e00);

    // Exponential backoff grows cleanly
    const d0 = client2.computeBackoffDelayMs(0);
    const d3 = client2.computeBackoffDelayMs(3);
    expect(d0).toBeGreaterThanOrEqual(375);
    expect(d3).toBeGreaterThan(d0);

    client1.dispose();
    client2.dispose();
  });
});
