import {
  BULLY_HEARTBEAT_MS,
  BULLY_PEER_TIMEOUT_MS,
  CAVITY_PROXIMITY_PX,
  FDTD_EDGE_BOTTOM,
  FDTD_EDGE_LEFT,
  FDTD_EDGE_MAX_LEN,
  FDTD_EDGE_RIGHT,
  FDTD_EDGE_TOP,
  FDTD_GRID_HEIGHT,
  FDTD_GRID_WIDTH,
  MULTI_WINDOW_CHANNEL,
  MULTI_WINDOW_STORAGE_KEY,
  Pcg64,
  TIANYUAN_SEED,
} from "@tianyuan/shared-abi";

export interface GlobalRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type CavityEdgeName = "left" | "right" | "top" | "bottom";

export interface EdgeAdjacency {
  readonly peerId: string;
  readonly myEdge: CavityEdgeName;
  readonly peerEdge: CavityEdgeName;
  readonly myEdgeBit: number;
  readonly peerEdgeBit: number;
  readonly gapPx: number;
  readonly overlapCells: number;
  readonly offsetCells: number;
}

export interface WindowGeometryLike {
  readonly screenX: number;
  readonly screenY: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly outerWidth: number;
  readonly outerHeight: number;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (ev: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "message", listener: (ev: MessageEvent<unknown>) => void): void;
  close(): void;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface PeerDescriptor {
  readonly peerId: string;
  readonly rect: GlobalRect;
  readonly lastSeenMs: number;
  readonly isLeader: boolean;
}

export type CavityMessage =
  | {
      readonly kind: "HEARTBEAT";
      readonly peerId: string;
      readonly rect: GlobalRect;
      readonly leaderId: string | null;
      readonly ts: number;
    }
  | {
      readonly kind: "ELECTION";
      readonly fromId: string;
      readonly ts: number;
    }
  | {
      readonly kind: "ANSWER";
      readonly fromId: string;
      readonly toId: string;
      readonly ts: number;
    }
  | {
      readonly kind: "COORDINATOR";
      readonly leaderId: string;
      readonly ts: number;
    }
  | {
      readonly kind: "BYE";
      readonly peerId: string;
    }
  | {
      readonly kind: "FDTD_STRIP";
      readonly fromId: string;
      readonly toId: string;
      readonly srcEdge: CavityEdgeName;
      readonly dstEdge: CavityEdgeName;
      readonly gapPx: number;
      readonly offsetCells: number;
      readonly stepIndex: number;
      readonly buffer: ArrayBuffer;
    }
  | {
      readonly kind: "RC_BORDER";
      readonly fromId: string;
      readonly toId: string;
      readonly dstEdge: CavityEdgeName;
      readonly packed: ArrayBuffer;
    }
  | {
      readonly kind: "VM_SYNC";
      readonly leaderId: string;
      readonly baseAddr: number;
      readonly words: ArrayBuffer;
    };

export interface MultiWindowCavityOptions {
  readonly peerId?: string;
  readonly seed?: bigint;
  readonly channel?: BroadcastChannelLike;
  readonly storage?: StorageLike | null;
  readonly getWindowGeometry?: () => WindowGeometryLike;
  readonly now?: () => number;
  readonly maxGapPx?: number;
  readonly onAdjacencyChanged?: (neighbors: readonly EdgeAdjacency[]) => void;
  readonly onLeaderChanged?: (leaderId: string, isSelfLeader: boolean) => void;
  readonly onFdtdStrip?: (
    adj: EdgeAdjacency,
    pressure: Float32Array,
    normalVelocity: Float32Array,
    stepIndex: number,
  ) => void;
  readonly onOpticsBorder?: (edge: CavityEdgeName, packed: Uint32Array) => void;
  readonly onVmSync?: (baseAddr: number, words: Uint16Array, leaderId: string) => void;
}

export function edgeNameToBit(edge: CavityEdgeName): number {
  if (edge === "left") return FDTD_EDGE_LEFT;
  if (edge === "right") return FDTD_EDGE_RIGHT;
  if (edge === "top") return FDTD_EDGE_TOP;
  return FDTD_EDGE_BOTTOM;
}

/**
 * Compute OS-desktop absolute content rectangle by subtracting browser top chrome
 * (`outerHeight - innerHeight`) and side window borders.
 */
export function computeGlobalRect(win: WindowGeometryLike): GlobalRect {
  const topChrome = Math.max(0, win.outerHeight - win.innerHeight);
  const sideChrome = Math.max(0, Math.round((win.outerWidth - win.innerWidth) * 0.5));
  return {
    x: Math.round(win.screenX + sideChrome),
    y: Math.round(win.screenY + topChrome),
    width: Math.max(1, Math.round(win.innerWidth)),
    height: Math.max(1, Math.round(win.innerHeight)),
  };
}

/**
 * Determine if two windows are juxtaposed within `maxGapPx` (< 120 px) along any
 * cardinal edge with positive perpendicular overlap.
 */
export function computeEdgeAdjacency(
  selfRect: GlobalRect,
  peerId: string,
  peerRect: GlobalRect,
  maxGapPx = CAVITY_PROXIMITY_PX,
): EdgeAdjacency | null {
  const selfRight = selfRect.x + selfRect.width;
  const selfBottom = selfRect.y + selfRect.height;
  const peerRight = peerRect.x + peerRect.width;
  const peerBottom = peerRect.y + peerRect.height;

  const yOverlapStart = Math.max(selfRect.y, peerRect.y);
  const yOverlapEnd = Math.min(selfBottom, peerBottom);
  const yOverlap = yOverlapEnd - yOverlapStart;

  const xOverlapStart = Math.max(selfRect.x, peerRect.x);
  const xOverlapEnd = Math.min(selfRight, peerRight);
  const xOverlap = xOverlapEnd - xOverlapStart;

  // Peer on the right of self (self.right <-> peer.left)
  const rightGap = peerRect.x - selfRight;
  if (yOverlap > 0 && rightGap >= -16 && rightGap < maxGapPx) {
    const overlapCells = Math.max(1, Math.round((yOverlap / selfRect.height) * FDTD_GRID_HEIGHT));
    const offsetCells = Math.round(((peerRect.y - selfRect.y) / selfRect.height) * FDTD_GRID_HEIGHT);
    return {
      peerId,
      myEdge: "right",
      peerEdge: "left",
      myEdgeBit: FDTD_EDGE_RIGHT,
      peerEdgeBit: FDTD_EDGE_LEFT,
      gapPx: Math.max(0, rightGap),
      overlapCells,
      offsetCells,
    };
  }

  // Peer on the left of self (self.left <-> peer.right)
  const leftGap = selfRect.x - peerRight;
  if (yOverlap > 0 && leftGap >= -16 && leftGap < maxGapPx) {
    const overlapCells = Math.max(1, Math.round((yOverlap / selfRect.height) * FDTD_GRID_HEIGHT));
    const offsetCells = Math.round(((peerRect.y - selfRect.y) / selfRect.height) * FDTD_GRID_HEIGHT);
    return {
      peerId,
      myEdge: "left",
      peerEdge: "right",
      myEdgeBit: FDTD_EDGE_LEFT,
      peerEdgeBit: FDTD_EDGE_RIGHT,
      gapPx: Math.max(0, leftGap),
      overlapCells,
      offsetCells,
    };
  }

  // Peer below self (self.bottom <-> peer.top)
  const bottomGap = peerRect.y - selfBottom;
  if (xOverlap > 0 && bottomGap >= -16 && bottomGap < maxGapPx) {
    const overlapCells = Math.max(1, Math.round((xOverlap / selfRect.width) * FDTD_GRID_WIDTH));
    const offsetCells = Math.round(((peerRect.x - selfRect.x) / selfRect.width) * FDTD_GRID_WIDTH);
    return {
      peerId,
      myEdge: "bottom",
      peerEdge: "top",
      myEdgeBit: FDTD_EDGE_BOTTOM,
      peerEdgeBit: FDTD_EDGE_TOP,
      gapPx: Math.max(0, bottomGap),
      overlapCells,
      offsetCells,
    };
  }

  // Peer above self (self.top <-> peer.bottom)
  const topGap = selfRect.y - peerBottom;
  if (xOverlap > 0 && topGap >= -16 && topGap < maxGapPx) {
    const overlapCells = Math.max(1, Math.round((xOverlap / selfRect.width) * FDTD_GRID_WIDTH));
    const offsetCells = Math.round(((peerRect.x - selfRect.x) / selfRect.width) * FDTD_GRID_WIDTH);
    return {
      peerId,
      myEdge: "top",
      peerEdge: "bottom",
      myEdgeBit: FDTD_EDGE_TOP,
      peerEdgeBit: FDTD_EDGE_BOTTOM,
      gapPx: Math.max(0, topGap),
      overlapCells,
      offsetCells,
    };
  }

  return null;
}

/**
 * Zero-allocation ring delay line modeling exact acoustic propagation delay
 * `delta_t = delta_x_gap / c` across the physical OS desktop gap between windows.
 */
export class AcousticGapDelayLine {
  private readonly capacity: number;
  private readonly stripLen: number;
  private readonly pRing: Float32Array;
  private readonly vnRing: Float32Array;
  private writeSlot = 0;

  public constructor(maxDelaySteps = 256, stripLen = FDTD_EDGE_MAX_LEN) {
    this.capacity = Math.max(8, maxDelaySteps);
    this.stripLen = stripLen;
    this.pRing = new Float32Array(this.capacity * stripLen);
    this.vnRing = new Float32Array(this.capacity * stripLen);
  }

  public push(pressure: Float32Array, normalVel: Float32Array): void {
    const base = this.writeSlot * this.stripLen;
    const len = Math.min(this.stripLen, pressure.length, normalVel.length);
    for (let i = 0; i < len; i += 1) {
      this.pRing[base + i] = pressure[i] ?? 0;
      this.vnRing[base + i] = normalVel[i] ?? 0;
    }
    this.writeSlot = (this.writeSlot + 1) % this.capacity;
  }

  /** Sample delayed strip with linear interpolation for fractional FDTD step delays. */
  public readDelayed(
    delaySteps: number,
    outPressure: Float32Array,
    outNormalVel: Float32Array,
    len: number,
  ): void {
    const clampedDelay = Math.max(0, Math.min(this.capacity - 2, delaySteps));
    const d0 = Math.floor(clampedDelay);
    const d1 = d0 + 1;
    const frac = clampedDelay - d0;
    const latest = (this.writeSlot - 1 + this.capacity) % this.capacity;
    const slot0 = (latest - d0 + this.capacity) % this.capacity;
    const slot1 = (latest - d1 + this.capacity) % this.capacity;
    const base0 = slot0 * this.stripLen;
    const base1 = slot1 * this.stripLen;
    const count = Math.min(len, this.stripLen, outPressure.length, outNormalVel.length);

    for (let i = 0; i < count; i += 1) {
      const p0 = this.pRing[base0 + i] ?? 0;
      const p1 = this.pRing[base1 + i] ?? 0;
      const v0 = this.vnRing[base0 + i] ?? 0;
      const v1 = this.vnRing[base1 + i] ?? 0;
      outPressure[i] = p0 + (p1 - p0) * frac;
      outNormalVel[i] = v0 + (v1 - v0) * frac;
    }
  }
}

function defaultWindowGeometry(): WindowGeometryLike {
  if (typeof window === "undefined") {
    return {
      screenX: 0,
      screenY: 0,
      innerWidth: 1280,
      innerHeight: 720,
      outerWidth: 1280,
      outerHeight: 792,
    };
  }
  return {
    screenX: window.screenX ?? 0,
    screenY: window.screenY ?? 0,
    innerWidth: window.innerWidth || 1280,
    innerHeight: window.innerHeight || 720,
    outerWidth: window.outerWidth || window.innerWidth || 1280,
    outerHeight: window.outerHeight || window.innerHeight || 720,
  };
}

/**
 * Multi-Window Continuous Physical, Optical & Acoustic Cavity Engine:
 * - `BroadcastChannel('tianyuan_cavity_v1')` + `localStorage` 100ms heartbeat Bully election
 * - OS desktop `GlobalRect` tracking & <120px edge adjacency
 * - Real-time FDTD boundary `(p, v_n)` transmission, Radiance Cascades edge irradiance,
 *   and `TIANYUAN-16` shared memory synchronization.
 */
export class MultiWindowCavity {
  public readonly peerId: string;

  private readonly channel: BroadcastChannelLike | null;
  private readonly ownsChannel: boolean;
  private readonly storage: StorageLike | null;
  private readonly getWindowGeometry: () => WindowGeometryLike;
  private readonly now: () => number;
  private readonly maxGapPx: number;
  private readonly onAdjacencyChanged: ((neighbors: readonly EdgeAdjacency[]) => void) | undefined;
  private readonly onLeaderChanged:
    | ((leaderId: string, isSelfLeader: boolean) => void)
    | undefined;
  private readonly onFdtdStrip:
    | ((
        adj: EdgeAdjacency,
        pressure: Float32Array,
        normalVelocity: Float32Array,
        stepIndex: number,
      ) => void)
    | undefined;
  private readonly onOpticsBorder:
    | ((edge: CavityEdgeName, packed: Uint32Array) => void)
    | undefined;
  private readonly onVmSync:
    | ((baseAddr: number, words: Uint16Array, leaderId: string) => void)
    | undefined;

  private readonly peers = new Map<string, PeerDescriptor>();
  private currentRect: GlobalRect;
  private leaderId: string;
  private electionInProgress = false;
  private electionStartedMs = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private lastAdjacencySignature = "";

  // Pre-allocated zero-GC staging buffers
  private readonly stripBytes = new ArrayBuffer(FDTD_EDGE_MAX_LEN * 2 * 4);
  private readonly stripPView = new Float32Array(this.stripBytes, 0, FDTD_EDGE_MAX_LEN);
  private readonly stripVnView = new Float32Array(
    this.stripBytes,
    FDTD_EDGE_MAX_LEN * 4,
    FDTD_EDGE_MAX_LEN,
  );
  private readonly rxP = new Float32Array(FDTD_EDGE_MAX_LEN);
  private readonly rxVn = new Float32Array(FDTD_EDGE_MAX_LEN);

  private readonly onChannelMessage = (ev: MessageEvent<unknown>): void => {
    this.handleMessage(ev.data as CavityMessage);
  };

  private readonly onBeforeUnload = (): void => {
    this.stop();
  };

  public constructor(options: MultiWindowCavityOptions = {}) {
    const rng = new Pcg64(options.seed ?? TIANYUAN_SEED ^ BigInt(Date.now() & 0xffffffff));
    this.peerId =
      options.peerId ?? `ty-${rng.nextU32().toString(16).padStart(8, "0")}`;
    this.now = options.now ?? (() => Date.now());
    this.maxGapPx = options.maxGapPx ?? CAVITY_PROXIMITY_PX;
    this.getWindowGeometry = options.getWindowGeometry ?? defaultWindowGeometry;
    this.currentRect = computeGlobalRect(this.getWindowGeometry());
    this.leaderId = this.peerId;

    if (options.channel) {
      this.channel = options.channel;
      this.ownsChannel = false;
    } else if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(MULTI_WINDOW_CHANNEL);
      this.ownsChannel = true;
    } else {
      this.channel = null;
      this.ownsChannel = false;
    }

    if (options.storage !== undefined) {
      this.storage = options.storage;
    } else if (typeof localStorage !== "undefined") {
      this.storage = localStorage;
    } else {
      this.storage = null;
    }

    this.onAdjacencyChanged = options.onAdjacencyChanged;
    this.onLeaderChanged = options.onLeaderChanged;
    this.onFdtdStrip = options.onFdtdStrip;
    this.onOpticsBorder = options.onOpticsBorder;
    this.onVmSync = options.onVmSync;
  }

  public get rect(): GlobalRect {
    return this.currentRect;
  }

  public get currentLeaderId(): string {
    return this.leaderId;
  }

  public get isLeader(): boolean {
    return this.leaderId === this.peerId;
  }

  public getNeighbors(): readonly EdgeAdjacency[] {
    const result: EdgeAdjacency[] = [];
    for (const peer of this.peers.values()) {
      const adj = computeEdgeAdjacency(this.currentRect, peer.peerId, peer.rect, this.maxGapPx);
      if (adj !== null) {
        result.push(adj);
      }
    }
    return result;
  }

  public getCoupledEdgeMask(): number {
    let mask = 0;
    for (const adj of this.getNeighbors()) {
      mask |= adj.myEdgeBit;
    }
    return mask;
  }

  public start(installTimer = true): void {
    if (this.started) return;
    this.started = true;
    this.channel?.addEventListener("message", this.onChannelMessage);
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", this.onBeforeUnload);
    }
    this.tickHeartbeat();
    this.startBullyElection();
    if (installTimer) {
      this.heartbeatTimer = setInterval(() => {
        this.tickHeartbeat();
      }, BULLY_HEARTBEAT_MS);
    }
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.channel?.postMessage({ kind: "BYE", peerId: this.peerId } satisfies CavityMessage);
    this.channel?.removeEventListener("message", this.onChannelMessage);
    if (this.ownsChannel) {
      this.channel?.close();
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", this.onBeforeUnload);
    }
  }

  /** Run one 100ms heartbeat + Bully timeout + adjacency recomputation tick. */
  public tickHeartbeat(): void {
    const t = this.now();
    this.currentRect = computeGlobalRect(this.getWindowGeometry());

    // Prune timed-out peers
    let leaderAlive = this.leaderId === this.peerId;
    for (const [id, peer] of this.peers.entries()) {
      if (t - peer.lastSeenMs > BULLY_PEER_TIMEOUT_MS) {
        this.peers.delete(id);
      } else if (id === this.leaderId) {
        leaderAlive = true;
      }
    }

    // Complete Bully election if no higher peer answered within 150ms
    if (this.electionInProgress && t - this.electionStartedMs >= 150) {
      this.electionInProgress = false;
      this.announceCoordinator(this.peerId);
    }

    if (!leaderAlive && !this.electionInProgress) {
      this.startBullyElection();
    }

    this.channel?.postMessage({
      kind: "HEARTBEAT",
      peerId: this.peerId,
      rect: this.currentRect,
      leaderId: this.leaderId,
      ts: t,
    } satisfies CavityMessage);

    this.persistLocalRegistry(t);
    this.notifyAdjacencyIfChanged();
  }

  public startBullyElection(): void {
    const t = this.now();
    let higherExists = false;
    for (const id of this.peers.keys()) {
      if (id > this.peerId) {
        higherExists = true;
        break;
      }
    }
    if (!higherExists) {
      this.electionInProgress = false;
      this.announceCoordinator(this.peerId);
      return;
    }
    this.electionInProgress = true;
    this.electionStartedMs = t;
    this.channel?.postMessage({
      kind: "ELECTION",
      fromId: this.peerId,
      ts: t,
    } satisfies CavityMessage);
  }

  private announceCoordinator(newLeaderId: string): void {
    const changed = this.leaderId !== newLeaderId;
    this.leaderId = newLeaderId;
    this.channel?.postMessage({
      kind: "COORDINATOR",
      leaderId: newLeaderId,
      ts: this.now(),
    } satisfies CavityMessage);
    if (changed) {
      this.onLeaderChanged?.(newLeaderId, newLeaderId === this.peerId);
    }
  }

  /** Send FDTD boundary pressure & normal velocity strip to an adjacent window. */
  public sendFdtdStrip(
    adj: EdgeAdjacency,
    pressure: Float32Array,
    normalVelocity: Float32Array,
    stepIndex: number,
  ): void {
    if (this.channel === null) return;
    const len =
      adj.myEdge === "left" || adj.myEdge === "right" ? FDTD_GRID_HEIGHT : FDTD_GRID_WIDTH;
    const copyLen = Math.min(len, pressure.length, normalVelocity.length, FDTD_EDGE_MAX_LEN);
    for (let i = 0; i < copyLen; i += 1) {
      this.stripPView[i] = pressure[i] ?? 0;
      this.stripVnView[i] = normalVelocity[i] ?? 0;
    }
    const payload = this.stripBytes.slice(0);
    this.channel.postMessage({
      kind: "FDTD_STRIP",
      fromId: this.peerId,
      toId: adj.peerId,
      srcEdge: adj.myEdge,
      dstEdge: adj.peerEdge,
      gapPx: adj.gapPx,
      offsetCells: adj.offsetCells,
      stepIndex,
      buffer: payload,
    } satisfies CavityMessage);
  }

  /** Send 8-band Radiance Cascades border irradiance strip to an adjacent window. */
  public sendOpticsBorder(adj: EdgeAdjacency, packedU32: Uint32Array): void {
    if (this.channel === null || packedU32.byteLength === 0) return;
    const copy = packedU32.slice(0);
    this.channel.postMessage({
      kind: "RC_BORDER",
      fromId: this.peerId,
      toId: adj.peerId,
      dstEdge: adj.peerEdge,
      packed: copy.buffer,
    } satisfies CavityMessage);
  }

  /** Broadcast a `TIANYUAN-16` RAM slice from the Bully leader to all peer windows. */
  public broadcastVmSlice(baseAddr: number, words: Uint16Array): void {
    if (this.channel === null || !this.isLeader) return;
    const copy = words.slice(0);
    this.channel.postMessage({
      kind: "VM_SYNC",
      leaderId: this.peerId,
      baseAddr: baseAddr & 0x7fff,
      words: copy.buffer,
    } satisfies CavityMessage);
  }

  private handleMessage(msg: CavityMessage | null | undefined): void {
    if (!msg || typeof msg !== "object") return;
    const t = this.now();

    switch (msg.kind) {
      case "HEARTBEAT": {
        if (msg.peerId === this.peerId) return;
        this.peers.set(msg.peerId, {
          peerId: msg.peerId,
          rect: msg.rect,
          lastSeenMs: t,
          isLeader: msg.leaderId === msg.peerId,
        });
        if (msg.leaderId !== null && msg.leaderId > this.leaderId) {
          const changed = this.leaderId !== msg.leaderId;
          this.leaderId = msg.leaderId;
          this.electionInProgress = false;
          if (changed) {
            this.onLeaderChanged?.(this.leaderId, false);
          }
        } else if (msg.peerId > this.leaderId) {
          this.startBullyElection();
        }
        this.notifyAdjacencyIfChanged();
        break;
      }
      case "ELECTION": {
        if (msg.fromId === this.peerId) return;
        if (this.peerId > msg.fromId) {
          this.channel?.postMessage({
            kind: "ANSWER",
            fromId: this.peerId,
            toId: msg.fromId,
            ts: t,
          } satisfies CavityMessage);
          this.startBullyElection();
        }
        break;
      }
      case "ANSWER": {
        if (msg.toId === this.peerId && msg.fromId > this.peerId) {
          this.electionInProgress = false;
        }
        break;
      }
      case "COORDINATOR": {
        if (msg.leaderId !== this.leaderId) {
          this.leaderId = msg.leaderId;
          this.electionInProgress = false;
          this.onLeaderChanged?.(this.leaderId, this.leaderId === this.peerId);
        }
        break;
      }
      case "BYE": {
        if (this.peers.delete(msg.peerId)) {
          if (msg.peerId === this.leaderId) {
            this.startBullyElection();
          }
          this.notifyAdjacencyIfChanged();
        }
        break;
      }
      case "FDTD_STRIP": {
        if (msg.toId !== this.peerId) return;
        const peer = this.peers.get(msg.fromId);
        if (!peer) return;
        const adj = computeEdgeAdjacency(this.currentRect, peer.peerId, peer.rect, this.maxGapPx);
        if (adj === null || adj.myEdge !== msg.dstEdge) return;
        const srcP = new Float32Array(msg.buffer, 0, FDTD_EDGE_MAX_LEN);
        const srcVn = new Float32Array(msg.buffer, FDTD_EDGE_MAX_LEN * 4, FDTD_EDGE_MAX_LEN);
        this.rxP.set(srcP);
        this.rxVn.set(srcVn);
        this.onFdtdStrip?.(adj, this.rxP, this.rxVn, msg.stepIndex);
        break;
      }
      case "RC_BORDER": {
        if (msg.toId !== this.peerId) return;
        this.onOpticsBorder?.(msg.dstEdge, new Uint32Array(msg.packed));
        break;
      }
      case "VM_SYNC": {
        if (msg.leaderId === this.peerId) return;
        this.onVmSync?.(msg.baseAddr, new Uint16Array(msg.words), msg.leaderId);
        break;
      }
    }
  }

  private notifyAdjacencyIfChanged(): void {
    const neighbors = this.getNeighbors();
    const sig = neighbors
      .map((n) => `${n.peerId}:${n.myEdge}:${n.gapPx}:${n.offsetCells}`)
      .sort()
      .join("|");
    if (sig !== this.lastAdjacencySignature) {
      this.lastAdjacencySignature = sig;
      this.onAdjacencyChanged?.(neighbors);
    }
  }

  private persistLocalRegistry(nowMs: number): void {
    if (this.storage === null) return;
    try {
      const raw = this.storage.getItem(MULTI_WINDOW_STORAGE_KEY);
      const map: Record<string, PeerDescriptor> = raw ? (JSON.parse(raw) as Record<string, PeerDescriptor>) : {};
      map[this.peerId] = {
        peerId: this.peerId,
        rect: this.currentRect,
        lastSeenMs: nowMs,
        isLeader: this.isLeader,
      };
      for (const [k, v] of Object.entries(map)) {
        if (nowMs - v.lastSeenMs > BULLY_PEER_TIMEOUT_MS * 2) {
          delete map[k];
        }
      }
      this.storage.setItem(MULTI_WINDOW_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota or sandbox restrictions.
    }
  }
}
