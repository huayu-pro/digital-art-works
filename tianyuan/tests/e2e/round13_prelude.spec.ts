import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

interface R13Snap {
  prelude: { phase: string; opacity: number; veil: boolean; lanterns: number; relit: number };
  realm: number;
  editorial: { backend: string; instanceCount: number } | null;
}

test.describe("Round 13 poetic prelude", () => {
  test("first input dissolves without reaching the world; second input activates", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument?: { prelude?: { phase?: string } } };
      return w.__tianyuanInstrument?.prelude?.phase !== undefined;
    });
    // The boot kernel lights the lanterns a few frames in; the veil follows.
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __tianyuanInstrument: { getR13Snapshot: () => { prelude: { veil: boolean } } };
        };
        return w.__tianyuanInstrument.getR13Snapshot().prelude.veil === true;
      },
      undefined,
      { timeout: 20_000 },
    );
    const before = await page.evaluate(() => {
      const w = window as unknown as {
        __tianyuanInstrument: {
          prelude: { phase: string };
          getR12Snapshot: () => { gestureEvents: number };
          getSnapshot: () => { vmPaused: boolean; cycles: number };
        };
      };
      const inst = w.__tianyuanInstrument;
      return {
        phase: inst.prelude.phase,
        gestures: inst.getR12Snapshot().gestureEvents,
        paused: inst.getSnapshot().vmPaused,
        cycles: inst.getSnapshot().cycles,
      };
    });
    expect(before.phase).toBe("PRELUDE");
    expect(before.paused).toBe(false);
    const preludeOpacity = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("#prelude");
      return el === null ? "" : el.style.opacity;
    });
    expect(Number(preludeOpacity || "1")).toBeGreaterThan(0.9);

    await page.mouse.click(640, 360);
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument: { prelude: { phase: string } } };
      return w.__tianyuanInstrument.prelude.phase === "UNFURLING";
    });
    const afterFirst = await page.evaluate(() => {
      const w = window as unknown as {
        __tianyuanInstrument: {
          prelude: { phase: string };
          getR12Snapshot: () => { gestureEvents: number };
          getR13Snapshot: () => { prelude: { veil: boolean; lanterns: number } };
        };
      };
      const r13 = w.__tianyuanInstrument.getR13Snapshot();
      return {
        phase: w.__tianyuanInstrument.prelude.phase,
        gestures: w.__tianyuanInstrument.getR12Snapshot().gestureEvents,
        veil: r13.prelude.veil,
        lanterns: r13.prelude.lanterns,
      };
    });
    expect(afterFirst.gestures).toBe(before.gestures);
    expect(afterFirst.veil).toBe(true);
    expect(afterFirst.lanterns).toBeGreaterThan(0);

    await page.mouse.click(640, 360);
    await page.waitForSelector('#prelude[aria-hidden="true"]', { state: "attached", timeout: 10_000 });
    const afterSecond = await page.evaluate(() => {
      const w = window as unknown as {
        __tianyuanInstrument: {
          prelude: { phase: string };
          getSnapshot: () => { cycles: number };
          getR13Snapshot: () => { prelude: { veil: boolean; relit: number } };
        };
      };
      const r13 = w.__tianyuanInstrument.getR13Snapshot();
      return {
        phase: w.__tianyuanInstrument.prelude.phase,
        stage: document.documentElement.dataset.stage,
        cycles: w.__tianyuanInstrument.getSnapshot().cycles,
        veil: r13.prelude.veil,
        relit: r13.prelude.relit,
      };
    });
    expect(afterSecond.phase).toBe("ACTIVE");
    expect(afterSecond.stage).toBe("active");
    expect(afterSecond.cycles).toBeGreaterThan(before.cycles);
    expect(afterSecond.veil).toBe(false);
    mkdirSync("verification/round13", { recursive: true });
    writeFileSync("verification/round13/prelude.json", JSON.stringify({
      firstInput: {
        phase: afterFirst.phase,
        gesturesSwallowed: afterFirst.gestures === before.gestures,
        veil: afterFirst.veil,
        lanterns: afterFirst.lanterns,
      },
      secondInput: { phase: afterSecond.phase, stage: afterSecond.stage, veil: afterSecond.veil, relit: afterSecond.relit },
      cyclesAtBoot: before.cycles,
      cyclesAfterActive: afterSecond.cycles,
    }, null, 2));
  });

  test("a single dissolve auto-activates after 3.2 s", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument?: { prelude?: { phase?: string } } };
      return w.__tianyuanInstrument?.prelude?.phase === "PRELUDE";
    });
    await page.mouse.click(320, 240);
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __tianyuanInstrument: { prelude: { phase: string } } };
        return w.__tianyuanInstrument.prelude.phase === "ACTIVE";
      },
      undefined,
      { timeout: 8_000 },
    );
    await expect(page.locator("#prelude")).toHaveAttribute("aria-hidden", "true");
  });

  test("?prelude=off disables the prelude layer", async ({ page }) => {
    await page.goto("/?prelude=off");
    await page.waitForFunction(() => {
      const w = window as unknown as { __tianyuanInstrument?: { prelude?: { phase?: string } } };
      return w.__tianyuanInstrument?.prelude?.phase === "ACTIVE";
    });
    await expect(page.locator("#prelude")).toHaveAttribute("aria-hidden", "true");
    const snap = await page.evaluate(() => {
      const w = window as unknown as {
        __tianyuanInstrument: { getR13Snapshot: () => R13Snap };
      };
      return w.__tianyuanInstrument.getR13Snapshot();
    });
    expect(snap.prelude.veil).toBe(false);
  });
});
