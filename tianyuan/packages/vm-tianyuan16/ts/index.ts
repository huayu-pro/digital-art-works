import init, {
  assembleSource,
  createBootVm,
  pcg64Words,
  sharedAbiSnapshot,
  xoshiroWords,
  TianyuanVmHandle,
} from "../pkg/vm_tianyuan16.js";

export {
  assembleSource,
  createBootVm,
  pcg64Words,
  sharedAbiSnapshot,
  xoshiroWords,
  TianyuanVmHandle,
};
export const VM_FULL_STATE_BYTES = 233_728;
export type TianyuanInitInput = Parameters<typeof init>[0];
export type TianyuanInitOutput = Awaited<ReturnType<typeof init>>;

export interface TianyuanMemoryViews {
  readonly ram: Uint16Array;
  readonly regs: Uint16Array;
  readonly heatmap: Uint32Array;
  readonly faults: Uint8Array;
  readonly stateScratch: Uint8Array;
  /** Host-only Round 12 extended MMIO bank (`0xF030..0xF04B`). */
  readonly extendedMmio: Uint16Array;
}

/** First logical address of the Round 12 extended MMIO bank. */
export const R12_EXT_MMIO_START = 0xf030;
/** Last logical address of the Round 12 extended MMIO bank. */
export const R12_EXT_MMIO_END = 0xf04b;

export function isR12ExtendedMmio(addr: number): boolean {
  return addr >= R12_EXT_MMIO_START && addr <= R12_EXT_MMIO_END;
}

/**
 * Thin browser/Node façade over the wasm-bindgen zero-copy owner. Typed views
 * are created on demand from the current WASM linear-memory buffer.
 */
export class Tianyuan16 {
  public readonly handle: TianyuanVmHandle;
  public readonly wasm: TianyuanInitOutput;
  private cachedBuffer: ArrayBuffer | null = null;
  private cachedViews: TianyuanMemoryViews | null = null;

  public constructor(handle: TianyuanVmHandle, wasm: TianyuanInitOutput) {
    this.handle = handle;
    this.wasm = wasm;
  }

  public views(): TianyuanMemoryViews {
    const buffer = this.wasm.memory.buffer;
    if (this.cachedViews !== null && this.cachedBuffer === buffer) {
      return this.cachedViews;
    }
    this.cachedBuffer = buffer;
    this.cachedViews = {
      ram: new Uint16Array(buffer, this.handle.ramPtr(), this.handle.wordLength()),
      regs: new Uint16Array(buffer, this.handle.regsPtr(), 16),
      heatmap: new Uint32Array(
        buffer,
        this.handle.heatmapPtr(),
        this.handle.wordLength(),
      ),
      faults: new Uint8Array(
        buffer,
        this.handle.faultPtr(),
        this.handle.wordLength(),
      ),
      stateScratch: new Uint8Array(
        buffer,
        this.handle.stateScratchPtr(),
        this.handle.stateScratchByteLength(),
      ),
      extendedMmio: new Uint16Array(
        buffer,
        this.handle.extendedMmioPtr(),
        this.handle.extendedMmioWordLength(),
      ),
    };
    return this.cachedViews;
  }

  public stepCycles(cycles: number): number {
    return this.handle.stepCycles(cycles);
  }

  public saveCheckpoint(slot: number): void {
    this.handle.saveCheckpoint(slot);
  }

  public rollbackCheckpoint(slot: number): void {
    this.handle.rollbackCheckpoint(slot);
  }

  public setHostInput(index: number, value: number): void {
    this.handle.setHostInput(index, value);
  }

  public patchWord(address: number, value: number): void {
    this.handle.patchWord(address & 0xffff, value & 0xffff);
  }

  public triggerIrq(vector: number, address: number, value: number): boolean {
    return this.handle.triggerIrq(vector & 0xff, address & 0x7fff, value & 0xffff);
  }

  public injectAsm(address: number, source: string): number {
    return this.handle.injectAsm(address, source);
  }

  public disassembleRange(address: number, count: number): string {
    return this.handle.disassembleRange(address, count);
  }

  public setPc(pc: number): void {
    this.handle.setPc(pc);
  }

  public setBreakpoint(address: number): void {
    this.handle.setBreakpoint(address & 0x7fff);
  }

  public clearBreakpoint(address: number): void {
    this.handle.clearBreakpoint(address & 0x7fff);
  }

  public toggleBreakpoint(address: number): boolean {
    return this.handle.toggleBreakpoint(address & 0x7fff);
  }

  public hasBreakpoint(address: number): boolean {
    return this.handle.hasBreakpoint(address & 0x7fff);
  }

  public clearAllBreakpoints(): void {
    this.handle.clearAllBreakpoints();
  }

  public breakpointHit(): number | null {
    const hit = this.handle.breakpointHit;
    return hit >= 0 ? hit : null;
  }

  public resumeFromBreakpoint(): void {
    this.handle.resumeFromBreakpoint();
  }

  public stepOne(): boolean {
    return this.handle.stepOne();
  }

  public triggerCrackleFault(address: number): void {
    this.handle.triggerCrackleFault(address & 0x7fff);
  }

  public reset(): void {
    this.handle.reset();
  }

  public readWord(address: number): number {
    if (isR12ExtendedMmio(address)) {
      const word = this.handle.readExtendedWord(address & 0xffff);
      return word >= 0 ? word : 0;
    }
    return this.views().ram[address & 0x7fff] ?? 0;
  }

  public ramHashHex(): string {
    return this.handle.ramHashHex();
  }

  public addIntercalaryDrift(delta: number): void {
    this.handle.addIntercalaryDrift(delta);
  }

  /** Zero-allocation capture of complete VM architectural state into `views().stateScratch`. */
  public captureStateZeroCopy(): Uint8Array {
    this.handle.captureStateToScratch();
    return this.views().stateScratch;
  }

  /** Zero-allocation restore from `src` (copied into `views().stateScratch`). */
  public restoreStateZeroCopy(src: Uint8Array): void {
    const scratch = this.views().stateScratch;
    scratch.set(src.subarray(0, scratch.byteLength));
    this.handle.restoreStateFromScratch();
  }

  public exportStateBytes(): Uint8Array {
    return this.handle.exportStateBytes();
  }

  public importStateBytes(bytes: Uint8Array): void {
    this.handle.importStateBytes(bytes);
  }
}

export async function instantiateTianyuan(
  input?: TianyuanInitInput,
): Promise<Tianyuan16> {
  const normalized =
    input instanceof Uint8Array || input instanceof ArrayBuffer
      ? { module_or_path: input }
      : input;
  const wasm = await init(normalized);
  return new Tianyuan16(createBootVm(), wasm);
}
