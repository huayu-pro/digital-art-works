import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

/**
 * Round 15 — the evidence collectors.
 *
 * They do not assert anything: they record the *raw* measurements of the
 * round (the polarity sweep, the frame timings, the VRAM ledger, the
 * screenshots) into `verification/round15/`, so the report can be written
 * from the numbers instead of from a recollection.
 */

interface R15Snapshot {
  backend: string;
  adapter: string;
  canvasWidth: number;
  canvasHeight: number;
  domNodes: number;
  frameIndex: number;
  chronometer: {
    open: boolean;
    cursorFrame: number;
    headFrame: number;
    retainedFrames: number;
    ramHash: string;
    physicalHash: string;
  };
  polarity: {
    mmioTarget: number;
    displayValue: number;
    updatedAtMs: number;
    hudContrast: number;
  };
  performance: { cpuP50: number; gpuP50: number; sampleCount: number };
  resources: { vramBytes: number };
  acoustic: { state: string; blockCount: number; peakAbs: number; droppedCommands: number };
}

interface Instrument {
  getR15Snapshot: () => R15Snapshot;
  setPolarityForTest?: (yin: boolean) => number;
}

const OUT = "verification/round15";

test.describe("Round 15 · evidence", () => {
  test("records the polarity sweep, the frame cost and the VRAM ledger", async ({ page }) => {
    test.setTimeout(300_000);
    mkdirSync(OUT, { recursive: true });
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);

    // 1. The polarity sweep, sampled at the value's own clock.
    const sweep = await page.evaluate(async () => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      const out: { t: number; value: number; contrast: number }[] = [];
      inst.setPolarityForTest?.(true);
      const started = performance.now();
      for (let i = 0; i < 60; i += 1) {
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const s = inst.getR15Snapshot();
        out.push({
          t: s.polarity.updatedAtMs - started,
          value: s.polarity.displayValue,
          contrast: s.polarity.hudContrast,
        });
      }
      return out;
    });

    let maxRate = 0;
    for (let i = 1; i < sweep.length; i += 1) {
      const dt = Math.max(1, sweep[i]!.t - sweep[i - 1]!.t) / 1000;
      maxRate = Math.max(maxRate, Math.abs(sweep[i]!.value - sweep[i - 1]!.value) / dt);
    }
    writeFileSync(
      `${OUT}/polarity-sweep.json`,
      `${JSON.stringify({ maxRatePerSecond: maxRate, samples: sweep }, null, 2)}\n`,
    );

    // 2. The mid-transition screenshots: the sweep is captured in one pass,
    //    so the frames really are the middle of the inversion.
    // Start from 阳刻, then invert: the sweep is captured in one pass, so the
    // frames really are the middle of the inversion.
    await page.evaluate(() => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      inst.setPolarityForTest?.(false);
    });
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      inst.setPolarityForTest?.(true);
    });
    const captured: { p: number; file: string }[] = [];
    for (let i = 0; i < 6; i += 1) {
      const snapshot = await page.evaluate(() => {
        const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
        return inst.getR15Snapshot();
      });
      const file = `polarity-${snapshot.backend}-${Math.round(snapshot.polarity.displayValue * 100)
        .toString()
        .padStart(3, "0")}.png`;
      await page.screenshot({ path: `${OUT}/${file}` });
      captured.push({ p: snapshot.polarity.displayValue, file });
    }
    writeFileSync(`${OUT}/polarity-captures.json`, `${JSON.stringify(captured, null, 2)}\n`);

    // 3. The frame cost and the VRAM ledger, sampled over five seconds.
    const perf = await page.evaluate(async () => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      const samples: number[] = [];
      for (let i = 0; i < 300; i += 1) {
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        samples.push(inst.getR15Snapshot().performance.cpuP50);
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
      const s = inst.getR15Snapshot();
      return {
        backend: s.backend,
        adapter: s.adapter,
        canvasWidth: s.canvasWidth,
        canvasHeight: s.canvasHeight,
        domNodes: s.domNodes,
        frameCostMs: { p50: at(0.5), p95: at(0.95), min: sorted[0] ?? 0, max: sorted[sorted.length - 1] ?? 0 },
        vramBytes: s.resources.vramBytes,
        vramMiB: s.resources.vramBytes / (1024 * 1024),
        acoustic: s.acoustic,
        polarity: s.polarity,
        chronometer: s.chronometer,
      };
    });
    writeFileSync(`${OUT}/performance-${perf.backend}.json`, `${JSON.stringify(perf, null, 2)}\n`);
    writeFileSync(`${OUT}/vram.json`, `${JSON.stringify(perf, null, 2)}\n`);

    // 4. The ribbon screenshot (paused).
    await page.keyboard.press("Space");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/chronometer-${perf.backend}.png` });

    expect(perf.domNodes).toBeLessThanOrEqual(32);
  });
});
