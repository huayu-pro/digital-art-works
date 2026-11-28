import { test, expect } from "@playwright/test";

/**
 * Round 11 five-strata E2E gate.
 *
 * Drives the real WebGPU pipeline and reads the exposed debug handle. When the
 * GPU path cannot attach the page must boot the legacy Pass 6 renderer instead.
 */
async function bootActive(page: import("@playwright/test").Page): Promise<void> {
  await page.waitForFunction(
    () => Boolean((window as unknown as { __tianyuanInstrument?: unknown }).__tianyuanInstrument),
    null,
    { timeout: 30_000 },
  );
  // Genesis only wakes on a real pointer/key event; move to the right edge so the
  // strata scroll registers settle at a positive value for the parallax checks.
  await page.mouse.move(160, 200);
  await page.mouse.move(900, 380);
  await page.waitForFunction(
    () => {
      const t = (
        window as unknown as {
          __tianyuanInstrument?: { getSnapshot?: () => { genesisPhase: string } };
        }
      ).__tianyuanInstrument;
      return t?.getSnapshot?.().genesisPhase === "ACTIVE";
    },
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(500);
}

test.describe("Round 11 depth strata", () => {
  test("exposes five strictly ordered layers with far < near / 10", async ({ page }) => {
    await page.goto("/?strata=1&prelude=off");
    await bootActive(page);

    const info = await page.evaluate(() => {
      const t = (
        window as unknown as {
          __tianyuanInstrument: {
            getSnapshot: () => { depthStrataEnabled: boolean; backend: string; strata: { windMm: number } };
            getStrataDebug: () =>
              | { layers: { id: string; parallax: number; offsetX: number; coc: number }[] }
              | null;
          };
        }
      ).__tianyuanInstrument;
      const snap = t.getSnapshot();
      return { enabled: snap.depthStrataEnabled, backend: snap.backend, wind: snap.strata.windMm, debug: t.getStrataDebug() };
    });

    expect(info.backend).toBe("webgpu");
    expect(info.wind).toBeGreaterThan(0);
    expect(info.enabled).toBe(true);
    const layers = info.debug!.layers;
    expect(layers).toHaveLength(5);
    const magnitudes = layers.map((l) => Math.abs(l.offsetX));
    for (let i = 1; i < layers.length; i++) {
      expect(layers[i]!.parallax).toBeGreaterThan(layers[i - 1]!.parallax);
      expect(magnitudes[i]!).toBeGreaterThan(magnitudes[i - 1]!);
    }
    expect(magnitudes[0]!).toBeLessThan(magnitudes[4]! / 10);
    // S2 sits at the focus depth (420) -> zero CoC; near field is negative.
    expect(layers[2]!.coc).toBe(0);
    expect(layers[4]!.coc).toBeLessThan(0);
    expect(layers[0]!.coc).toBeGreaterThan(0);
  });

  test("applies all four architecture presets through real VM generation", async ({ page }) => {
    for (const preset of [0, 1, 2, 3]) {
      await page.goto(`/?preset=${preset}&strata=1&prelude=off`);
      await bootActive(page);
      const state = await page.evaluate(() => {
        const t = (
          window as unknown as {
            __tianyuanInstrument: { getSnapshot: () => { strata: { preset: number } } };
          }
        ).__tianyuanInstrument;
        return t.getSnapshot().strata.preset;
      });
      expect(state).toBe(preset);
      // Evidence artifact: one frame per VM-generated architecture preset.
      await page.screenshot({ path: `test-results/strata-preset-${preset}.png` });
    }
  });
});
