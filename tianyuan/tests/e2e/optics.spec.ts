import { expect, test } from "@playwright/test";

for (const backend of ["webgpu", "webgl2"]) {
  test(`optics ${backend}: real LUT, RD quantization and binary wear mask`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") console.log(`${backend} GPU: ${message.text()}`); });
    await page.goto(`/optics-test?backend=${backend}`);
    await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 180_000 });
    const status = await page.locator("#status").textContent();
    if (status !== null && !status.startsWith("{")) throw new Error(status);
    console.log(`${backend} optical result: ${status}`);
    expect(errors).toEqual([]);
    const result = JSON.parse(status ?? "{}") as { backend: { backend: string }; mismatch: number; duty: number[]; dutySum: number; qTopLeft: number; qBottomRight: number; vram: number };
    expect(result.backend.backend).toBe(backend);
    expect(result.mismatch).toBe(0);
    expect(result.duty.every((value) => value === 0 || value === 1)).toBe(true);
    expect(result.dutySum).toBeGreaterThan(0);
    expect(result.qTopLeft).toBeGreaterThan(0);
    expect(result.qBottomRight).toBeGreaterThan(0);
    expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  });
}
