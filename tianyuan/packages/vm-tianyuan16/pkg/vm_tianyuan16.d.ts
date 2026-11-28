/* tslint:disable */
/* eslint-disable */

/**
 * Boxed WASM owner. RAM, heatmap and fault views are borrowed directly
 * from this allocation; JavaScript must rebuild typed views if WASM
 * linear memory is ever allowed to grow (this build does not grow it).
 */
export class TianyuanVmHandle {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    addIntercalaryDrift(delta: number): void;
    captureStateToScratch(): number;
    clearAllBreakpoints(): void;
    clearBreakpoint(address: number): void;
    disassembleRange(address: number, count: number): string;
    exportStateBytes(): Uint8Array;
    /**
     * Pointer to the host-only Round 12 extended MMIO bank
     * (`0xF030..0xF04B`, 28 words). Not part of `views().ram`.
     */
    extendedMmioPtr(): number;
    extendedMmioWordLength(): number;
    faultInfoAddress(): number;
    faultInfoCode(): number;
    faultPtr(): number;
    hasBreakpoint(address: number): boolean;
    heatmapPtr(): number;
    importStateBytes(bytes: Uint8Array | number[]): void;
    injectAsm(address: number, source: string): number;
    loadBootKernel(): number;
    patchWord(address: number, value: number): void;
    ramHashHex(): string;
    ramPtr(): number;
    /**
     * Read a Round 12 extended register, or `-1` when out of window.
     */
    readExtendedWord(address: number): number;
    regsPtr(): number;
    reset(): void;
    restoreStateFromScratch(): void;
    resumeFromBreakpoint(): void;
    rollbackCheckpoint(slot: number): void;
    saveCheckpoint(slot: number): void;
    setBreakpoint(address: number): void;
    setHostInput(index: number, value: number): void;
    setPc(pc: number): void;
    stateScratchByteLength(): number;
    stateScratchPtr(): number;
    stepCycles(n: number): number;
    stepOne(): boolean;
    toggleBreakpoint(address: number): boolean;
    triggerCrackleFault(address: number): void;
    triggerIrq(vector: number, address: number, value: number): boolean;
    wordLength(): number;
    readonly breakpointCount: number;
    readonly breakpointHit: number;
    readonly cpsr: number;
    readonly cycles: bigint;
    readonly faultCells: number;
    readonly faulted: boolean;
    readonly halted: boolean;
    readonly intercalaryReservoir: number;
    readonly lastMeasureAddress: number;
    readonly lastMeasure: number;
    readonly measureEvents: bigint;
    readonly pc: number;
    readonly sp: number;
    readonly waveEvents: bigint;
}

export function assembleSource(source: string): Uint16Array;

export function createBlankVm(): TianyuanVmHandle;

export function createBootVm(): TianyuanVmHandle;

/**
 * Deterministic PCG64 cross-language vector source for Born-rule sampling parity.
 */
export function pcg64Words(seed: bigint, count: number): BigUint64Array;

/**
 * Rust-owned ABI snapshot consumed by the TypeScript runtime-layout test.
 * This is a cold-path serialization; VM execution never allocates it.
 */
export function sharedAbiSnapshot(): string;

/**
 * Deterministic cross-language vector source. The same SplitMix64 seed
 * expansion and generator transition are implemented in TypeScript.
 */
export function xoshiroWords(seed: bigint, count: number): BigUint64Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_tianyuanvmhandle_free: (a: number, b: number) => void;
    readonly assembleSource: (a: number, b: number) => [number, number, number, number];
    readonly createBlankVm: () => number;
    readonly createBootVm: () => [number, number, number];
    readonly pcg64Words: (a: bigint, b: number) => [number, number];
    readonly sharedAbiSnapshot: () => [number, number];
    readonly tianyuanvmhandle_addIntercalaryDrift: (a: number, b: number) => void;
    readonly tianyuanvmhandle_breakpointCount: (a: number) => number;
    readonly tianyuanvmhandle_breakpointHit: (a: number) => number;
    readonly tianyuanvmhandle_captureStateToScratch: (a: number) => [number, number, number];
    readonly tianyuanvmhandle_clearAllBreakpoints: (a: number) => void;
    readonly tianyuanvmhandle_clearBreakpoint: (a: number, b: number) => void;
    readonly tianyuanvmhandle_cpsr: (a: number) => number;
    readonly tianyuanvmhandle_cycles: (a: number) => bigint;
    readonly tianyuanvmhandle_disassembleRange: (a: number, b: number, c: number) => [number, number];
    readonly tianyuanvmhandle_exportStateBytes: (a: number) => [number, number, number, number];
    readonly tianyuanvmhandle_extendedMmioPtr: (a: number) => number;
    readonly tianyuanvmhandle_extendedMmioWordLength: (a: number) => number;
    readonly tianyuanvmhandle_faultCells: (a: number) => number;
    readonly tianyuanvmhandle_faultInfoAddress: (a: number) => number;
    readonly tianyuanvmhandle_faultInfoCode: (a: number) => number;
    readonly tianyuanvmhandle_faultPtr: (a: number) => number;
    readonly tianyuanvmhandle_faulted: (a: number) => number;
    readonly tianyuanvmhandle_halted: (a: number) => number;
    readonly tianyuanvmhandle_hasBreakpoint: (a: number, b: number) => number;
    readonly tianyuanvmhandle_heatmapPtr: (a: number) => number;
    readonly tianyuanvmhandle_importStateBytes: (a: number, b: number, c: number) => [number, number];
    readonly tianyuanvmhandle_injectAsm: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly tianyuanvmhandle_intercalaryReservoir: (a: number) => number;
    readonly tianyuanvmhandle_lastMeasure: (a: number) => number;
    readonly tianyuanvmhandle_lastMeasureAddress: (a: number) => number;
    readonly tianyuanvmhandle_loadBootKernel: (a: number) => [number, number, number];
    readonly tianyuanvmhandle_measureEvents: (a: number) => bigint;
    readonly tianyuanvmhandle_patchWord: (a: number, b: number, c: number) => [number, number];
    readonly tianyuanvmhandle_pc: (a: number) => number;
    readonly tianyuanvmhandle_ramHashHex: (a: number) => [number, number];
    readonly tianyuanvmhandle_ramPtr: (a: number) => number;
    readonly tianyuanvmhandle_readExtendedWord: (a: number, b: number) => number;
    readonly tianyuanvmhandle_regsPtr: (a: number) => number;
    readonly tianyuanvmhandle_reset: (a: number) => void;
    readonly tianyuanvmhandle_restoreStateFromScratch: (a: number) => [number, number];
    readonly tianyuanvmhandle_resumeFromBreakpoint: (a: number) => void;
    readonly tianyuanvmhandle_rollbackCheckpoint: (a: number, b: number) => [number, number];
    readonly tianyuanvmhandle_saveCheckpoint: (a: number, b: number) => [number, number];
    readonly tianyuanvmhandle_setBreakpoint: (a: number, b: number) => void;
    readonly tianyuanvmhandle_setHostInput: (a: number, b: number, c: number) => [number, number];
    readonly tianyuanvmhandle_setPc: (a: number, b: number) => void;
    readonly tianyuanvmhandle_sp: (a: number) => number;
    readonly tianyuanvmhandle_stateScratchByteLength: (a: number) => number;
    readonly tianyuanvmhandle_stateScratchPtr: (a: number) => number;
    readonly tianyuanvmhandle_stepCycles: (a: number, b: number) => number;
    readonly tianyuanvmhandle_stepOne: (a: number) => number;
    readonly tianyuanvmhandle_toggleBreakpoint: (a: number, b: number) => number;
    readonly tianyuanvmhandle_triggerCrackleFault: (a: number, b: number) => void;
    readonly tianyuanvmhandle_triggerIrq: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly tianyuanvmhandle_waveEvents: (a: number) => bigint;
    readonly tianyuanvmhandle_wordLength: (a: number) => number;
    readonly xoshiroWords: (a: bigint, b: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
