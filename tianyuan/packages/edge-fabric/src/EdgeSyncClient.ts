import {
  CRDT_HEAP_BYTES,
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  EDGE_FRAME_BYTES,
  EdgeOpcode,
  Pcg64,
  TIANYUAN_SEED,
} from "@tianyuan/shared-abi";
import {
  decodeEdgeFrameBatch,
  encodeEdgeFrame,
  encodeEdgeFrameBatch,
  type EdgeFrame,
} from "./binaryProtocol.ts";
import { EpigraphyHeapCrdt } from "./lwwCrdt.ts";

export interface RemoteCursor {
  readonly clientId: number;
  readonly x: number;
  readonly y: number;
  readonly lastSeenMs: number;
}

export type EdgeSyncMode = "online-ws" | "connecting" | "offline-idb";

export interface EdgePersistenceAdapter {
  load(): Promise<Uint8Array | null>;
  save(framesBytes: Uint8Array): Promise<void>;
}

export interface EdgeSyncClientOptions {
  readonly endpointUrl?: string;
  readonly shard?: string;
  readonly clientId?: number;
  readonly seed?: bigint;
  readonly baseReconnectMs?: number;
  readonly maxReconnectMs?: number;
  readonly persistence?: EdgePersistenceAdapter | null;
  readonly now?: () => number;
  readonly onHeapMerged?: (crdt: EpigraphyHeapCrdt) => void;
  readonly onCursorsUpdated?: (cursors: readonly RemoteCursor[]) => void;
  readonly onModeChanged?: (mode: EdgeSyncMode) => void;
}

const IDB_NAME = "tianyuan_edge_heap_v1";
const IDB_STORE = "crdt_snapshot";
const IDB_KEY = "epigraphy_0x6000";

function createIndexedDbAdapter(): EdgePersistenceAdapter | null {
  if (typeof indexedDB === "undefined") return null;
  const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) {
        reject(err);
      }
    });

  return {
    async load() {
      try {
        const db = await openDb();
        return await new Promise<Uint8Array | null>((resolve) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY);
          getReq.onsuccess = () => {
            const v = getReq.result;
            resolve(v instanceof Uint8Array ? v : null);
          };
          getReq.onerror = () => resolve(null);
        });
      } catch {
        return null;
      }
    },
    async save(framesBytes: Uint8Array) {
      try {
        const db = await openDb();
        await new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(framesBytes, IDB_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch {
        // Silent offline fallback
      }
    },
  };
}

/**
 * Edge Distributed Memory Sync Client:
 * - 16-byte compact binary WebSocket frames (zero JSON)
 * - Exponential backoff reconnect with deterministic `Pcg64` jitter
 * - 100% silent `IndexedDB` persistence fallback when offline or unconfigured
 */
export class EdgeSyncClient {
  public readonly clientId: number;
  public readonly crdt = new EpigraphyHeapCrdt();

  private readonly endpointUrl: string | undefined;
  private readonly shard: string;
  private readonly rng: Pcg64;
  private readonly baseReconnectMs: number;
  private readonly maxReconnectMs: number;
  private readonly persistence: EdgePersistenceAdapter | null;
  private readonly now: () => number;
  private readonly onHeapMerged: ((crdt: EpigraphyHeapCrdt) => void) | undefined;
  private readonly onCursorsUpdated: ((cursors: readonly RemoteCursor[]) => void) | undefined;
  private readonly onModeChanged: ((mode: EdgeSyncMode) => void) | undefined;

  private readonly remoteCursors = new Map<number, RemoteCursor>();
  private readonly pendingOutbound: EdgeFrame[] = [];
  private readonly txSingleScratch = new Uint8Array(EDGE_FRAME_BYTES);

  private ws: WebSocket | null = null;
  private mode: EdgeSyncMode = "offline-idb";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  public constructor(options: EdgeSyncClientOptions = {}) {
    this.rng = new Pcg64(options.seed ?? TIANYUAN_SEED ^ BigInt(Date.now() & 0xffffffff));
    this.clientId = (options.clientId ?? (this.rng.nextU32() & 0xffff)) || 1;
    this.endpointUrl = options.endpointUrl;
    this.shard = options.shard ?? "shard:0:0";
    this.baseReconnectMs = Math.max(100, options.baseReconnectMs ?? 500);
    this.maxReconnectMs = Math.max(this.baseReconnectMs, options.maxReconnectMs ?? 30_000);
    this.persistence =
      options.persistence !== undefined ? options.persistence : createIndexedDbAdapter();
    this.now = options.now ?? (() => Date.now());
    this.onHeapMerged = options.onHeapMerged;
    this.onCursorsUpdated = options.onCursorsUpdated;
    this.onModeChanged = options.onModeChanged;
  }

  public get currentMode(): EdgeSyncMode {
    return this.mode;
  }

  public get currentReconnectAttempt(): number {
    return this.reconnectAttempt;
  }

  public getRemoteCursors(): readonly RemoteCursor[] {
    const cutoff = this.now() - 10_000;
    for (const [id, c] of this.remoteCursors.entries()) {
      if (c.lastSeenMs < cutoff) this.remoteCursors.delete(id);
    }
    return Array.from(this.remoteCursors.values());
  }

  private setMode(next: EdgeSyncMode): void {
    if (this.mode !== next) {
      this.mode = next;
      this.onModeChanged?.(next);
    }
  }

  /** Compute deterministic Pcg64-jittered exponential backoff delay in ms. */
  public computeBackoffDelayMs(attempt: number): number {
    const exp = Math.min(this.maxReconnectMs, this.baseReconnectMs * Math.pow(2, attempt));
    const jitter = 0.75 + this.rng.nextF64() * 0.5;
    return Math.round(Math.min(this.maxReconnectMs, exp * jitter));
  }

  public async start(): Promise<void> {
    if (this.disposed) return;
    if (this.persistence !== null) {
      const saved = await this.persistence.load().catch(() => null);
      if (saved && saved.byteLength >= EDGE_FRAME_BYTES && saved.byteLength % EDGE_FRAME_BYTES === 0) {
        try {
          const frames = decodeEdgeFrameBatch(saved);
          let any = false;
          for (const f of frames) {
            if (this.crdt.applyFrame(f)) any = true;
          }
          if (any) this.onHeapMerged?.(this.crdt);
        } catch {
          // Corrupt local snapshot ignored silently
        }
      }
    }

    if (!this.endpointUrl || typeof WebSocket === "undefined") {
      this.setMode("offline-idb");
      return;
    }
    this.connect();
  }

  private connect(): void {
    if (this.disposed || !this.endpointUrl || typeof WebSocket === "undefined") {
      this.setMode("offline-idb");
      return;
    }
    this.setMode("connecting");
    try {
      const sep = this.endpointUrl.includes("?") ? "&" : "?";
      const url = `${this.endpointUrl}${sep}shard=${encodeURIComponent(this.shard)}`;
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      ws.addEventListener("open", () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.setMode("online-ws");
        this.flushPendingOutbound();
        this.sendSingleFrame({
          opcode: EdgeOpcode.SNAPSHOT_REQ,
          clientId: this.clientId,
          addrOrX: 0,
          valueOrY: 0,
          timestamp48: this.now(),
          seqOrFlags: 0,
        });
      });

      ws.addEventListener("message", (ev: MessageEvent<unknown>) => {
        if (ev.data instanceof ArrayBuffer) {
          this.handleIncomingBytes(new Uint8Array(ev.data));
        }
      });

      ws.addEventListener("error", () => {
        // Handled silently by close/backoff
      });

      ws.addEventListener("close", () => {
        if (this.ws === ws) this.ws = null;
        if (!this.disposed) {
          this.setMode("offline-idb");
          this.scheduleReconnect();
        }
      });
    } catch {
      this.ws = null;
      this.setMode("offline-idb");
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null || !this.endpointUrl) return;
    const delayMs = this.computeBackoffDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  public handleIncomingBytes(bytes: Uint8Array): void {
    if (bytes.byteLength < EDGE_FRAME_BYTES || bytes.byteLength % EDGE_FRAME_BYTES !== 0) {
      return;
    }
    let heapChanged = false;
    let cursorsChanged = false;
    const frames = decodeEdgeFrameBatch(bytes);
    for (const f of frames) {
      if (f.opcode === EdgeOpcode.CURSOR_PRESENCE) {
        if (f.clientId !== this.clientId) {
          this.remoteCursors.set(f.clientId, {
            clientId: f.clientId,
            x: f.addrOrX,
            y: f.valueOrY,
            lastSeenMs: this.now(),
          });
          cursorsChanged = true;
        }
      } else if (
        f.opcode === EdgeOpcode.MEM_WRITE_WORD ||
        f.opcode === EdgeOpcode.MEM_WRITE_BYTE ||
        f.opcode === EdgeOpcode.WEAR_DELTA
      ) {
        if (this.crdt.applyFrame(f)) {
          heapChanged = true;
        }
      }
    }
    if (heapChanged) {
      this.schedulePersist();
      this.onHeapMerged?.(this.crdt);
    }
    if (cursorsChanged) {
      this.onCursorsUpdated?.(this.getRemoteCursors());
    }
  }

  public publishCursor(cellX: number, cellY: number): void {
    this.sendSingleFrame({
      opcode: EdgeOpcode.CURSOR_PRESENCE,
      clientId: this.clientId,
      addrOrX: Math.max(0, Math.min(255, cellX | 0)),
      valueOrY: Math.max(0, Math.min(127, cellY | 0)),
      timestamp48: this.now(),
      seqOrFlags: 0,
    });
  }

  public writeWord(wordAddr: number, value: number): EdgeFrame | null {
    const frame = this.crdt.writeLocalWord(wordAddr, value, this.clientId, this.now());
    if (frame !== null) {
      this.enqueueOrSend(frame);
      this.schedulePersist();
    }
    return frame;
  }

  public writeHeapWords(startAddr: number, words: Uint16Array): void {
    const batch: EdgeFrame[] = [];
    const ts = this.now();
    for (let i = 0; i < words.length; i += 1) {
      const addr = startAddr + i;
      if (addr < CRDT_HEAP_START || addr >= CRDT_HEAP_START + CRDT_HEAP_WORDS) break;
      const frame = this.crdt.writeLocalWord(addr, words[i] ?? 0, this.clientId, ts);
      if (frame !== null) batch.push(frame);
    }
    if (batch.length > 0) {
      if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(encodeEdgeFrameBatch(batch));
      } else {
        this.pendingOutbound.push(...batch);
      }
      this.schedulePersist();
    }
  }

  public incrementWear(wordAddr: number, deltaU16 = 2048): EdgeFrame | null {
    const frame = this.crdt.incrementLocalWear(wordAddr, deltaU16, this.clientId, this.now());
    if (frame !== null) {
      this.enqueueOrSend(frame);
      this.schedulePersist();
    }
    return frame;
  }

  private enqueueOrSend(frame: EdgeFrame): void {
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.sendSingleFrame(frame);
    } else if (this.pendingOutbound.length < CRDT_HEAP_BYTES) {
      this.pendingOutbound.push(frame);
    }
  }

  private sendSingleFrame(frame: EdgeFrame): void {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    encodeEdgeFrame(frame, this.txSingleScratch, 0);
    this.ws.send(this.txSingleScratch);
  }

  private flushPendingOutbound(): void {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN || this.pendingOutbound.length === 0) {
      return;
    }
    const batch = this.pendingOutbound.splice(0, this.pendingOutbound.length);
    this.ws.send(encodeEdgeFrameBatch(batch));
  }

  private schedulePersist(): void {
    if (this.persistence === null || this.persistTimer !== null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersistence();
    }, 120);
  }

  public async flushPersistence(): Promise<void> {
    if (this.persistence === null) return;
    const frames = this.crdt.exportStateFrames();
    if (frames.length > 0) {
      await this.persistence.save(encodeEdgeFrameBatch(frames));
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.ws !== null) {
      this.ws.close();
      this.ws = null;
    }
  }
}
