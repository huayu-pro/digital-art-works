import { expect, test } from "@playwright/test";

test("R07 NCA Self-Healing: song_caisson 120-step steady -> 50% right excision -> 240-step IoU >= 0.82", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/nca-asemic-test.html?mode=heal");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R07 NCA heal acceptance: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    results: { song_caisson: { iou: number }; stele_lattice: { iou: number }; taiji_manifold: { iou: number } };
    interactiveIoU: number;
    vram: number;
    pass: boolean;
  };
  expect(result.results.song_caisson.iou).toBeGreaterThanOrEqual(0.82);
  expect(result.interactiveIoU).toBeGreaterThanOrEqual(0.8);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R07 NCA Speed Benchmark: 160x90 single-step pure WGSL inference < 0.6 ms", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/nca-asemic-test.html?mode=bench");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R07 NCA bench: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    backend: { backend: string; software: boolean; timestampQuery: boolean };
    timings: { medianMs: number; p95Ms: number; minMs: number };
    vram: number;
    pass: boolean;
  };
  expect(result.backend.backend).toBe("webgpu");
  expect(result.backend.software).toBe(false);
  expect(result.backend.timestampQuery).toBe(true);
  expect(result.timings.medianMs).toBeLessThan(0.6);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R07 GPU <-> CPU NCA single-step numerical parity (< 1e-4)", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/nca-asemic-test.html?mode=parity");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 90_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R07 NCA parity: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as { maxAbsErr: number; pass: boolean };
  expect(result.maxAbsErr).toBeLessThan(1e-4);
  expect(result.pass).toBe(true);
});

test("R07 OpticsPipeline + NCA Spectral + MMIO 0x200A Asemic Dynamic MSDF Fusion", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/nca-asemic-test.html?mode=asemic");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R07 Asemic fusion: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    nonBlackFrac0: number;
    nonBlackFrac1: number;
    diffPixels: number;
    vram: number;
    pass: boolean;
  };
  expect(result.nonBlackFrac0).toBeGreaterThan(0.15);
  expect(result.nonBlackFrac1).toBeGreaterThan(0.15);
  expect(result.diffPixels).toBeGreaterThan(500);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});
