import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/**
 * Round 12 GPU rendering evidence.
 *
 * Both backends have to render the Qi glyph overlay and the pressure-driven
 * MSDF scratch, and the scratch has to be strictly silent while the acoustic
 * field is silent. The measured numbers are written to `verification/round12/`.
 */

interface WearStats {
  readonly nonzero: number;
  readonly max: number;
  readonly mean: number;
}

interface DebugApi {
  getSnapshot: () => { frameIndex: number; backend: string };
  getR12Snapshot: () => { qiActiveCells: number; doubleClickFrame: number; lastGesture: string };
  getAcousticWearStats: () => Promise<WearStats | null>;
  getDofParams: () => {
    fNumber: number;
    cocT: number;
    apertureRadius: number;
    cocTAt114: number;
    apertureRadiusAt114: number;
    inkDepth: number;
    focusDepth: number;
  };
  getQiOverlayGlyphStats: () => Promise<{ r12Cells: number; total: number }>;
}

const EVIDENCE_DIR = "verification/round12";

async function waitReady(page: import("@playwright/test").Page, backend: string): Promise<void> {
  await page.waitForFunction(
    (expected) => {
      const api = (window as unknown as { __tianyuanInstrument?: DebugApi }).__tianyuanInstrument;
      return api !== undefined && api.getSnapshot().frameIndex >= 12 && api.getSnapshot().backend === expected;
    },
    backend,
    { timeout: 180_000 },
  );
}

async function wearStats(page: import("@playwright/test").Page): Promise<WearStats | null> {
  return page.evaluate(async () => {
    const api = (window as unknown as { __tianyuanInstrument: DebugApi }).__tianyuanInstrument;
    return api.getAcousticWearStats();
  });
}

async function frameIndex(page: import("@playwright/test").Page): Promise<number> {
  return page.evaluate(() => {
    const api = (window as unknown as { __tianyuanInstrument: DebugApi }).__tianyuanInstrument;
    return api.getSnapshot().frameIndex;
  });
}

for (const backend of ["webgpu", "webgl2"]) {
  test(`round 12 ${backend}: Qi overlay renders and the acoustic scratch stays silent`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(`/?backend=${backend}&prelude=off`);
    await waitReady(page, backend);

    // 1. Silent field: the scratch sidecar must be exactly empty.
    const silent = await wearStats(page);
    expect(silent).not.toBeNull();
    expect(silent?.nonzero ?? -1).toBe(0);
    expect(silent?.max ?? -1).toBe(0);
    expect(silent?.mean ?? -1).toBe(0);

    // 2. The main entry runs at f/8; the f/11.4 comparison uses the same focus
    //    definition, so the aperture response is measurable.
    const dof = await page.evaluate(() => {
      const api = (window as unknown as { __tianyuanInstrument: DebugApi }).__tianyuanInstrument;
      return api.getDofParams();
    });
    expect(dof.fNumber).toBe(8);
    expect(dof.apertureRadius).toBeGreaterThan(dof.apertureRadiusAt114);
    expect(dof.cocT).toBeGreaterThan(dof.cocTAt114);

    // 3. Double click -> 30 frame scratch envelope.
    const beforeClick = await frameIndex(page);
    await page.mouse.dblclick(430, 310, { delay: 60 });
    await page.waitForFunction(
      () => {
        const api = (window as unknown as { __tianyuanInstrument?: DebugApi }).__tianyuanInstrument;
        return api !== undefined && api.getR12Snapshot().lastGesture === "touchInk";
      },
      undefined,
      { timeout: 20_000 },
    );
    let sounding: WearStats | null = null;
    for (let attempt = 0; attempt < 20 && (sounding?.nonzero ?? 0) === 0; attempt += 1) {
      await page.waitForTimeout(50);
      sounding = await wearStats(page);
    }
    expect(sounding?.nonzero ?? 0).toBeGreaterThan(0);
    await page.screenshot({ path: `${EVIDENCE_DIR}/scratch-${backend}.png` });
    const samples: { frame: number; nonzero: number; max: number; mean: number }[] = [];
    for (let step = 0; step < 10; step += 1) {
      const stats = await wearStats(page);
      const frame = await frameIndex(page);
      samples.push({
        frame: frame - beforeClick,
        nonzero: stats?.nonzero ?? -1,
        max: Number((stats?.max ?? 0).toFixed(6)),
        mean: Number((stats?.mean ?? 0).toFixed(8)),
      });
      await page.waitForTimeout(120);
    }
    const envelopePeak = samples.reduce((best, sample) => Math.max(best, sample.nonzero), 0);
    expect(envelopePeak).toBeGreaterThan(0);

    // 4. Stir the Qi ink: the overlay must reach the quantized cells. The ink
    //    drains within a couple of seconds, so the peak over the strokes counts.
    let r12Cells = 0;
    let qiActive = 0;
    for (let round = 0; round < 3 && r12Cells === 0; round += 1) {
      await page.mouse.move(300, 260);
      await page.mouse.down();
      for (let step = 0; step < 16; step += 1) {
        await page.mouse.move(300 + step * 18, 260 + Math.sin(step * 0.7) * 90, { steps: 2 });
      }
      await page.mouse.up();
      for (let attempt = 0; attempt < 8 && r12Cells === 0; attempt += 1) {
        await page.waitForTimeout(60);
        const stats = await page.evaluate(async () => {
          const api = (window as unknown as { __tianyuanInstrument: DebugApi }).__tianyuanInstrument;
          return {
            cells: (await api.getQiOverlayGlyphStats()).r12Cells,
            active: api.getR12Snapshot().qiActiveCells,
          };
        });
        r12Cells = Math.max(r12Cells, stats.cells);
        qiActive = Math.max(qiActive, stats.active);
      }
    }
    expect(qiActive).toBeGreaterThan(0);
    expect(r12Cells).toBeGreaterThan(0);

    await page.screenshot({ path: `${EVIDENCE_DIR}/qi-overlay-${backend}.png` });

    // 5. Numerical evidence.
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const lines = [
      `backend: ${backend}`,
      `silent: nonzero=${silent?.nonzero ?? -1} max=${silent?.max ?? -1} mean=${silent?.mean ?? -1}`,
      `sounding (within envelope): nonzero=${sounding?.nonzero ?? -1} max=${sounding?.max ?? -1} mean=${sounding?.mean ?? -1}`,
      `dof: fNumber=${dof.fNumber} apertureRadius=${dof.apertureRadius} cocT=${dof.cocT}`,
      `dof(f/11.4): apertureRadius=${dof.apertureRadiusAt114} cocT=${dof.cocTAt114}`,
      `inkDepth=${dof.inkDepth} focusDepth=${dof.focusDepth}`,
      `qiActiveCells(peak)=${qiActive} r12QuantizedCells(peak)=${r12Cells}/${32768}`,
      "envelope samples (frames since double click):",
      ...samples.map((sample) => `  frame=${sample.frame} nonzero=${sample.nonzero} max=${sample.max} mean=${sample.mean}`),
    ];
    writeFileSync(`${EVIDENCE_DIR}/scratch-${backend}.txt`, `${lines.join("\n")}\n`);

    expect(errors).toEqual([]);
  });
}
