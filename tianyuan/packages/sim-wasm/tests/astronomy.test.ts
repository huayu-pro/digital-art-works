import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MMIO,
  MINIMUM_STAR_CATALOG_COUNT,
  SCHWARZSCHILD_CRITICAL_B_OVER_RS,
  TROPICAL_YEAR_DAYS,
} from "@tianyuan/shared-abi";
import { instantiateTianyuan } from "../../vm-tianyuan16/ts/index.ts";
import {
  CosmicClock,
  datetimeToJd,
  findCriticalImpactParameter,
  findSolarTermJdUt,
  ganzhiJson,
  hexagramSquareCircleRoundTrip,
  huangjiRoundTripYear,
  initSimWasm,
  jdToDatetimeJson,
  queryStarHorizontal,
  solarApparentLongitudeDeg,
  solarTermName,
  starCatalogCount,
} from "../ts/index.ts";

const SIM_WASM_BYTES = readFileSync(resolve(import.meta.dirname, "../pkg/sim_wasm_bg.wasm"));
const VM_WASM_BYTES = readFileSync(
  resolve(import.meta.dirname, "../../vm-tianyuan16/pkg/vm_tianyuan16_bg.wasm"),
);

describe("@tianyuan/sim-wasm astronomy, Huangji Jingshi & Schwarzschild WASM kernel", () => {
  it("verifies 2026-11-26 Beijing Xiaoxue, Betelgeuse Alt/Az, and -1200 Thuban precession", async () => {
    await initSimWasm(SIM_WASM_BYTES);

    expect(starCatalogCount()).toBeGreaterThanOrEqual(MINIMUM_STAR_CATALOG_COUNT);

    const jd2026 = datetimeToJd(2026, 11, 26, 12, 0, 0);
    const lambda = solarApparentLongitudeDeg(jd2026);
    expect(lambda).toBeGreaterThanOrEqual(240.0);
    expect(lambda).toBeLessThan(255.0);
    expect(solarTermName(lambda)).toBe("小雪");

    const xiaoxueJd = findSolarTermJdUt(2026, 240.0);
    const xiaoxueDt = JSON.parse(jdToDatetimeJson(xiaoxueJd)) as {
      year: number;
      month: number;
      day: number;
      hour: number;
      minute: number;
    };
    expect(xiaoxueDt.year).toBe(2026);
    expect(xiaoxueDt.month).toBe(11);
    expect(xiaoxueDt.day).toBe(22);

    // Betelgeuse (参宿四) from Beijing (39.9042N, 116.4074E)
    const betelgeuse = queryStarHorizontal("参宿四", jd2026, 39.9042, 116.4074);
    expect(Math.abs(betelgeuse.altDeg - 6.794)).toBeLessThan(0.5);
    expect(Math.abs(betelgeuse.azDeg - 86.006)).toBeLessThan(0.5);

    // Precession at -1200 (Shang Dynasty): Thuban (右枢) moves close to North Celestial Pole
    const jdMinus1200 = datetimeToJd(-1200, 6, 21, 12, 0, 0);
    const thubanM1200 = queryStarHorizontal("右枢", jdMinus1200, 39.9042, 116.4074);
    const polarisM1200 = queryStarHorizontal("勾陈一", jdMinus1200, 39.9042, 116.4074);
    expect(thubanM1200.decDeg).toBeGreaterThan(80.0);
    expect(thubanM1200.decDeg).toBeGreaterThan(polarisM1200.decDeg + 7.0);

    // Gan-Zhi & Shao Yong bijections
    const gz = JSON.parse(ganzhiJson(jd2026, 120.0)) as { year: string; day: string };
    expect(gz.year).toBe("丙午");
    expect(gz.day).toBe("甲辰");
    for (const year of [-1600, -1200, 1088, 1984, 2026, 3000]) {
      expect(huangjiRoundTripYear(year)).toBe(year);
    }
    for (let code = 0; code < 64; code++) {
      expect(hexagramSquareCircleRoundTrip(code)).toBe(code);
    }
  });

  it("feeds tropical-year intercalary residuals into live TIANYUAN-16 MMIO 0x200E..0x200F", async () => {
    await initSimWasm(SIM_WASM_BYTES);
    const vm = await instantiateTianyuan(VM_WASM_BYTES);
    const jd2026 = datetimeToJd(2026, 11, 26, 12, 0, 0);
    const clock = new CosmicClock(jd2026, 39.9042, 116.4074);

    const beforeReservoir = vm.handle.intercalaryReservoir;
    clock.advanceDays(TROPICAL_YEAR_DAYS * 10);
    const drift = clock.drainIntercalaryDrift();
    expect(drift).toBeGreaterThan(2.4);
    expect(drift).toBeLessThan(2.45);

    vm.addIntercalaryDrift(drift);
    expect(vm.handle.intercalaryReservoir).toBeCloseTo(beforeReservoir + drift, 8);
    const views = vm.views();
    const mmioLo = views.ram[MMIO.INTERCALARY_DRIFT_LO] ?? 0;
    const mmioHi = views.ram[MMIO.INTERCALARY_DRIFT_HI] ?? 0;
    const combinedQ16 = (((mmioHi & 0x7fff) << 16) | mmioLo) >>> 0;
    expect(combinedQ16 / 65536).toBeCloseTo(vm.handle.intercalaryReservoir, 3);

    const starBuffers = clock.exportGpuStarField();
    expect(starBuffers.starCount).toBeGreaterThanOrEqual(MINIMUM_STAR_CATALOG_COUNT);
    expect(starBuffers.xiuRaRadF32.length).toBe(28);
    clock.dispose();
  });

  it("verifies photon sphere critical impact parameter b_c within 1.5% of 3*sqrt(3)/2 * r_s", async () => {
    await initSimWasm(SIM_WASM_BYTES);
    const rs = 1.0;
    const rObs = 18.0;
    const bc = findCriticalImpactParameter(rs, rObs);
    const exact = SCHWARZSCHILD_CRITICAL_B_OVER_RS * rs;
    const relErr = Math.abs(bc - exact) / exact;
    expect(relErr).toBeLessThan(0.015);
  });
});
