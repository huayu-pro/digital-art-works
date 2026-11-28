import { expect, test } from "@playwright/test";

test("St3 static stability: 20 consecutive Radiance Cascades frames have 0.0 variance", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/radiance-test.html?mode=stability");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 180_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`St3 stability: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    frame19_20_variance: number;
    maxAbsDiff: number;
    vram: number;
  };
  expect(result.frame19_20_variance).toBe(0);
  expect(result.maxAbsDiff).toBe(0);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
});

test("St3 dark-room cinnabar bleed: indirect red energy on opposite pine-soot wall & colonnade", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/radiance-test.html?mode=bleed");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 180_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`St3 dark-room bleed: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    wallSpectral: { redEnergy: number; greenEnergy: number; blueEnergy: number };
    colonnadeSpectral: { redEnergy: number; greenEnergy: number; blueEnergy: number };
    darkCornerSpectral: { redEnergy: number; greenEnergy: number; blueEnergy: number };
    wallRgb: { r: number; g: number; b: number };
    colonnadeRgb: { r: number; g: number; b: number };
    yinLanternAttenuated: boolean;
    vram: number;
  };
  expect(result.wallSpectral.redEnergy).toBeGreaterThan(result.wallSpectral.greenEnergy * 2.5);
  expect(result.wallSpectral.redEnergy).toBeGreaterThan(result.wallSpectral.blueEnergy * 4.0);
  expect(result.colonnadeSpectral.redEnergy).toBeGreaterThan(result.colonnadeSpectral.greenEnergy * 2.5);
  expect(result.colonnadeSpectral.redEnergy).toBeGreaterThan(result.colonnadeSpectral.blueEnergy * 4.0);
  expect(result.wallSpectral.redEnergy).toBeGreaterThan(result.darkCornerSpectral.redEnergy * 5.0);
  expect(result.wallRgb.r).toBeGreaterThan(result.wallRgb.g * 1.5);
  expect(result.wallRgb.r).toBeGreaterThan(result.wallRgb.b * 2.0);
  expect(result.yinLanternAttenuated).toBe(true);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
});

test("St3 4K OpticsPipeline benchmark: JFA + 4-cascade RC + RD-ASCII + MSDF wear under 6.5 ms", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/radiance-test.html?mode=bench4k");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 600_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`St3 4K bench: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    backend: { backend: string; software: boolean; timestampQuery: boolean };
    total: { median: number; p95: number };
    pass: boolean;
    vram: number;
  };
  expect(result.backend.backend).toBe("webgpu");
  expect(result.backend.software).toBe(false);
  expect(result.backend.timestampQuery).toBe(true);
  expect(result.total.median).toBeLessThan(6.5);
  expect(result.pass).toBe(true);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
});
