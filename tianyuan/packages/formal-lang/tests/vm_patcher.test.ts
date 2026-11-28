import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MMIO, encodeQ4_12Signed, encodeQ8_8Signed } from "@tianyuan/shared-abi";
import { instantiateTianyuan } from "../../vm-tianyuan16/ts/index";
import { FormalLangError, FormalSession } from "../src/index";

const vmWasmBytes = readFileSync(
  fileURLToPath(new URL("../../vm-tianyuan16/pkg/vm_tianyuan16_bg.wasm", import.meta.url)),
);

describe("formal-lang inline TIANYUAN-16 assembler, MMIO patcher, and macro runner", () => {
  it("hot-patches running TIANYUAN-16 RAM via asm @0x0200 { ... } and verifies next-frame execution", async () => {
    const vm = await instantiateTianyuan(vmWasmBytes);
    vm.stepCycles(24_000);

    // Hot-patch @0x0200 (self_modify entry) to write 0x005a into scratch 0x2088 and return
    const session = new FormalSession({ vm });
    const [res] = session.execute(`
      asm @0x0200 {
        LDI R10, 0x20
        LDI R1, 8
        SHL R10, R1
        LDI R1, 0x7f
        ADD R10, R1
        LDI R1, 9
        ADD R10, R1
        LDI R11, 0x5a
        ST R11, [R10+0]
        RET
      }
    `);
    expect(res?.kind).toBe("asm");
    if (res?.kind === "asm") {
      expect(res.outcome.address).toBe(0x0200);
      expect(res.outcome.wordCount).toBe(10);
    }

    // Run 1 frame (512 cycles): main_loop calls 0x0200 and executes our hot-patched kernel immediately!
    vm.stepCycles(512);
    expect(vm.readWord(0x2088)).toBe(0x005a);
  });

  it("reads/writes named MMIO registers and enforces read-only protection", async () => {
    const vm = await instantiateTianyuan(vmWasmBytes);
    vm.stepCycles(24_000);
    const session = new FormalSession({ vm });

    const records = session.execute([
      "set SO4_W_SLICE 0.45",
      "set ASEMIC_ENTROPY 0.85",
      "set POLARITY_INVERT 1",
      "set SCALE_LOG10 -3.5",
      "get SO4_W_SLICE",
    ].join("\n"));

    expect(records).toHaveLength(5);
    expect(vm.readWord(MMIO.SO4_W_SLICE)).toBe(encodeQ4_12Signed(0.45));
    expect(vm.readWord(MMIO.ASEMIC_ENTROPY)).toBe(Math.round(0.85 * 0xffff));
    expect(vm.readWord(MMIO.POLARITY_INVERT)).toBe(0xffff);
    expect(vm.readWord(MMIO.SCALE_LOG10)).toBe(encodeQ8_8Signed(-3.5));

    expect(() => session.execute("set INTERCALARY_DRIFT_LO 12")).toThrowError(FormalLangError);
  });

  it("defines and executes macros coupling Tian-Yuan roots to live SO(4) MMIO", async () => {
    const vm = await instantiateTianyuan(vmWasmBytes);
    vm.stepCycles(24_000);
    const session = new FormalSession({ vm });

    const out = session.execute([
      "macro resonance {",
      "  set ASEMIC_ENTROPY 0.75",
      "  solve x^4 - 1 = 0",
      "}",
      "run resonance",
    ].join("\n"));
    expect(out[0]?.kind).toBe("macro_def");
    expect(out[1]?.kind).toBe("macro_run");
    expect(vm.readWord(MMIO.ASEMIC_ENTROPY)).toBe(Math.round(0.75 * 0xffff));
  });
});
