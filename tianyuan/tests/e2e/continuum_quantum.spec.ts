import { expect, test } from "@playwright/test";

test("R06 TDSE 5,000-step unitarity (< 1e-4), double-slit interference fringes & VM MEASURE Born-Rule collapse", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/continuum-quantum-test.html?mode=tdse");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R06 TDSE acceptance: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    maxNormErr: number;
    totalNans: number;
    fringes: { peakPositions: number[]; visibility: number; totalScreenFlux: number };
    vmMeasure: {
      triggered: boolean;
      addressHex: string;
      postCollapseNorm: number;
      varPostCollapse: number;
      varExpanded: number;
      postExpandNorm: number;
    };
    bornRuleAudit: { leftHits: number; rightHits: number; zeroRegionHits: number };
    vram: number;
    pass: boolean;
  };
  expect(result.maxNormErr).toBeLessThan(1e-4);
  expect(result.totalNans).toBe(0);
  expect(result.fringes.peakPositions.length).toBeGreaterThanOrEqual(3);
  expect(result.fringes.visibility).toBeGreaterThan(0.35);
  expect(result.vmMeasure.triggered).toBe(true);
  expect(result.vmMeasure.addressHex).toBe("0x48c0");
  expect(Math.abs(result.vmMeasure.postCollapseNorm - 1.0)).toBeLessThan(1e-5);
  expect(result.vmMeasure.varExpanded).toBeGreaterThan(result.vmMeasure.varPostCollapse * 2.0);
  expect(result.bornRuleAudit.zeroRegionHits).toBe(0);
  expect(result.bornRuleAudit.leftHits).toBeGreaterThan(result.bornRuleAudit.rightHits);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R06 MLS-MPM 3,000-step 131,072-particle dual-material conservation (0 loss, 0 NaN, mass err < 1e-3)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/continuum-quantum-test.html?mode=mpm");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R06 MLS-MPM acceptance: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    minActive: number;
    totalOob: number;
    totalNans: number;
    maxPartMassErr: number;
    maxGridMassErr: number;
    peakFractured: number;
    peakShear: number;
    vram: number;
    pass: boolean;
  };
  expect(result.minActive).toBe(131_072);
  expect(result.totalOob).toBe(0);
  expect(result.totalNans).toBe(0);
  expect(result.maxPartMassErr).toBeLessThan(1e-3);
  expect(result.maxGridMassErr).toBeLessThan(1e-3);
  expect(result.peakFractured).toBeGreaterThan(500);
  expect(result.peakShear).toBeGreaterThan(1.0);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R06 Combined WebGPU benchmark: MLS-MPM (131K) + TDSE (256x256 2D FFT) single frame < 3.8 ms", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/continuum-quantum-test.html?mode=bench");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R06 Combined GPU bench: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    backend: { backend: string; software: boolean; timestampQuery: boolean };
    mpm: { median: number; p95: number; min: number };
    tdse: { median: number; p95: number; min: number };
    combined: { median: number; p95: number; min: number };
    vram: number;
    pass: boolean;
  };
  expect(result.backend.backend).toBe("webgpu");
  expect(result.backend.software).toBe(false);
  expect(result.backend.timestampQuery).toBe(true);
  expect(result.combined.median).toBeLessThan(3.8);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});

test("R06 RD-ASCII OpticsPipeline fusion (ink/stone/Azurite-Cinnabar phase) & NaN circuit-breaker auto-reset", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/continuum-quantum-test.html?mode=fusion");
  await expect(page.locator("#status")).not.toContainText("initializing", { timeout: 150_000 });
  const status = await page.locator("#status").textContent();
  if (status !== null && !status.startsWith("{")) throw new Error(status);
  console.log(`R06 Fusion & Circuit-Breaker: ${status}`);
  expect(errors).toEqual([]);
  const result = JSON.parse(status ?? "{}") as {
    microRender: { nonBlackFraction: number };
    planckRender: { nonBlackFraction: number; blueRedSpread: number };
    circuitBreaker: {
      trip: { mpmTriggered: boolean; tdseTriggered: boolean; mpmTrips: number; tdseTrips: number };
      recovered: { mpmNan: number; mpmActive: number; tdseNan: number; tdseNorm: number };
    };
    vram: number;
    pass: boolean;
  };
  expect(result.microRender.nonBlackFraction).toBeGreaterThan(0.5);
  expect(result.planckRender.nonBlackFraction).toBeGreaterThan(0.5);
  expect(result.planckRender.blueRedSpread).toBeGreaterThan(2.5);
  expect(result.circuitBreaker.trip.mpmTriggered).toBe(true);
  expect(result.circuitBreaker.trip.tdseTriggered).toBe(true);
  expect(result.circuitBreaker.recovered.mpmNan).toBe(0);
  expect(result.circuitBreaker.recovered.mpmActive).toBe(131_072);
  expect(result.circuitBreaker.recovered.tdseNan).toBe(0);
  expect(Math.abs(result.circuitBreaker.recovered.tdseNorm - 1.0)).toBeLessThan(1e-4);
  expect(result.vram).toBeLessThan(320 * 1024 * 1024);
  expect(result.pass).toBe(true);
});
