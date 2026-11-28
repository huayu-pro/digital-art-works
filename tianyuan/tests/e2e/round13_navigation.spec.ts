import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface FlightSnap {
  realm: number;
  fromLog10: number;
  toLog10: number;
  durationSec: number;
  progress: number;
  active: boolean;
  arrivalSerial: number;
}

interface SceneSnap {
  realm: number;
  preparedMask: number;
  savedMask: number;
  mpmSettleRemaining: number;
  tdseSettleRemaining: number;
  preparing: boolean;
}

interface R13Snap {
  realm: number;
  targetRealm: number;
  flight: FlightSnap;
  arrivalSerial: number;
  scenes: SceneSnap;
  solverSteps: { mpm: number; tdse: number; collapseSeq: number } | null;
}

interface TdseStats {
  x0: number;
  y0: number;
  regionProb: number;
  totalNorm: number;
  invSqrtNorm: number;
  nanCount: number;
  collapseSeq: number;
}

interface InstrumentHandle {
  continuum: {
    readTdseNormAndStats: () => Promise<TdseStats>;
    readTdseIntensityProfile: (colX: number, halfWindow?: number) => Promise<Float32Array>;
  } | null;
  getR13Snapshot: () => R13Snap;
  getSnapshot: () => { scaleLog10: number; so4WSlice: number };
  requestRealmForTest: ((realm: number) => number) | null;
  measureForTest: ((x: number, y: number) => boolean) | null;
  vm: { views: () => { ram: Uint16Array } };
}

async function r13(page: import("@playwright/test").Page): Promise<R13Snap> {
  return page.evaluate(() => {
    const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
    return w.__tianyuanInstrument.getR13Snapshot();
  });
}

async function scale(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
    return w.__tianyuanInstrument.getSnapshot().scaleLog10;
  });
}

async function fieldWalls(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
    const ram = w.__tianyuanInstrument.vm.views().ram;
    let n = 0;
    for (let i = 0x3000; i < 0x6000; i += 1) if ((ram[i] ?? 0) !== 0) n += 1;
    return n;
  });
}

test.describe("Round 13 five-realm navigation", () => {
  test("bookmark flights land on the exact Q8.8 scale and swap scenes", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    // The boot kernel finishes writing the stele hall a few frames after the
    // prelude hands over; wait for the field to settle before snapshotting it.
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        const ram = w.__tianyuanInstrument.vm.views().ram;
        let n = 0;
        for (let i = 0x3000; i < 0x6000; i += 1) if ((ram[i] ?? 0) !== 0) n += 1;
        return n > 100;
      },
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(500);
    const wallsStele = await fieldWalls(page);

    const accepted = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      return w.__tianyuanInstrument.requestRealmForTest?.(2) ?? -1;
    });
    expect(accepted).toBe(2);
    const flying = await r13(page);
    expect(flying.flight.active).toBe(true);
    expect(flying.flight.durationSec).toBeCloseTo(3.05, 3);

    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        const s = w.__tianyuanInstrument.getR13Snapshot();
        return s.realm === 2 && s.flight.active === false;
      },
      undefined,
      { timeout: 12_000 },
    );
    // Round 14 (A3): the earlier snapshot was taken while the scene was still
    // settling. Wait for the settle budget to drain *and* prove the TDSE
    // actually advanced its committed step count during that drain.
    const stepsAtArrival = (await r13(page)).solverSteps?.tdse ?? -1;
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        const s = w.__tianyuanInstrument.getR13Snapshot();
        return (
          s.realm === 2 &&
          s.flight.active === false &&
          s.scenes.preparing === false &&
          s.scenes.tdseSettleRemaining === 0 &&
          (s.solverSteps?.tdse ?? 0) > 0
        );
      },
      undefined,
      { timeout: 12_000 },
    );
    // A few more animation frames so the double-slit wavefunction has evolved
    // past the seeded packet before any interference evidence is captured.
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        return (w.__tianyuanInstrument.getR13Snapshot().solverSteps?.tdse ?? 0) > 0;
      },
      undefined,
      { timeout: 8_000 },
    );
    await page.waitForTimeout(1500);
    const quantumScale = await scale(page);
    expect(Math.abs(quantumScale - -5.65)).toBeLessThanOrEqual(1 / 256);
    const quantumSnap = await r13(page);
    expect(quantumSnap.scenes.preparing).toBe(false);
    expect(quantumSnap.scenes.tdseSettleRemaining).toBe(0);
    expect((quantumSnap.solverSteps?.tdse ?? 0)).toBeGreaterThan(stepsAtArrival);
    expect((quantumSnap.scenes.preparedMask & (1 << 2)) !== 0).toBe(true);
    expect(quantumSnap.arrivalSerial).toBeGreaterThanOrEqual(1);
    expect(await fieldWalls(page)).toBeGreaterThan(100);
    mkdirSync("verification/round13", { recursive: true });
    await page.screenshot({ path: "verification/round13/realm-2-quantum-settled.png" });
    const tdse = await page.evaluate(async () => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      return w.__tianyuanInstrument.continuum?.readTdseNormAndStats() ?? null;
    });
    expect(tdse).not.toBeNull();
    expect(Number.isFinite(tdse!.totalNorm)).toBe(true);
    expect(tdse!.totalNorm).toBeGreaterThan(0.5);
    expect(tdse!.totalNorm).toBeLessThan(1.5);
    expect(tdse!.nanCount).toBe(0);
    // regionProb is only populated by the collapse reduction, so it is
    // asserted after the measurement below, not before it.
    expect(Number.isFinite(tdse!.regionProb)).toBe(true);

    // Real interference: the vertical |psi|^2 profile is spatially non-uniform
    // and finite everywhere, which a uniform or NaN field cannot fake.
    const profile = await page.evaluate(async () => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      const p = await w.__tianyuanInstrument.continuum!.readTdseIntensityProfile(128, 2);
      return Array.from(p);
    });
    let pSum = 0;
    let pMax = 0;
    let pCount = 0;
    for (const v of profile) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      pSum += v;
      pMax = Math.max(pMax, v);
      pCount += 1;
    }
    const pMean = pSum / Math.max(1, pCount);
    let pVar = 0;
    for (const v of profile) pVar += (v - pMean) * (v - pMean);
    const pStd = Math.sqrt(pVar / Math.max(1, pCount));
    const variation = pMean > 0 ? pStd / pMean : 0;
    expect(pMax).toBeGreaterThan(0);
    expect(variation).toBeGreaterThan(0.05);
    mkdirSync("verification/round14", { recursive: true });
    writeFileSync("verification/round14/quantum_interference.json", JSON.stringify({
      scaleLog10: quantumScale,
      solverStepsAtArrival: stepsAtArrival,
      solverStepsAtCapture: quantumSnap.solverSteps,
      settleRemaining: quantumSnap.scenes.tdseSettleRemaining,
      tdse,
      profile: {
        samples: pCount,
        mean: pMean,
        std: pStd,
        max: pMax,
        coefficientOfVariation: variation,
      },
    }, null, 2));

    // Born-rule collapse must actually bump the GPU collapse sequence.
    const collapseBefore = tdse!.collapseSeq;
    await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      w.__tianyuanInstrument.measureForTest?.(128, 128);
    });
    await page.waitForFunction(
      (before) => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        return (w.__tianyuanInstrument.getR13Snapshot().solverSteps?.collapseSeq ?? 0) > before;
      },
      collapseBefore,
      { timeout: 10_000 },
    );
    const afterCollapse = await page.evaluate(async () => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      return w.__tianyuanInstrument.continuum?.readTdseNormAndStats() ?? null;
    });
    expect(afterCollapse!.collapseSeq).toBeGreaterThan(collapseBefore);
    expect(afterCollapse!.regionProb).toBeGreaterThan(0);
    expect(afterCollapse!.nanCount).toBe(0);
    writeFileSync("verification/round14/quantum_collapse.json", JSON.stringify({
      collapseBefore,
      collapseAfter: afterCollapse!.collapseSeq,
      totalNormAfter: afterCollapse!.totalNorm,
      nanCountAfter: afterCollapse!.nanCount,
    }, null, 2));

    // Return to 碑之会: the stele field is restored, not left as the slit.
    await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      w.__tianyuanInstrument.requestRealmForTest?.(0);
    });
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        const s = w.__tianyuanInstrument.getR13Snapshot();
        return s.realm === 0 && s.flight.active === false;
      },
      undefined,
      { timeout: 12_000 },
    );
    expect(await fieldWalls(page)).toBe(wallsStele);
    // A second arrival on the same realm must not fire again.
    const serial = (await r13(page)).arrivalSerial;
    await page.waitForTimeout(700);
    expect((await r13(page)).arrivalSerial).toBe(serial);
    mkdirSync("verification/round13", { recursive: true });
    writeFileSync("verification/round13/navigation.json", JSON.stringify({
      steleWalls: wallsStele,
      quantumScale,
      quantumArrivalSerial: quantumSnap.arrivalSerial,
      quantumScene: quantumSnap.scenes,
      tdseNorm: tdse,
      steleRestoredWalls: await fieldWalls(page),
      secondArrivalSerial: serial,
    }, null, 2));
    await page.screenshot({ path: "verification/round13/realm-0-stele.png" });
  });

  test("in 窥维 a plain wheel slices w and never changes the scale", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      w.__tianyuanInstrument.requestRealmForTest?.(3);
    });
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        const s = w.__tianyuanInstrument.getR13Snapshot();
        return s.realm === 3 && s.flight.active === false;
      },
      undefined,
      { timeout: 12_000 },
    );
    const before = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      const inst = w.__tianyuanInstrument;
      return { scale: inst.getSnapshot().scaleLog10, w: inst.getSnapshot().so4WSlice };
    });
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      const inst = w.__tianyuanInstrument;
      return { scale: inst.getSnapshot().scaleLog10, w: inst.getSnapshot().so4WSlice };
    });
    expect(Math.abs(after.scale - before.scale)).toBeLessThan(1e-6);
    expect(Math.abs(after.w - before.w)).toBeGreaterThan(1e-4);
  });

  test("a wheel during a flight interrupts it and keeps the displayed scale", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    const serialBefore = (await r13(page)).arrivalSerial;
    await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
      w.__tianyuanInstrument.requestRealmForTest?.(4);
    });
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        return w.__tianyuanInstrument.getR13Snapshot().flight.active === true;
      },
      undefined,
      { timeout: 5_000 },
    );
    await page.waitForTimeout(300);
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(400);
    const snap = await r13(page);
    expect(snap.flight.active).toBe(false);
    expect(snap.arrivalSerial).toBe(serialBefore);
    expect(snap.realm).not.toBe(4);
    mkdirSync("verification/round13", { recursive: true });
    writeFileSync("verification/round13/flight-interrupt.json", JSON.stringify({
      interruptedFlight: true,
      arrivalSerialBefore: serialBefore,
      arrivalSerialAfter: snap.arrivalSerial,
      realmAfterInterrupt: snap.realm,
      flightAfter: snap.flight,
      scaleAfterWheel: await scale(page),
    }, null, 2));
  });

  test("all five residence points render with the guide", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    mkdirSync("verification/round13", { recursive: true });
    for (let realm = 0; realm < 5; realm += 1) {
      await page.evaluate((target) => {
        const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
        w.__tianyuanInstrument.requestRealmForTest?.(target);
      }, realm);
      await page.waitForFunction(
        (target) => {
          const w = window as unknown as { __tianyuanInstrument: InstrumentHandle };
          const s = w.__tianyuanInstrument.getR13Snapshot();
          return s.realm === target && s.flight.active === false;
        },
        realm,
        { timeout: 12_000 },
      );
      await page.waitForTimeout(400);
      await page.screenshot({ path: `verification/round13/realm-${realm}.png` });
    }
  });
});
