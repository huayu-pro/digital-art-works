import { expect, test } from "@playwright/test";

for (const backend of ["webgpu", "webgl2"]) {
  test(`4K optical budget ${backend}: quantize + MSDF wear under 3.5 ms`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/bench-test.html?backend=${backend}`);
    await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 600_000 });
    const status = await page.locator("#status").textContent();
    if (status !== null && !status.startsWith("{")) throw new Error(status);
    console.log(`4K ${backend}: ${status}`);
    expect(errors).toEqual([]);
    const result = JSON.parse(status ?? "{}") as {
      backend: { backend: string; software: boolean; timestampQuery: boolean };
      quantize: { median: number; p95: number }; wear: { median: number; p95: number };
      total: { median: number; p95: number }; pass: boolean;
    };
    expect(result.backend.backend).toBe(backend);
    expect(result.backend.software).toBe(false);
    expect(result.backend.timestampQuery).toBe(true);
    expect(result.total.median).toBeLessThan(3.5);
    expect(result.pass).toBe(true);
  });
}
