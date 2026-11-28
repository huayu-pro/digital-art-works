/* tslint:disable */
/* eslint-disable */

export class CosmicClockHandle {
    free(): void;
    [Symbol.dispose](): void;
    advanceDays(delta_days: number): number;
    binIndicesU32(): Uint32Array;
    binMetaU32(): Uint32Array;
    drainIntercalaryDrift(): number;
    constructor(jd_ut: number, observer_lat_deg: number, observer_lon_deg: number);
    rebuildStarField(): void;
    restoreState(jd_ut: number, total_intercalary_drift: number): void;
    setJdUt(jd_ut: number): void;
    snapshotJson(): string;
    starRecordsF32(): Float32Array;
    xiuRaRadF32(): Float32Array;
    readonly jdUt: number;
    readonly totalIntercalaryDrift: number;
}

export function datetimeToJd(year: number, month: number, day: number, hour: number, minute: number, second: number): number;

export function findCriticalImpactParameter(rs: number, r_obs: number): number;

export function findSolarTermJdUt(year: number, target_lon_deg: number): number;

export function ganzhiJson(jd_ut: number, tz_lon_deg: number): string;

export function hexagramSquareCircleRoundTrip(fuxi_code: number): number;

export function huangjiRoundTripYear(year: number): number;

/**
 * Evaluate a batch of impact parameters with the exact 64-step RK4 reference matching
 * `schwarzschild_lensing.wgsl` (`4` f32 values per probe: `[b, deflectionRad, minROverRs, status]`).
 */
export function integrateSchwarzschildBatch(impact_params: Float32Array | number[], rs: number, r_obs: number): Float32Array;

export function jdToDatetimeJson(jd_ut: number): string;

export function solarAltitudeDeg(jd_ut: number, lat_deg: number, lon_deg: number): number;

export function solarApparentLongitudeDeg(jd_ut: number): number;

export function solarTermIndex(lambda_deg: number): number;

export function solarTermName(lambda_deg: number): string;

export function starCatalogCount(): number;

export function starHorizontalJson(zh_name: string, jd_ut: number, lat_deg: number, lon_deg: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_cosmicclockhandle_free: (a: number, b: number) => void;
    readonly cosmicclockhandle_advanceDays: (a: number, b: number) => number;
    readonly cosmicclockhandle_binIndicesU32: (a: number) => [number, number];
    readonly cosmicclockhandle_binMetaU32: (a: number) => [number, number];
    readonly cosmicclockhandle_drainIntercalaryDrift: (a: number) => number;
    readonly cosmicclockhandle_jdUt: (a: number) => number;
    readonly cosmicclockhandle_new: (a: number, b: number, c: number) => number;
    readonly cosmicclockhandle_rebuildStarField: (a: number) => void;
    readonly cosmicclockhandle_restoreState: (a: number, b: number, c: number) => void;
    readonly cosmicclockhandle_setJdUt: (a: number, b: number) => void;
    readonly cosmicclockhandle_snapshotJson: (a: number) => [number, number];
    readonly cosmicclockhandle_starRecordsF32: (a: number) => [number, number];
    readonly cosmicclockhandle_totalIntercalaryDrift: (a: number) => number;
    readonly cosmicclockhandle_xiuRaRadF32: (a: number) => [number, number];
    readonly datetimeToJd: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly findCriticalImpactParameter: (a: number, b: number) => number;
    readonly findSolarTermJdUt: (a: number, b: number) => number;
    readonly ganzhiJson: (a: number, b: number) => [number, number];
    readonly hexagramSquareCircleRoundTrip: (a: number) => number;
    readonly huangjiRoundTripYear: (a: number) => number;
    readonly integrateSchwarzschildBatch: (a: number, b: number, c: number, d: number) => [number, number];
    readonly jdToDatetimeJson: (a: number) => [number, number];
    readonly solarAltitudeDeg: (a: number, b: number, c: number) => number;
    readonly solarApparentLongitudeDeg: (a: number) => number;
    readonly solarTermIndex: (a: number) => number;
    readonly solarTermName: (a: number) => [number, number];
    readonly starCatalogCount: () => number;
    readonly starHorizontalJson: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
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
