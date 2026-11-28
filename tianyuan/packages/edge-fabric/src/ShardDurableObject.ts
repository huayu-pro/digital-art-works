import {
  CRDT_HEAP_BYTES,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  EDGE_FRAME_BYTES,
  EdgeOpcode,
} from "@tianyuan/shared-abi";
import {
  decodeEdgeFrameBatch,
  encodeEdgeFrameBatch,
  type EdgeFrame,
} from "./binaryProtocol.ts";
import type {
  DurableObjectStateLike,
  EdgeWorkerEnv,
} from "./cloudflareTypes.ts";
import { EpigraphyHeapCrdt } from "./lwwCrdt.ts";

interface SqlCrdtByteRow {
  readonly byte_idx: number;
  readonly val: number;
  readonly ts: number;
  readonly seq: number;
  readonly client_id: number;
}

interface SqlCrdtWordRow {
  readonly word_addr: number;
  readonly last_write_ts: number;
  readonly wear_level: number;
}

export function computeShardKey(regionX = 0, regionY = 0): string {
  const sx = Math.floor(regionX / 64);
  const sy = Math.floor(regionY / 32);
  return `shard:${sx}:${sy}`;
}

/**
 * Cloudflare SQLite-backed Durable Object hosting `TIANYUAN-16` `0x6000..0x7BFF`
 * (7K Words / 14 KB) distributed LWW-Register CRDT shared memory + per-word wear.
 */
export class ShardDurableObject {
  private readonly state: DurableObjectStateLike;
  private readonly crdt = new EpigraphyHeapCrdt();
  private readonly activeSockets = new Set<WebSocket>();
  private initialized = false;

  public constructor(state: DurableObjectStateLike) {
    this.state = state;
    this.ensureSchemaAndLoad();
  }

  public get heapCrdt(): EpigraphyHeapCrdt {
    return this.crdt;
  }

  private ensureSchemaAndLoad(): void {
    if (this.initialized) return;
    this.initialized = true;
    const sql = this.state.storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS crdt_bytes (
        byte_idx INTEGER PRIMARY KEY,
        val INTEGER NOT NULL,
        ts REAL NOT NULL,
        seq INTEGER NOT NULL,
        client_id INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS crdt_words (
        word_addr INTEGER PRIMARY KEY,
        last_write_ts REAL NOT NULL,
        wear_level INTEGER NOT NULL
      );
    `);

    const byteRows = sql
      .exec<SqlCrdtByteRow>("SELECT byte_idx, val, ts, seq, client_id FROM crdt_bytes")
      .toArray();
    for (const r of byteRows) {
      if (r.byte_idx >= 0 && r.byte_idx < CRDT_HEAP_BYTES) {
        this.crdt.mergeByte(r.byte_idx, r.val, r.ts, r.seq, r.client_id);
      }
    }

    const wordRows = sql
      .exec<SqlCrdtWordRow>("SELECT word_addr, last_write_ts, wear_level FROM crdt_words")
      .toArray();
    for (const r of wordRows) {
      const wIdx = r.word_addr - CRDT_HEAP_START;
      if (wIdx >= 0 && wIdx < CRDT_HEAP_WORDS) {
        this.crdt.wordLastTs[wIdx] = Math.max(this.crdt.wordLastTs[wIdx] ?? 0, r.last_write_ts);
        this.crdt.wordWear[wIdx] = Math.max(this.crdt.wordWear[wIdx] ?? 0, r.wear_level & 0xffff);
      }
    }
  }

  public async fetch(request: Request): Promise<Response> {
    this.ensureSchemaAndLoad();
    const upgrade = request.headers.get("Upgrade");
    if (upgrade?.toLowerCase() === "websocket") {
      const PairCtor = (
        globalThis as unknown as {
          WebSocketPair?: new () => { 0: WebSocket; 1: WebSocket };
        }
      ).WebSocketPair;
      if (!PairCtor) {
        return new Response("WebSocketPair unavailable", { status: 500 });
      }
      const pair = new PairCtor();
      const client = pair[0];
      const server = pair[1];
      if (typeof this.state.acceptWebSocket === "function") {
        this.state.acceptWebSocket(server);
      } else {
        (server as unknown as { accept?: () => void }).accept?.();
        server.addEventListener("message", (ev: MessageEvent<unknown>) => {
          this.handleBinaryPayload(server, ev.data);
        });
        server.addEventListener("close", () => {
          this.activeSockets.delete(server);
        });
      }
      this.activeSockets.add(server);
      const snapshot = encodeEdgeFrameBatch(this.crdt.exportStateFrames());
      if (snapshot.byteLength > 0) {
        server.send(snapshot);
      }
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }

    return new Response(new Uint8Array(this.crdt.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      },
    });
  }

  public webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): void {
    this.handleBinaryPayload(ws, message);
  }

  public webSocketClose(ws: WebSocket): void {
    this.activeSockets.delete(ws);
  }

  public handleBinaryPayload(sender: WebSocket | null, payload: unknown): EdgeFrame[] {
    if (!(payload instanceof ArrayBuffer) && !ArrayBuffer.isView(payload)) {
      return [];
    }
    const bytes =
      payload instanceof ArrayBuffer
        ? new Uint8Array(payload)
        : new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    if (bytes.byteLength < EDGE_FRAME_BYTES || bytes.byteLength % EDGE_FRAME_BYTES !== 0) {
      return [];
    }

    const frames = decodeEdgeFrameBatch(bytes);
    const mutated: EdgeFrame[] = [];
    const broadcastFrames: EdgeFrame[] = [];

    for (const frame of frames) {
      if (frame.opcode === EdgeOpcode.SNAPSHOT_REQ) {
        const snap = encodeEdgeFrameBatch(this.crdt.exportStateFrames());
        if (sender && snap.byteLength > 0) {
          sender.send(snap);
        }
        continue;
      }
      if (frame.opcode === EdgeOpcode.CURSOR_PRESENCE) {
        broadcastFrames.push(frame);
        continue;
      }
      if (
        frame.opcode === EdgeOpcode.MEM_WRITE_WORD ||
        frame.opcode === EdgeOpcode.MEM_WRITE_BYTE ||
        frame.opcode === EdgeOpcode.WEAR_DELTA
      ) {
        const changed = this.crdt.applyFrame(frame);
        if (changed) {
          mutated.push(frame);
          broadcastFrames.push(frame);
        }
      }
    }

    if (mutated.length > 0) {
      this.persistFramesToSql(mutated);
    }

    if (broadcastFrames.length > 0) {
      const outBuf = encodeEdgeFrameBatch(broadcastFrames);
      const targets =
        typeof this.state.getWebSockets === "function"
          ? this.state.getWebSockets()
          : Array.from(this.activeSockets);
      for (const sock of targets) {
        if (sock !== sender) {
          try {
            sock.send(outBuf);
          } catch {
            this.activeSockets.delete(sock);
          }
        }
      }
    }

    return mutated;
  }

  private persistFramesToSql(frames: readonly EdgeFrame[]): void {
    const sql = this.state.storage.sql;
    const writeAll = () => {
      for (const f of frames) {
        if (f.opcode === EdgeOpcode.MEM_WRITE_BYTE) {
          const bIdx = f.addrOrX;
          if (bIdx >= 0 && bIdx < CRDT_HEAP_BYTES) {
            sql.exec(
              "INSERT OR REPLACE INTO crdt_bytes (byte_idx, val, ts, seq, client_id) VALUES (?, ?, ?, ?, ?)",
              bIdx,
              this.crdt.bytes[bIdx],
              this.crdt.byteTs[bIdx],
              this.crdt.byteSeq[bIdx],
              this.crdt.byteClient[bIdx],
            );
            const wordAddr = CRDT_HEAP_START + (bIdx >> 1);
            const wIdx = bIdx >> 1;
            sql.exec(
              "INSERT OR REPLACE INTO crdt_words (word_addr, last_write_ts, wear_level) VALUES (?, ?, ?)",
              wordAddr,
              this.crdt.wordLastTs[wIdx],
              this.crdt.wordWear[wIdx],
            );
          }
        } else if (f.opcode === EdgeOpcode.MEM_WRITE_WORD) {
          const wordAddr = f.addrOrX;
          const wIdx = wordAddr - CRDT_HEAP_START;
          if (wIdx >= 0 && wIdx < CRDT_HEAP_WORDS) {
            const b0 = wIdx * 2;
            const b1 = b0 + 1;
            sql.exec(
              "INSERT OR REPLACE INTO crdt_bytes (byte_idx, val, ts, seq, client_id) VALUES (?, ?, ?, ?, ?)",
              b0,
              this.crdt.bytes[b0],
              this.crdt.byteTs[b0],
              this.crdt.byteSeq[b0],
              this.crdt.byteClient[b0],
            );
            sql.exec(
              "INSERT OR REPLACE INTO crdt_bytes (byte_idx, val, ts, seq, client_id) VALUES (?, ?, ?, ?, ?)",
              b1,
              this.crdt.bytes[b1],
              this.crdt.byteTs[b1],
              this.crdt.byteSeq[b1],
              this.crdt.byteClient[b1],
            );
            sql.exec(
              "INSERT OR REPLACE INTO crdt_words (word_addr, last_write_ts, wear_level) VALUES (?, ?, ?)",
              wordAddr,
              this.crdt.wordLastTs[wIdx],
              this.crdt.wordWear[wIdx],
            );
          }
        } else if (f.opcode === EdgeOpcode.WEAR_DELTA) {
          const wordAddr = f.addrOrX;
          const wIdx = wordAddr - CRDT_HEAP_START;
          if (wIdx >= 0 && wIdx < CRDT_HEAP_WORDS) {
            sql.exec(
              "INSERT OR REPLACE INTO crdt_words (word_addr, last_write_ts, wear_level) VALUES (?, ?, ?)",
              wordAddr,
              this.crdt.wordLastTs[wIdx],
              this.crdt.wordWear[wIdx],
            );
          }
        }
      }
    };

    if (typeof this.state.storage.transactionSync === "function") {
      this.state.storage.transactionSync(writeAll);
    } else {
      writeAll();
    }
  }
}

export default {
  async fetch(request: Request, env: EdgeWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const isWebSocket = request.headers.get("Upgrade")?.toLowerCase() === "websocket";
    const isEdgeRoute = url.pathname === "/edge" || url.pathname.startsWith("/edge/");

    if (!isWebSocket && !isEdgeRoute && env.ASSETS !== undefined) {
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      if (!headers.has("Cross-Origin-Opener-Policy")) {
        headers.set("Cross-Origin-Opener-Policy", "same-origin");
      }
      if (!headers.has("Cross-Origin-Embedder-Policy")) {
        headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      }
      if (!headers.has("Cross-Origin-Resource-Policy")) {
        headers.set("Cross-Origin-Resource-Policy", "same-origin");
      }
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }

    const rx = Number.parseInt(url.searchParams.get("rx") ?? "0", 10) || 0;
    const ry = Number.parseInt(url.searchParams.get("ry") ?? "0", 10) || 0;
    const shardKey = url.searchParams.get("shard") ?? computeShardKey(rx, ry);
    const id = env.TIANYUAN_SHARD.idFromName(shardKey);
    const stub = env.TIANYUAN_SHARD.get(id);
    return stub.fetch(request);
  },
};
