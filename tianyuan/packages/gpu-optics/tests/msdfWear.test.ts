import { describe, expect, it } from "vitest";
import { VramLedger } from "../src/device";
import { VRAM_BUDGET_BYTES } from "@tianyuan/shared-abi";
import { median3, sampleWornMsdf } from "../src/msdfWear";

describe("physical MSDF wear and resource accounting", () => {
  it("changes the zero isosurface rather than lowering alpha", () => {
    const clean = sampleWornMsdf(0.55, 0.55, 0.55, 0.1, 0.6, 0.3, 0, 0);
    const worn = sampleWornMsdf(0.55, 0.55, 0.55, 0.1, 0.6, 0.3, 1, 0);
    expect(worn.signedDistance).toBeLessThan(clean.signedDistance);
    expect(worn.duty).toBe(0);
    expect(clean.duty).toBe(1);
  });

  it("exports strict physical binary duty under smooth polarity", () => {
    for (const polarity of [0, 0.2, 0.5, 0.8, 1]) expect([0, 1]).toContain(sampleWornMsdf(0.5, 0.5, 0.5, 0.01, 0.5, 0.5, 0.5, polarity).duty);
  });

  it("warns above 320 MiB and releases allocations", () => {
    const messages: string[] = [];
    const ledger = new VramLedger((message) => messages.push(message));
    ledger.reserve("atlas", 1024, "texture");
    ledger.reserve("optics", VRAM_BUDGET_BYTES, "texture");
    expect(messages).toHaveLength(1);
    expect(ledger.bytes).toBeGreaterThan(VRAM_BUDGET_BYTES);
    ledger.release("optics"); expect(ledger.bytes).toBe(1024);
    ledger.dispose(); expect(ledger.bytes).toBe(0);
  });

  it("uses true MSDF median reconstruction", () => {
    expect(median3(0.1, 0.8, 0.4)).toBe(0.4);
  });
});
