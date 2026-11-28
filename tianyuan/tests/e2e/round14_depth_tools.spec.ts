import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DepthSnap {
  mode: number | null;
  mode2: {
    stage: number;
    stageName: string;
    bracket: string;
    weaveCount: number;
    omegaSteps: number;
    omegaTripped: boolean;
    yz: { classicY: string; cbvZ: string; differ: boolean } | null;
  } | null;
  mode3: {
    roots: { re: number; im: number; residual: number }[];
    iterations: number;
    maxResidual: number;
    converged: boolean;
    complete: boolean;
  } | null;
  fractal: { injectedPixels: number; dimension: number | null; entropyBits: number } | null;
  causal: unknown[];
  activeTab: number;
  tabs: { id: number; label: string; rect: Rect }[];
  nodes: { id: number; x: number; y: number }[];
  selectedExplain: string | null;
}

interface Snap {
  backend: string;
  cycles: number;
  domNodes: number;
  frameIndex: number;
  hud: { mode: number; latestHudGpuMs: number };
  editorialStats: { instanceCount: number; missingCodepoints: number; drawCalls: number; vellumWorld: boolean } | null;
}

async function snapshot(page: import("@playwright/test").Page): Promise<Snap> {
  return page.evaluate(() => {
    const inst = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => Snap } }).__tianyuanInstrument;
    return inst.getSnapshot();
  });
}

async function depth(page: import("@playwright/test").Page): Promise<DepthSnap> {
  return page.evaluate(() => {
    const inst = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap } }).__tianyuanInstrument;
    return inst.getDepthSnapshot();
  });
}

test.describe("Round 14 depth tools", () => {
  test("F2/F3/F4 enter the three tools without world-HUD text", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    mkdirSync("verification/round14", { recursive: true });
    const before = await snapshot(page);
    const evidence: Record<string, unknown> = {};

    for (const [key, mode] of [["F2", 2], ["F3", 3], ["F4", 4]] as const) {
      await page.keyboard.press(key);
      await page.waitForFunction(
        (target) => {
          const inst = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument;
          const d = inst.getDepthSnapshot();
          return d.mode === target && d.tabs.length > 0;
        },
        mode,
        { timeout: 15_000 },
      );
      const snap = await snapshot(page);
      expect(snap.hud.mode).toBe(mode);
      expect(snap.hud.latestHudGpuMs).toBe(0);
      expect(snap.editorialStats).not.toBeNull();
      expect(snap.editorialStats!.missingCodepoints).toBe(0);
      expect(snap.editorialStats!.instanceCount).toBeGreaterThan(0);
      if (mode === 3) {
        await page.waitForFunction(
          () => {
            const inst = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument;
            const d = inst.getDepthSnapshot();
            return d.mode3?.complete === true;
          },
          undefined,
          { timeout: 15_000 },
        );
        const d = await depth(page);
        expect(d.mode3!.roots.length).toBe(5);
        expect(d.mode3!.iterations).toBeGreaterThanOrEqual(120);
        expect(d.mode3!.converged).toBe(true);
        expect(d.mode3!.maxResidual).toBeLessThanOrEqual(1e-8);
        expect(d.fractal!.injectedPixels).toBeGreaterThan(0);
        await page.waitForFunction(
          () => {
            const inst = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap } }).__tianyuanInstrument;
            return inst.getDepthSnapshot().fractal?.dimension !== null;
          },
          undefined,
          { timeout: 15_000 },
        );
        expect((await depth(page)).fractal!.dimension).not.toBeNull();
      }
      evidence[key] = { mode, snap };
      await page.screenshot({ path: `verification/round14/depth-mode-${mode}.png` });
    }

    const after = await snapshot(page);
    expect(after.cycles).toBeGreaterThan(before.cycles);
    expect(after.domNodes).toBeLessThanOrEqual(32);
    writeFileSync("verification/round14/depth_tools.json", JSON.stringify(evidence, null, 2));
  });

  test("stage tabs, Ω fuse, Y/Z comparison and one β-step are real", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.keyboard.press("F2");
    await page.waitForFunction(
      () => {
        const d = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap } }).__tianyuanInstrument.getDepthSnapshot();
        return d.mode === 2 && d.tabs.length > 0;
      },
      undefined,
      { timeout: 15_000 },
    );
    const snap = await depth(page);
    expect(snap.tabs.length).toBeGreaterThanOrEqual(5);
    // Tab 2 is 收束 → stage index 1.
    const tab = snap.tabs.find((t) => t.id === 2)!;
    await page.mouse.click(tab.rect.x + tab.rect.w / 2, tab.rect.y + tab.rect.h / 2);
    await page.waitForFunction(
      () => (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument.getDepthSnapshot().mode2?.stage === 1,
      undefined,
      { timeout: 5_000 },
    );
    const beforeStep = (await depth(page)).mode2!.weaveCount;
    await page.keyboard.press(".");
    const afterStep = (await depth(page)).mode2!.weaveCount;
    expect(afterStep).toBeGreaterThan(beforeStep);

    await page.keyboard.press("o");
    await page.waitForFunction(
      () => (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument.getDepthSnapshot().mode2?.omegaTripped === true,
      undefined,
      { timeout: 10_000 },
    );
    expect((await depth(page)).mode2!.omegaSteps).toBe(4096);

    await page.keyboard.press("z");
    await page.waitForFunction(
      () => (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument.getDepthSnapshot().mode2?.yz !== null,
      undefined,
      { timeout: 10_000 },
    );
    const yz = (await depth(page)).mode2!.yz!;
    expect(yz.differ).toBe(true);
    expect(yz.classicY).toBe("TY-LAM-4096");

    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument.getSnapshot().hud.mode === 1,
      undefined,
      { timeout: 10_000 },
    );
  });

  test("Mode 2 returns to Mode 1 after its 10 s idle budget", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.keyboard.press("F2");
    await page.waitForFunction(
      () => {
        const d = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap } }).__tianyuanInstrument.getDepthSnapshot();
        return d.mode === 2 && d.tabs.length > 0;
      },
      undefined,
      { timeout: 15_000 },
    );
    const started = Date.now();
    await page.waitForFunction(
      () => (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => DepthSnap; getSnapshot: () => Snap } }).__tianyuanInstrument.getSnapshot().hud.mode === 1,
      undefined,
      { timeout: 20_000 },
    );
    expect(Date.now() - started).toBeGreaterThan(9_000);
  });
});
