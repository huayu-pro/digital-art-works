import {
  ADDRESS_MASK,
  MMIO,
  URL_BUS_THROTTLE_MS,
  encodeQ8_8Signed,
  isReadOnlyMmio,
} from "@tianyuan/shared-abi";

export interface UrlRegisterState {
  readonly pc: number;
  readonly scaleLog10: number;
  readonly asemicByte: number;
  readonly polarityBit: 0 | 1;
}

export interface IrqWriteDirective {
  readonly addr: number;
  readonly value: number;
  readonly vector: number;
}

export type ParsedHashDirective =
  | { readonly kind: "empty" }
  | { readonly kind: "irq"; readonly writes: readonly IrqWriteDirective[] }
  | { readonly kind: "register"; readonly state: Partial<UrlRegisterState> };

export interface UrlBusVmTarget {
  triggerIrq(vector: number, address: number, value: number): boolean;
  setPc?(pc: number): void;
}

export interface UrlHistoryAdapter {
  getHash(): string;
  replaceState(data: unknown, unused: string, url: string): void;
  addHashChangeListener(listener: () => void): () => void;
}

export interface UrlRegisterBusOptions {
  readonly vm: UrlBusVmTarget;
  readonly throttleMs?: number;
  readonly now?: () => number;
  readonly history?: UrlHistoryAdapter;
  readonly onIrqApplied?: (writes: readonly IrqWriteDirective[]) => void;
  readonly onRegisterStateApplied?: (state: Partial<UrlRegisterState>) => void;
}

function createBrowserHistoryAdapter(): UrlHistoryAdapter | null {
  if (typeof window === "undefined" || typeof window.location === "undefined") {
    return null;
  }
  return {
    getHash: () => window.location.hash ?? "",
    replaceState: (data, unused, url) => {
      window.history?.replaceState(data, unused, url);
    },
    addHashChangeListener: (listener) => {
      window.addEventListener("hashchange", listener);
      return () => window.removeEventListener("hashchange", listener);
    },
  };
}

export function formatRegisterHash(state: UrlRegisterState): string {
  const pcHex = (state.pc & ADDRESS_MASK).toString(16).toUpperCase().padStart(4, "0");
  const scaleStr = state.scaleLog10.toFixed(2);
  const aHex = (state.asemicByte & 0xff).toString(16).toUpperCase().padStart(2, "0");
  const iBit = state.polarityBit ? "1" : "0";
  return `#PC:${pcHex}|S:${scaleStr}|A:${aHex}|I:${iBit}`;
}

export function parseHashDirectives(rawHash: string): ParsedHashDirective {
  const trimmed = rawHash.trim();
  if (!trimmed || trimmed === "#") {
    return { kind: "empty" };
  }
  const body = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;

  if (body.toUpperCase().startsWith("IRQ:")) {
    const payload = body.slice(4);
    const segments = payload.split("|");
    const writes: IrqWriteDirective[] = [];
    for (const seg of segments) {
      const eqIdx = seg.indexOf("=");
      if (eqIdx <= 0) continue;
      const addrStr = seg.slice(0, eqIdx).trim();
      const valStr = seg.slice(eqIdx + 1).trim();
      const addr = Number.parseInt(addrStr.replace(/^0x/i, ""), 16);
      const value = Number.parseInt(valStr.replace(/^0x/i, ""), 16);
      if (Number.isFinite(addr) && Number.isFinite(value)) {
        const maskedAddr = addr & ADDRESS_MASK;
        writes.push({
          addr: maskedAddr,
          value: value & 0xffff,
          vector: maskedAddr & 0xff,
        });
      }
    }
    return writes.length > 0 ? { kind: "irq", writes } : { kind: "empty" };
  }

  const parsed: {
    pc?: number;
    scaleLog10?: number;
    asemicByte?: number;
    polarityBit?: 0 | 1;
  } = {};
  let anyField = false;
  for (const part of body.split("|")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim().toUpperCase();
    const val = part.slice(colon + 1).trim();
    if (key === "PC") {
      const pc = Number.parseInt(val.replace(/^0x/i, ""), 16);
      if (Number.isFinite(pc)) {
        parsed.pc = pc & ADDRESS_MASK;
        anyField = true;
      }
    } else if (key === "S") {
      const s = Number.parseFloat(val);
      if (Number.isFinite(s)) {
        parsed.scaleLog10 = Math.max(-6.0, Math.min(6.0, s));
        anyField = true;
      }
    } else if (key === "A") {
      const a = Number.parseInt(val.replace(/^0x/i, ""), 16);
      if (Number.isFinite(a)) {
        parsed.asemicByte = a & 0xff;
        anyField = true;
      }
    } else if (key === "I") {
      const i = Number.parseInt(val, 10);
      if (i === 0 || i === 1) {
        parsed.polarityBit = i;
        anyField = true;
      }
    }
  }
  return anyField ? { kind: "register", state: parsed } : { kind: "empty" };
}

/**
 * URL Address-Bar Register Bus & Hardware IRQ Controller.
 * Strictly throttles `history.replaceState` to >= 250ms, never calls `pushState`,
 * and parses `#IRQ:0x200D=FFFF` or register edits via `hashchange`.
 */
export class UrlRegisterBus {
  private readonly vm: UrlBusVmTarget;
  private readonly throttleMs: number;
  private readonly now: () => number;
  private readonly history: UrlHistoryAdapter | null;
  private readonly onIrqApplied: ((writes: readonly IrqWriteDirective[]) => void) | undefined;
  private readonly onRegisterStateApplied:
    | ((state: Partial<UrlRegisterState>) => void)
    | undefined;

  private lastSyncMs = -Infinity;
  private lastWrittenHash = "";
  private detachHashListener: (() => void) | null = null;
  private attached = false;

  public constructor(options: UrlRegisterBusOptions) {
    this.vm = options.vm;
    this.throttleMs = Math.max(250, options.throttleMs ?? URL_BUS_THROTTLE_MS);
    this.now = options.now ?? (() => performance.now());
    this.history = options.history ?? createBrowserHistoryAdapter();
    this.onIrqApplied = options.onIrqApplied;
    this.onRegisterStateApplied = options.onRegisterStateApplied;
  }

  public attach(applyInitialHash = true): void {
    if (this.attached || this.history === null) return;
    this.attached = true;
    this.detachHashListener = this.history.addHashChangeListener(() => {
      const current = this.history?.getHash() ?? "";
      if (current === this.lastWrittenHash) return;
      this.applyHash(current);
    });
    if (applyInitialHash) {
      const initial = this.history.getHash();
      if (initial.length > 1) {
        this.applyHash(initial);
      }
    }
  }

  public detach(): void {
    this.detachHashListener?.();
    this.detachHashListener = null;
    this.attached = false;
  }

  /**
   * Throttled register state sync via `history.replaceState` (never `pushState`).
   * Returns `true` if `replaceState` was invoked.
   */
  public syncState(state: UrlRegisterState, force = false): boolean {
    if (this.history === null) return false;
    const t = this.now();
    if (!force && t - this.lastSyncMs < this.throttleMs) {
      return false;
    }
    const nextHash = formatRegisterHash(state);
    if (nextHash === this.lastWrittenHash) {
      return false;
    }
    this.lastSyncMs = t;
    this.lastWrittenHash = nextHash;
    try {
      this.history.replaceState(null, "", nextHash);
      return true;
    } catch {
      // Silently ignore browser IPC rate-limit / security exceptions.
      return false;
    }
  }

  /** Parse and immediately execute an IRQ or register-override hash string. */
  public applyHash(rawHash: string): ParsedHashDirective {
    const parsed = parseHashDirectives(rawHash);
    if (parsed.kind === "irq") {
      const applied: IrqWriteDirective[] = [];
      for (const w of parsed.writes) {
        if (isReadOnlyMmio(w.addr)) continue;
        try {
          this.vm.triggerIrq(w.vector, w.addr, w.value);
          applied.push(w);
        } catch {
          // Fault-isolated: ignore illegal addresses safely.
        }
      }
      if (applied.length > 0) {
        this.onIrqApplied?.(applied);
      }
      return parsed;
    }

    if (parsed.kind === "register") {
      const st = parsed.state;
      const applied: IrqWriteDirective[] = [];
      if (st.pc !== undefined) {
        this.vm.setPc?.(st.pc);
      }
      if (st.scaleLog10 !== undefined) {
        const word = encodeQ8_8Signed(st.scaleLog10);
        this.vm.triggerIrq(MMIO.SCALE_LOG10 & 0xff, MMIO.SCALE_LOG10, word);
        applied.push({ addr: MMIO.SCALE_LOG10, value: word, vector: MMIO.SCALE_LOG10 & 0xff });
      }
      if (st.asemicByte !== undefined) {
        const word = ((st.asemicByte & 0xff) << 8) | (st.asemicByte & 0xff);
        this.vm.triggerIrq(MMIO.ASEMIC_ENTROPY & 0xff, MMIO.ASEMIC_ENTROPY, word);
        applied.push({
          addr: MMIO.ASEMIC_ENTROPY,
          value: word,
          vector: MMIO.ASEMIC_ENTROPY & 0xff,
        });
      }
      if (st.polarityBit !== undefined) {
        const word = st.polarityBit ? 0xffff : 0x0000;
        this.vm.triggerIrq(MMIO.POLARITY_INVERT & 0xff, MMIO.POLARITY_INVERT, word);
        applied.push({
          addr: MMIO.POLARITY_INVERT,
          value: word,
          vector: MMIO.POLARITY_INVERT & 0xff,
        });
      }
      if (applied.length > 0) {
        this.onIrqApplied?.(applied);
      }
      this.onRegisterStateApplied?.(st);
      return parsed;
    }

    return parsed;
  }
}
