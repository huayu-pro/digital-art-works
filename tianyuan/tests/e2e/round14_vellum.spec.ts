import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface Snap {
  backend: string;
  vramBytes: number;
  domNodes: number;
  hud: { mode: number; latestHudGpuMs: number };
  editorialStats: {
    backend: string;
    instanceCount: number;
    drawCalls: number;
    missingCodepoints: number;
    vellumWorld: boolean;
  } | null;
}

async function snap(page: import("@playwright/test").Page): Promise<Snap> {
  return page.evaluate(() => {
    const inst = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => Snap } }).__tianyuanInstrument;
    return inst.getSnapshot();
  });
}

test.describe("Round 14 vellum compositor", () => {
  test("samples the real world frame on WebGPU and survives resize + night polarity", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    const backend = (await snap(page)).backend;
    test.skip(backend !== "webgpu", "the vellum world-sampling path is WebGPU-only in this environment");

    await page.keyboard.press("F2");
    await page.waitForFunction(
      () => {
        const inst = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => Snap } }).__tianyuanInstrument;
        const s = inst.getSnapshot();
        return s.hud.mode === 2 && s.editorialStats?.vellumWorld === true;
      },
      undefined,
      { timeout: 20_000 },
    );
    let s = await snap(page);
    expect(s.editorialStats!.vellumWorld).toBe(true);
    expect(s.editorialStats!.drawCalls).toBeGreaterThan(0);
    expect(s.editorialStats!.missingCodepoints).toBe(0);
    mkdirSync("verification/round14", { recursive: true });
    await page.screenshot({ path: "verification/round14/vellum-day.png" });

    // Yin polarity: the compositor inverts both the paper and the world sample.
    await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: { vm: { patchWord: (addr: number, word: number) => void } };
      }).__tianyuanInstrument;
      inst.vm.patchWord(0x200d, 0xffff);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: "verification/round14/vellum-night.png" });

    // Resize must rebuild the world binding without leaking a stale view.
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(600);
    s = await snap(page);
    expect(s.editorialStats!.vellumWorld).toBe(true);
    expect(s.editorialStats!.missingCodepoints).toBe(0);
    expect(s.domNodes).toBeLessThanOrEqual(32);
    await page.screenshot({ path: "verification/round14/vellum-resized.png" });
  });
});
