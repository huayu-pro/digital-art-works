import init, {
  CosmicClockHandle,
  datetimeToJd,
  findCriticalImpactParameter,
  findSolarTermJdUt,
  ganzhiJson,
  hexagramSquareCircleRoundTrip,
  huangjiRoundTripYear,
  integrateSchwarzschildBatch,
  jdToDatetimeJson,
  solarAltitudeDeg,
  solarApparentLongitudeDeg,
  solarTermIndex,
  solarTermName,
  starCatalogCount,
  starHorizontalJson,
} from "../pkg/sim_wasm.js";

export {
  CosmicClockHandle,
  datetimeToJd,
  findCriticalImpactParameter,
  findSolarTermJdUt,
  ganzhiJson,
  hexagramSquareCircleRoundTrip,
  huangjiRoundTripYear,
  integrateSchwarzschildBatch,
  jdToDatetimeJson,
  solarAltitudeDeg,
  solarApparentLongitudeDeg,
  solarTermIndex,
  solarTermName,
  starCatalogCount,
  starHorizontalJson,
};

export type SimWasmInitInput = Parameters<typeof init>[0];
export type SimWasmInitOutput = Awaited<ReturnType<typeof init>>;

export interface StarHorizontalResult {
  readonly zhName: string;
  readonly bayer: string;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly altDeg: number;
  readonly azDeg: number;
}

export interface CosmicSnapshot {
  readonly jdUt: number;
  readonly jdTt: number;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly solarLongitudeDeg: number;
  readonly solarAltitudeDeg: number;
  readonly solarTermIndex: number;
  readonly solarTermName: string;
  readonly lstRad: number;
  readonly obliquityRad: number;
  readonly huangji: {
    readonly yuan: number;
    readonly hui: number;
    readonly huiBranch: string;
    readonly yun: number;
    readonly shi: number;
    readonly nian: number;
    readonly yunHex: string;
    readonly shiHex: string;
    readonly nianHex: string;
  };
  readonly ganzhi: {
    readonly year: string;
    readonly month: string;
    readonly day: string;
    readonly shichen: string;
  };
  readonly intercalaryDriftTotal: number;
}

export interface GpuStarFieldBuffers {
  readonly starsF32: Float32Array;
  readonly binMetaU32: Uint32Array;
  readonly binIndicesU32: Uint32Array;
  readonly xiuRaRadF32: Float32Array;
  readonly starCount: number;
}

let cachedInit: Promise<SimWasmInitOutput> | null = null;

export async function initSimWasm(input?: SimWasmInitInput): Promise<SimWasmInitOutput> {
  if (input !== undefined) {
    const normalized =
      input instanceof Uint8Array || input instanceof ArrayBuffer
        ? { module_or_path: input }
        : input;
    return init(normalized);
  }
  if (cachedInit === null) {
    cachedInit = init();
  }
  return cachedInit;
}

export class CosmicClock {
  public readonly handle: CosmicClockHandle;

  public constructor(jdUt: number, observerLatDeg = 39.9042, observerLonDeg = 116.4074) {
    this.handle = new CosmicClockHandle(jdUt, observerLatDeg, observerLonDeg);
  }

  public advanceDays(deltaDays: number): number {
    return this.handle.advanceDays(deltaDays);
  }

  public drainIntercalaryDrift(): number {
    return this.handle.drainIntercalaryDrift();
  }

  public setJdUt(jdUt: number): void {
    this.handle.setJdUt(jdUt);
  }

  public restoreState(jdUt: number, totalIntercalaryDrift: number): void {
    this.handle.restoreState(jdUt, totalIntercalaryDrift);
  }

  public snapshot(): CosmicSnapshot {
    return JSON.parse(this.handle.snapshotJson()) as CosmicSnapshot;
  }

  public exportGpuStarField(): GpuStarFieldBuffers {
    const starsF32 = this.handle.starRecordsF32();
    return {
      starsF32,
      binMetaU32: this.handle.binMetaU32(),
      binIndicesU32: this.handle.binIndicesU32(),
      xiuRaRadF32: this.handle.xiuRaRadF32(),
      starCount: Math.floor(starsF32.length / 8),
    };
  }

  public dispose(): void {
    this.handle.free();
  }
}

export function queryStarHorizontal(
  zhName: string,
  jdUt: number,
  latDeg: number,
  lonDeg: number,
): StarHorizontalResult {
  return JSON.parse(starHorizontalJson(zhName, jdUt, latDeg, lonDeg)) as StarHorizontalResult;
}
