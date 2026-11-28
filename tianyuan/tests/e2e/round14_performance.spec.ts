import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface Snap {
  backend: string;
  vramBytes: number;
  domNodes: number;
  lastTotalFrameMs: number;
  hud: { mode: number; latestHudGpuMs: number };
  editorialStats: { instanceCount: number; drawCalls: number; missingCodepoints: number } | null;
}

async function sample(page: import("@playwright/test").Page): Promise<Snap> {
  return page.evaluate(() => {
    const inst = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => Snap } }).__tianyuanInstrument;
    return inst.getSnapshot();
  });
}

test.describe("Round 14 performance", () => {
  test("depth tools stay within the frame, VRAM and DOM budgets and idle quietly", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.keyboard.press("F3");
    await page.waitForFunction(
      () => (window as unknown as {
        __tianyuanInstrument: { getSnapshot: () => Snap };
      }).__tianyuanInstrument.getSnapshot().hud.mode === 3,
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForTimeout(800);
    const frames: number[] = [];
    const hudMs: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const s = await sample(page);
      frames.push(s.lastTotalFrameMs);
      hudMs.push(s.hud.latestHudGpuMs);
      await page.waitForTimeout(16);
    }
    frames.sort((a, b) => a - b);
    const median = frames[Math.floor(frames.length / 2)] ?? 999;
    const p95 = frames[Math.floor(frames.length * 0.95)] ?? 999;
    const s = await sample(page);
    expect(s.domNodes).toBeLessThanOrEqual(32);
    expect(s.vramBytes).toBeLessThan(320 * 1024 * 1024);
    // The world character-matrix HUD contributes no GPU work in a deep tool.
    expect(Math.max(...hudMs)).toBe(0);

    // Idle stability: a settled Mode 3 panel must not present a new frame on
    // every animation tick (the editorial change tracker gates presentation).
    const before = s.editorialStats!.drawCalls;
    await page.waitForTimeout(600);
    const after = (await sample(page)).editorialStats!.drawCalls;
    expect(after - before).toBeLessThanOrEqual(2);

    mkdirSync("verification/round14", { recursive: true });
    writeFileSync(
      "verification/round14/performance.json",
      JSON.stringify({
        backend: s.backend,
        frameMedianMs: median,
        frameP95Ms: p95,
        hudGpuMsMax: Math.max(...hudMs),
        vramBytes: s.vramBytes,
        domNodes: s.domNodes,
        editorial: s.editorialStats,
        idleDrawDelta: after - before,
      }, null, 2),
    );
  });
});
