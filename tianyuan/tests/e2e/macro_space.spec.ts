import { expect, test } from "@playwright/test";

test("R05 geodesic cross-check: WebGPU WGSL matches Rust RK4 and b_c = 3*sqrt(3)/2*r_s within 1.5%", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/macro-space-test.html?mode=crosscheck");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 180_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R05 geodesic cross-check: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    bcExact: number;
    bcGpu: number;
    relErr: number;
    statusMatchRatio: number;
    maxDeflectionDiff: number;
    vram: number;
    pass: boolean;
  };
  expect(result.relErr).toBeLessThan(0.015);
  expect(result.maxDeflectionDiff).toBeLessThan(1e-3);
  expect(result.statusMatchRatio).toBeGreaterThan(0.995);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R05 continuous scale sweep & OpticsPipeline Radiance Cascades / RD-ASCII fusion", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/macro-space-test.html?mode=fusion");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 180_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R05 fusion sweep: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    sweepMeans: { scale: number; meanLuma: number; dominant: string }[];
    nonBlackFraction: number;
    mmioDriftNonZero: boolean;
    vram: number;
    pass: boolean;
  };
  expect(result.sweepMeans.every((entry) => entry.meanLuma > 0.005)).toBe(true);
  expect(result.nonBlackFraction).toBeGreaterThan(0.5);
  expect(result.mmioDriftNonZero).toBe(true);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R05 4K WebGPU benchmark: so4_polychoron and schwarzschild_lensing each under 2.0 ms", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/macro-space-test.html?mode=bench4k");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 600_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R05 4K bench: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    backend: { backend: string; software: boolean; timestampQuery: boolean };
    so4Polychoron: { median: number; p95: number; min: number };
    schwarzschildLensing: { median: number; p95: number; min: number };
    vram: number;
    pass: boolean;
  };
  expect(result.backend.backend).toBe("webgpu");
  expect(result.backend.software).toBe(false);
  expect(result.backend.timestampQuery).toBe(true);
  expect(result.so4Polychoron.median).toBeLessThan(2.0);
  expect(result.schwarzschildLensing.median).toBeLessThan(2.0);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});
