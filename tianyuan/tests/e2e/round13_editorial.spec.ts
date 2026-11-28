import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface EditorialStats {
  backend: "webgpu" | "webgl2" | "none";
  instanceCount: number;
  presentedFrames: number;
  drawCalls: number;
  lastDirtyReason: string;
  missingCodepoints: number;
  atlasGlyphs: number;
}

interface R13Snap {
  prelude: { phase: string };
  atlas: { open: boolean; visible: boolean; reveal: number };
  editorial: EditorialStats | null;
}

const OUT = "verification/round13";

async function stats(page: import("@playwright/test").Page): Promise<EditorialStats | null> {
  return page.evaluate(() => {
    const w = window as unknown as { __tianyuanInstrument: { getEditorialStats: () => EditorialStats | null } };
    return w.__tianyuanInstrument.getEditorialStats();
  });
}

async function snap(page: import("@playwright/test").Page): Promise<R13Snap> {
  return page.evaluate(() => {
    const w = window as unknown as { __tianyuanInstrument: { getR13Snapshot: () => R13Snap } };
    return w.__tianyuanInstrument.getR13Snapshot();
  });
}

for (const backend of ["webgpu", "webgl2"] as const) {
  test(`R13 guide and atlas on ${backend}`, async ({ page }) => {
    test.setTimeout(180_000);
    mkdirSync(OUT, { recursive: true });
    await page.goto(backend === "webgl2" ? "/?backend=webgl2" : "/");
    await enterActiveInstrument(page);
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: { getEditorialStats: () => { instanceCount: number } | null } };
        const s = w.__tianyuanInstrument.getEditorialStats();
        return s !== null && s.instanceCount > 20;
      },
      undefined,
      { timeout: 30_000 },
    );

    const guideStats = await stats(page);
    expect(guideStats).not.toBeNull();
    expect(guideStats?.backend).toBe(backend);
    // Round 14 appends depth-tool glyphs; the R13 inventory must remain covered.
    expect(guideStats?.atlasGlyphs).toBeGreaterThanOrEqual(464);
    expect(guideStats?.missingCodepoints).toBe(0);
    // At most one editorial draw per presented frame.
    expect(guideStats?.drawCalls ?? 0).toBeLessThanOrEqual((guideStats?.presentedFrames ?? 0) + 1);

    await page.waitForTimeout(1200);
    const beforeStatic = await stats(page);
    await page.waitForTimeout(700);
    const afterStatic = await stats(page);
    // A still guide presents no new frames.
    expect(afterStatic?.presentedFrames).toBe(beforeStatic?.presentedFrames);

    await page.screenshot({ path: `${OUT}/guide-${backend}.png` });
    writeFileSync(`${OUT}/editorial-stats-${backend}.json`, JSON.stringify({
      backend,
      guide: guideStats,
      staticFrames: { before: beforeStatic?.presentedFrames, after: afterStatic?.presentedFrames },
    }, null, 2));

    await page.keyboard.press("?");
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument: { getR13Snapshot: () => R13Snap } };
      return w.__tianyuanInstrument.getR13Snapshot().atlas.open === true;
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/atlas-${backend}.png` });
    const openSnap = await snap(page);
    expect(openSnap.atlas.reveal).toBeGreaterThan(0.9);
    const openStats = await stats(page);
    expect(openStats?.drawCalls ?? 0).toBeLessThanOrEqual((openStats?.presentedFrames ?? 0) + 1);

    // While open, world input is swallowed: a drag must not change the gesture count.
    const gesturesBefore = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: { getR12Snapshot: () => { gestureEvents: number } } };
      return w.__tianyuanInstrument.getR12Snapshot().gestureEvents;
    });
    await page.mouse.click(600, 300);
    const gesturesAfter = await page.evaluate(() => {
      const w = window as unknown as { __tianyuanInstrument: { getR12Snapshot: () => { gestureEvents: number } } };
      return w.__tianyuanInstrument.getR12Snapshot().gestureEvents;
    });
    expect(gesturesAfter).toBe(gesturesBefore);

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument: { getR13Snapshot: () => R13Snap } };
      return w.__tianyuanInstrument.getR13Snapshot().atlas.open === false;
    });
    // The atlas rebuilt the batch; a still guide must settle again.
    await page.waitForTimeout(900);
    const settledA = await stats(page);
    await page.waitForTimeout(700);
    const settledB = await stats(page);
    expect(settledB?.presentedFrames).toBe(settledA?.presentedFrames);
  });
}
