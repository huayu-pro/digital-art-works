import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterActiveInstrument } from "./helpers/enterActiveInstrument.ts";

interface CausalNode {
  id: number;
  x: number;
  y: number;
}

interface CausalSnap {
  mode: number | null;
  causal: { id: number; source: string; classification: { kind: number; parentId: number; score: number; mdlResidual: number } }[];
  nodes: CausalNode[];
  selectedEventId: number | null;
  selectedExplain: string | null;
  tabs: { id: number }[];
}

interface GpuStats {
  pass: { capacity: number; readbackBytes: number; dispatches: number; readbacks: number } | null;
  agreement: number;
  checked: number;
}

test.describe("Round 14 causal threads", () => {
  test("real commands become classified events with GPU/CPU agreement", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?r13test=1");
    await enterActiveInstrument(page);
    await page.keyboard.press("F4");
    await page.waitForFunction(
      () => {
        const d = (window as unknown as { __tianyuanInstrument: { getDepthSnapshot: () => CausalSnap } }).__tianyuanInstrument.getDepthSnapshot();
        return d.mode === 4 && d.tabs !== undefined;
      },
      undefined,
      { timeout: 15_000 },
    );
    const focused = await page.evaluate(() => document.activeElement?.id === "instrument-input");
    expect(focused).toBe(true);

    const run = async (cmd: string): Promise<void> => {
      await page.locator("#instrument-input").fill(cmd);
      await page.locator("#instrument-input").press("Enter");
    };
    await run("help");
    await run("solve x^4 - 1 = 0");
    await run("set POLARITY_INVERT 1");

    await page.waitForFunction(
      () => (window as unknown as {
        __tianyuanInstrument: { getDepthSnapshot: () => CausalSnap };
      }).__tianyuanInstrument.getDepthSnapshot().causal.length >= 3,
      undefined,
      { timeout: 15_000 },
    );
    await page.waitForFunction(
      () => {
        const stats = (window as unknown as {
          __tianyuanInstrument: { getCausalGpuStats: () => GpuStats };
        }).__tianyuanInstrument.getCausalGpuStats();
        return stats.checked >= 3 && stats.pass !== null;
      },
      undefined,
      { timeout: 20_000 },
    );

    const result = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: {
          getDepthSnapshot: () => CausalSnap;
          getCausalGpuStats: () => GpuStats;
        };
      }).__tianyuanInstrument;
      return { snap: inst.getDepthSnapshot(), gpu: inst.getCausalGpuStats() };
    });
    expect(result.snap.causal.length).toBeGreaterThanOrEqual(3);
    expect(result.gpu.pass).not.toBeNull();
    expect(result.gpu.pass!.readbackBytes).toBe(524_288);
    expect(result.gpu.checked).toBeGreaterThanOrEqual(3);
    // The WGSL classifier must reproduce the TypeScript reference exactly.
    expect(result.gpu.agreement).toBe(1);
    expect(result.snap.nodes.length).toBeGreaterThan(0);

    // Clicking a real node selects its event and explains it from the log.
    const node = result.snap.nodes[result.snap.nodes.length - 1]!;
    await page.mouse.click(node.x, node.y);
    await page.waitForFunction(
      () => (window as unknown as {
        __tianyuanInstrument: { getDepthSnapshot: () => CausalSnap };
      }).__tianyuanInstrument.getDepthSnapshot().selectedEventId !== null,
      undefined,
      { timeout: 5_000 },
    );
    const selected = await page.evaluate(() => {
      const inst = (window as unknown as {
        __tianyuanInstrument: { getDepthSnapshot: () => CausalSnap };
      }).__tianyuanInstrument;
      return inst.getDepthSnapshot();
    });
    expect(selected.selectedEventId).toBe(node.id);
    expect(selected.selectedExplain).not.toBeNull();
    expect(selected.selectedExplain!.length).toBeGreaterThan(0);

    mkdirSync("verification/round14", { recursive: true });
    await page.screenshot({ path: "verification/round14/causal-mode-4.png" });
    writeFileSync(
      "verification/round14/causal.json",
      JSON.stringify({ events: result.snap.causal, gpu: result.gpu, selected }, null, 2),
    );
  });
});
