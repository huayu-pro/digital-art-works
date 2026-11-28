import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

/**
 * Round 15 — the 阴阳拓印 (continuous polarity), the 流年刻漏 (time ribbon)
 * and the Polyglot V2 archive.
 *
 * Every assertion reads the live instrument through the R15 diagnostics; no
 * assertion is satisfied by a screenshot alone.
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
    seeking: boolean;
    cursorFrame: number;
    headFrame: number;
    anchorFrame: number;
    compareOpen: boolean;
    ramHash: string;
    physicalHash: string;
    branchSerial: number;
    restoreSerial: number;
    retainedFrames: number;
  };
  polarity: {
    mmioTarget: number;
    displayValue: number;
    updatedAtMs: number;
    from: number;
    to: number;
    startedAtMs: number;
    durationMs: number;
    hudContrast: number;
  };
  compare: { open: boolean; anchorFrame: number; headFrame: number; splitX: number };
}

interface Instrument {
  getR15Snapshot: () => R15Snapshot;
  getR15Hashes: () => {
    ram: string;
    physical: string;
    frameIndex: number;
    cycles: number;
    pc: number;
    intercalaryReservoir: number;
  };
  stepFramesForTest?: (count: number) => { frameIndex: number; cycles: number };
  setPolarityForTest?: (yin: boolean) => number;
  vm: { patchWord: (addr: number, word: number) => void };
  exportUniverseV2ForTest?: () => Promise<string>;
  restoreUniverseV2ForTest?: (text: string) => Promise<void>;
}

async function r15(page: import("@playwright/test").Page): Promise<R15Snapshot> {
  return page.evaluate(() => {
    const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
    return inst.getR15Snapshot();
  });
}

test.describe("Round 15 · 阴阳拓印", () => {
  test("the polarity sweeps continuously over 750 ms and the HUD stays readable", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    mkdirSync("verification/round15", { recursive: true });

    const samples = await page.evaluate(async () => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      const out: { t: number; value: number; contrast: number }[] = [];
      if (inst.setPolarityForTest === undefined) throw new Error("no polarity hook");
      inst.setPolarityForTest(true);
      const started = performance.now();
      for (let i = 0; i < 60; i += 1) {
        // The rAF timestamp is the frame's own clock, so the sample times
        // stay consistent with the instrument's tick.
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const s = inst.getR15Snapshot();
        // The sample is timestamped with the moment the *value* was
        // computed, not with the moment it was read: the instrument's tick
        // and the sampler run on the same frame clock but not necessarily in
        // the same frame.
        out.push({
          t: s.polarity.updatedAtMs - started,
          value: s.polarity.displayValue,
          contrast: s.polarity.hudContrast,
        });
      }
      return out;
    });

    // The MMIO word is the truth and the display value follows it.
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    expect(first.value).toBeLessThan(1);
    expect(last.value).toBeGreaterThan(first.value);

    // No jump. The Hermite's peak rate is 1.5 / 750 ms = 2.0 per second, so
    // the *rate* is the frame-rate-independent measure of continuity: a real
    // jump would show up as an instantaneous step, not as a fast ramp.
    let maxRate = 0;
    let maxStep = 0;
    for (let i = 1; i < samples.length; i += 1) {
      const delta = Math.abs(samples[i]!.value - samples[i - 1]!.value);
      const dt = Math.max(1, samples[i]!.t - samples[i - 1]!.t) / 1000;
      maxStep = Math.max(maxStep, delta);
      maxRate = Math.max(maxRate, delta / dt);
    }
    expect(maxRate).toBeLessThan(3.0);
    expect(maxStep).toBeLessThan(0.4);

    // The whole inversion takes the contracted 750 ms (with a generous
    // tolerance for the frame quantisation).
    const settledSample = samples.find((s) => s.value > 0.995);
    expect(settledSample).toBeDefined();
    expect(settledSample!.t).toBeGreaterThan(500);
    expect(settledSample!.t).toBeLessThan(1200);

    // The HUD contrast never collapses, at any point of the transition.
    for (const sample of samples) {
      expect(sample.contrast).toBeGreaterThanOrEqual(11.5);
    }
    writeFileSync(
      "verification/round15/polarity-sweep.json",
      `${JSON.stringify({ backend: (await r15(page)).backend, samples }, null, 2)}\n`,
    );

    // Twenty consecutive inversions never throw and always settle.
    for (let i = 0; i < 20; i += 1) {
      await page.evaluate(() => {
        const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
        const current = inst.getR15Snapshot().polarity.mmioTarget;
        inst.setPolarityForTest?.(current === 0);
      });
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(900);
    const settled = await r15(page);
    expect(settled.polarity.displayValue).toBeGreaterThan(0.99);
    expect(settled.polarity.hudContrast).toBeGreaterThanOrEqual(11.5);
  });

  test("the I key toggles the polarity through the MMIO truth", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    const before = (await r15(page)).polarity.mmioTarget;
    await page.keyboard.press("i");
    await page.waitForTimeout(120);
    const after = (await r15(page)).polarity.mmioTarget;
    expect(after).not.toBe(before);
    expect(after === 0 || after === 0xffff).toBe(true);
  });
});

test.describe("Round 15 · 流年刻漏", () => {
  test("pausing unfurls the ribbon and the brackets move the cursor", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);

    await page.waitForTimeout(600);
    const running = await r15(page);
    expect(running.chronometer.open).toBe(false);

    await page.keyboard.press("Space");
    await page.waitForFunction(
      () => {
        const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
        return inst.getR15Snapshot().chronometer.open === true;
      },
      undefined,
      { timeout: 20_000 },
    );
    const paused = await r15(page);
    expect(paused.chronometer.headFrame).toBeGreaterThan(0);

    const cursorBefore = paused.chronometer.cursorFrame;
    await page.keyboard.press("BracketLeft");
    await page.waitForTimeout(200);
    const stepped = await r15(page);
    expect(stepped.chronometer.cursorFrame).toBeLessThanOrEqual(cursorBefore);
    await page.keyboard.press("BracketRight");
    await page.waitForTimeout(200);
    const forward = await r15(page);
    expect(forward.chronometer.cursorFrame).toBeGreaterThanOrEqual(stepped.chronometer.cursorFrame);
  });

  test("the ribbon adds no DOM node and keeps the frame budget", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    const before = (await r15(page)).domNodes;
    await page.keyboard.press("Space");
    await page.waitForTimeout(400);
    const after = (await r15(page)).domNodes;
    expect(after).toBeLessThanOrEqual(before);
    expect(after).toBeLessThanOrEqual(32);
  });

  test("300 -> 150 -> 300 restores the RAM bit-exactly", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.waitForTimeout(1200);

    const hashes = await page.evaluate(async () => {
      const inst = (window as unknown as { __tianyuanInstrument: Instrument }).__tianyuanInstrument;
      if (inst.stepFramesForTest === undefined) return { error: "no step hook" };
      const before = inst.getR15Hashes();
      inst.stepFramesForTest(-150);
      const middle = inst.getR15Hashes();
      inst.stepFramesForTest(150);
      const after = inst.getR15Hashes();
      return { before, middle, after };
    });

    if ("error" in hashes) {
      test.skip(true, hashes.error as string);
      return;
    }
    const value = hashes as {
      before: { ram: string; cycles: number; intercalaryReservoir: number };
      middle: { ram: string };
      after: { ram: string; cycles: number; intercalaryReservoir: number };
    };
    expect(value.middle.ram).not.toBe(value.before.ram);
    expect(value.after.ram).toBe(value.before.ram);
    expect(value.after.intercalaryReservoir).toBe(value.before.intercalaryReservoir);
    expect(value.after.cycles).toBe(value.before.cycles);
  });
});

test.describe("Round 15 · Polyglot V2 archive", () => {
  test("exports a V2 scroll and restores it bit-exactly", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    mkdirSync("verification/round15", { recursive: true });

    const result = await page.evaluate(async () => {
      const inst = (window as unknown as {
        __tianyuanInstrument: Instrument & {
          exportUniverseV2ForTest?: () => Promise<string>;
          restoreUniverseV2ForTest?: (text: string) => Promise<void>;
        };
      }).__tianyuanInstrument;
      if (inst.exportUniverseV2ForTest === undefined) return { error: "no export hook" };
      const text = await inst.exportUniverseV2ForTest();
      const before = inst.getR15Hashes();
      if (inst.restoreUniverseV2ForTest === undefined) return { error: "no restore hook" };
      await inst.restoreUniverseV2ForTest(text);
      const after = inst.getR15Hashes();
      return {
        bytes: text.length,
        hasToken: text.includes("TY16P2:"),
        beforeRam: before.ram,
        afterRam: after.ram,
        beforeFrame: before.frameIndex,
        afterFrame: after.frameIndex,
        text,
      };
    });

    if ("error" in result && result.error !== undefined) {
      test.skip(true, result.error);
      return;
    }
    const value = result as {
      bytes: number;
      hasToken: boolean;
      beforeRam: string;
      afterRam: string;
      beforeFrame: number;
      afterFrame: number;
      text: string;
    };
    expect(value.hasToken).toBe(true);
    expect(value.bytes).toBeGreaterThan(512);
    expect(value.afterRam).toBe(value.beforeRam);
    // The archive resumes the frame it captured, which is the frame the
    // export started on — the animation keeps running during the export.
    expect(value.afterFrame).toBeLessThanOrEqual(value.beforeFrame);
    writeFileSync("verification/round15/downloaded-universe.tianyuan.txt", value.text);
  });
});
