import { describe, expect, it } from "vitest";
import {
  CRDT_HEAP_BYTES,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  Pcg64,
  TIANYUAN_SEED,
} from "@tianyuan/shared-abi";
import {
  EpigraphyHeapCrdt,
  decodeEdgeFrameBatch,
  encodeEdgeFrameBatch,
  type EdgeFrame,
} from "../src/index.ts";

describe("CRDT convergence across 50 concurrent partitioned clients", () => {
  it("converges 50 clients to 100% identical 14KB (14,336 B) SHA-256 hash after out-of-order concurrent writes to 500 random words and partition heal", async () => {
    const rng = new Pcg64(TIANYUAN_SEED ^ 0x50c1_1e77n);
    const clientCount = 50;
    const clients = Array.from({ length: clientCount }, () => new EpigraphyHeapCrdt());

    // Select 500 distinct random words inside 0x6000..0x7BFF (7,168 words)
    const allIndices = Array.from({ length: CRDT_HEAP_WORDS }, (_, i) => i);
    for (let i = allIndices.length - 1; i > 0; i -= 1) {
      const j = rng.nextU32() % (i + 1);
      const tmp = allIndices[i]!;
      allIndices[i] = allIndices[j]!;
      allIndices[j] = tmp;
    }
    const targetWords = allIndices.slice(0, 500).map((idx) => CRDT_HEAP_START + idx);

    // 3 isolated network partitions: [0..16], [17..33], [34..49]
    const partitions: number[][] = [
      Array.from({ length: 17 }, (_, i) => i),
      Array.from({ length: 17 }, (_, i) => i + 17),
      Array.from({ length: 16 }, (_, i) => i + 34),
    ];

    const allGeneratedFrames: EdgeFrame[] = [];
    const baseTs = 1_760_000_000_000;

    // Each partition experiences concurrent, overlapping out-of-order writes to the 500 words
    for (const part of partitions) {
      const partFrames: EdgeFrame[] = [];
      for (const wordAddr of targetWords) {
        // 2-3 random clients in this partition concurrently mutate the same word
        const writers = 2 + (rng.nextU32() % 2);
        for (let w = 0; w < writers; w += 1) {
          const cid = part[rng.nextU32() % part.length]! + 1;
          const val = rng.nextU32() & 0xffff;
          const ts = baseTs + (rng.nextU32() % 10_000);
          const f = clients[cid - 1]!.writeLocalWord(wordAddr, val, cid, ts);
          if (f !== null) {
            partFrames.push(f);
            allGeneratedFrames.push(f);
          }
          if ((rng.nextU32() & 3) === 0) {
            const wf = clients[cid - 1]!.incrementLocalWear(wordAddr, 64, cid, ts);
            if (wf !== null) {
              partFrames.push(wf);
              allGeneratedFrames.push(wf);
            }
          }
        }
      }
      // Within each partition, deliver frames in random order
      for (const cid of part) {
        const shuffled = partFrames.slice();
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
          const j = rng.nextU32() % (i + 1);
          const tmp = shuffled[i]!;
          shuffled[i] = shuffled[j]!;
          shuffled[j] = tmp;
        }
        const wire = encodeEdgeFrameBatch(shuffled);
        for (const f of decodeEdgeFrameBatch(wire)) {
          clients[cid]!.applyFrame(f);
        }
      }
    }

    // Verify partitions genuinely diverged before healing
    const preHealHashes = await Promise.all([
      clients[0]!.computeSha256Hex(),
      clients[17]!.computeSha256Hex(),
      clients[34]!.computeSha256Hex(),
    ]);
    expect(new Set(preHealHashes).size).toBeGreaterThan(1);

    // Network partition heals: every client receives all 16-byte frames in distinct shuffled orders + duplicates
    for (let c = 0; c < clientCount; c += 1) {
      const shuffled = allGeneratedFrames.slice();
      // Inject 10% duplicate frames to test idempotency
      const dupCount = Math.floor(shuffled.length * 0.1);
      for (let d = 0; d < dupCount; d += 1) {
        shuffled.push(shuffled[rng.nextU32() % shuffled.length]!);
      }
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = rng.nextU32() % (i + 1);
        const tmp = shuffled[i]!;
        shuffled[i] = shuffled[j]!;
        shuffled[j] = tmp;
      }
      const wireBytes = encodeEdgeFrameBatch(shuffled);
      for (const f of decodeEdgeFrameBatch(wireBytes)) {
        clients[c]!.applyFrame(f);
      }
    }

    // Assert ALL 50 clients have 100% identical 14,336-byte SHA-256 hash & non-trivial state
    const hashes = await Promise.all(clients.map((cl) => cl.computeSha256Hex()));
    const uniqueHashes = new Set(hashes);
    expect(uniqueHashes.size).toBe(1);
    expect(clients[0]!.bytes.byteLength).toBe(CRDT_HEAP_BYTES);
    expect(clients[0]!.bytes.byteLength).toBe(14_336);
  });
});
