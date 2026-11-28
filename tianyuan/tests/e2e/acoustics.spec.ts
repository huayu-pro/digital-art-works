import { expect, test } from "@playwright/test";

test("Round 04 AudioWorklet 2D FDTD preview boots, computes 60Hz wavefield, and carves walls live", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/acoustics-preview.html");
  await expect(page.locator("#telemetry")).toContainText("lambda=", { timeout: 20_000 });
  await expect(page.locator("#telemetry")).toContainText("blocks=", { timeout: 20_000 });

  const domCount = await page.evaluate(() => document.querySelectorAll("*").length);
  expect(domCount).toBeLessThanOrEqual(32);

  await page.click("#btn-audio");

  // Wait for AudioWorklet blocks to advance and confirm 60Hz SharedArrayBuffer wavefield updates.
  await page.waitForFunction(() => {
    const api = (
      window as unknown as {
        __tianyuanAcoustics?: {
          getTelemetry: () => { blockCount: number; effectiveLambda: number };
          getFieldEnergy: () => number;
        };
      }
    ).__tianyuanAcoustics;
    if (!api) return false;
    const t = api.getTelemetry();
    return t.blockCount >= 12 && t.effectiveLambda > 0 && api.getFieldEnergy() > 0.01;
  });

  // Trigger CFL 0xFFFF extreme overspeed check via UI button and assert strict clamp <= 0.6929.
  await page.click("#btn-cfl");
  await page.waitForFunction(() => {
    const api = (
      window as unknown as {
        __tianyuanAcoustics?: { getTelemetry: () => { effectiveLambda: number } };
      }
    ).__tianyuanAcoustics;
    if (!api) return false;
    return Math.abs(api.getTelemetry().effectiveLambda - 0.6929) < 1e-4;
  });

  // Trigger live 3-character aperture carving and Huangzhong strike.
  await page.click("#btn-carve");
  await page.waitForTimeout(250);

  const telemetry = await page.evaluate(() => {
    const api = (
      window as unknown as {
        __tianyuanAcoustics: {
          getTelemetry: () => {
            ready: boolean;
            effectiveLambda: number;
            droppedCommands: number;
            blockCount: number;
          };
          getFieldEnergy: () => number;
        };
      }
    ).__tianyuanAcoustics;
    const t = api.getTelemetry();
    return {
      ready: t.ready,
      effectiveLambda: t.effectiveLambda,
      droppedCommands: t.droppedCommands,
      blockCount: t.blockCount,
      fieldEnergy: api.getFieldEnergy(),
    };
  });

  console.log("Round 04 E2E telemetry:", JSON.stringify(telemetry));
  expect(telemetry.ready).toBe(true);
  expect(telemetry.effectiveLambda).toBeCloseTo(0.6929, 4);
  expect(telemetry.droppedCommands).toBe(0);
  expect(telemetry.fieldEnergy).toBeGreaterThan(0.01);
  expect(errors).toEqual([]);
});
