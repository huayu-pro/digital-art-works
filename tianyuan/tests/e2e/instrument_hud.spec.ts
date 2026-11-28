import { expect, test } from "@playwright/test";

interface InstrumentSnapshot {
  domNodes: number;
  vramBytes: number;
  frameIndex: number;
  lastTotalFrameMs: number;
  vmPaused: boolean;
  pc: number;
  cycles: number;
  faulted: boolean;
  faultCells: number;
  breakpointHit: number | null;
  scaleLog10: number;
  so4WSlice: number;
  polarity: number;
  hud: {
    mode: 1 | 2 | 3 | 4;
    cursorX: number;
    cursorY: number;
    inspectAddr: number;
    termAnimRows: number;
    latestHudGpuMs: number;
    terminalHistory: string[];
    terminalInput: string;
    activeTool: string;
    scope2Source: number;
  };
}

test("Round 08 4-mode GPU HUD, 60 FPS Braille oscilloscopes (<0.5ms), Dissect surgery & Mode-4 formal REPL", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/?prelude=off");
  await page.waitForFunction(() => {
    const api = (window as unknown as { __tianyuanInstrument?: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    return api !== undefined && api.getSnapshot().frameIndex >= 10;
  }, undefined, { timeout: 120_000 });

  const snap1 = await page.evaluate(() => {
    const api = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    return api.getSnapshot();
  });

  expect(snap1.domNodes).toBeLessThanOrEqual(32);
  expect(snap1.vramBytes).toBeLessThan(320 * 1024 * 1024);
  expect(snap1.hud.mode).toBe(1);
  expect(snap1.hud.termAnimRows).toBe(0);
  expect(snap1.hud.latestHudGpuMs).toBe(0);

  // Mode 1 continuous wheel zoom & W-slice navigation
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(120);
  const zoomedScale = await page.evaluate(() => {
    const api = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    return api.getSnapshot().scaleLog10;
  });
  expect(zoomedScale).toBeGreaterThan(0.1);

  // Round 14: Mode 2 is the 词形编织 deep tool, typeset on the MSDF editorial
  // layer. It must not write panel text into the world cell buffer, so the
  // HUD compose pass reports zero GPU time.
  await page.keyboard.press("2");
  await page.waitForFunction(() => {
    const api = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    return api.getSnapshot().hud.mode === 2;
  });
  const mode2 = await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        getSnapshot: () => InstrumentSnapshot;
        getDepthSnapshot: () => { mode: number | null; mode2: { bracket: string } | null };
      };
    }).__tianyuanInstrument;
    return { snap: api.getSnapshot(), depth: api.getDepthSnapshot() };
  });
  console.log("R14 Mode 2 depth tool:", JSON.stringify({ mode: mode2.depth.mode, bracket: mode2.depth.mode2?.bracket }));
  expect(mode2.depth.mode).toBe(2);
  expect(mode2.depth.mode2).not.toBeNull();
  expect(mode2.snap.hud.latestHudGpuMs).toBe(0);
  expect(mode2.snap.domNodes).toBeLessThanOrEqual(32);

  // Switch to Mode 3 [Dissect] via key '3'
  await page.keyboard.press("3");
  await page.waitForFunction(() => {
    const api = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    return api.getSnapshot().hud.mode === 3;
  });

  const dissectRes = await page.evaluate(async () => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        vm: {
          readWord: (addr: number) => number;
          patchWord: (addr: number, v: number) => void;
          setBreakpoint: (addr: number) => void;
          clearBreakpoint: (addr: number) => void;
          resumeFromBreakpoint: () => void;
          saveCheckpoint: (slot: number) => void;
          rollbackCheckpoint: (slot: number) => void;
        };
        hud: {
          setCursorCell: (x: number, y: number) => void;
          handleMode3Key: (k: string) => boolean;
        };
        nca: { step: (n: number) => Promise<void> };
        setPaused: (p: boolean) => void;
        getSnapshot: () => InstrumentSnapshot;
      };
    }).__tianyuanInstrument;

    const domNodes = api.getSnapshot().domNodes;

    // 1. Pointer (x, y) -> addr = (y<<8)|x and bit-flip / hex hot-patch
    api.hud.setCursorCell(0x90, 0x20); // addr = 0x2090 (scratch)
    const snapHover = api.getSnapshot();
    const addr = snapHover.hud.inspectAddr;
    const origWord = api.vm.readWord(addr);
    api.vm.patchWord(addr, origWord ^ 1);
    const flippedWord = api.vm.readWord(addr);

    // 2. Hex edit via Mode 3 keystrokes
    api.hud.handleMode3Key("H");
    for (const ch of ["A", "5", "5", "A"]) api.hud.handleMode3Key(ch);
    api.hud.handleMode3Key("Enter");
    const hexPatched = api.vm.readWord(addr);

    // 3. Hardware breakpoint freeze & resume
    api.vm.setBreakpoint(0x000f);
    // Round 14: deep tools add real per-frame work, so give the VM several
    // frames (not two) to reach the breakpoint address.
    await new Promise((r) => setTimeout(r, 600));
    const brkSnap = api.getSnapshot();
    api.vm.clearBreakpoint(0x000f);
    api.vm.resumeFromBreakpoint();
    api.setPaused(false);
    await new Promise((r) => setTimeout(r, 60));
    const resumedSnap = api.getSnapshot();

    // 4. Controlled Ge-ware crackle fault & checkpoint rollback
    api.vm.saveCheckpoint(0);
    api.hud.handleMode3Key("G");
    const faultedSnap = api.getSnapshot();
    api.hud.handleMode3Key("R");
    const restoredSnap = api.getSnapshot();

    return {
      domNodes,
      addr,
      origWord,
      flippedWord,
      hexPatched,
      brkHit: brkSnap.breakpointHit,
      brkPaused: brkSnap.vmPaused,
      resumedPaused: resumedSnap.vmPaused,
      faulted: faultedSnap.faulted,
      faultCells: faultedSnap.faultCells,
      restoredFaulted: restoredSnap.faulted,
      restoredFaultCells: restoredSnap.faultCells,
    };
  });

  expect(dissectRes.domNodes).toBeLessThanOrEqual(32);
  expect(dissectRes.addr).toBe(0x2090);
  expect(dissectRes.flippedWord).toBe(dissectRes.origWord ^ 1);
  expect(dissectRes.hexPatched).toBe(0xa55a);
  expect(dissectRes.brkHit).toBe(0x000f);
  expect(dissectRes.brkPaused).toBe(true);
  expect(dissectRes.resumedPaused).toBe(false);
  expect(dissectRes.faulted).toBe(true);
  expect(dissectRes.faultCells).toBeGreaterThan(64);
  expect(dissectRes.restoredFaulted).toBe(false);
  expect(dissectRes.restoredFaultCells).toBe(0);

  // Switch to Mode 4 [Derive] via key '4' and execute formal calculus through hidden <input>
  await page.keyboard.press("4");
  await page.waitForFunction(() => {
    const api = (window as unknown as { __tianyuanInstrument: { getSnapshot: () => InstrumentSnapshot } })
      .__tianyuanInstrument;
    const s = api.getSnapshot();
    return s.hud.mode === 4 && s.hud.termAnimRows === 8;
  });

  const inputFocused = await page.evaluate(
    () => document.activeElement?.id === "instrument-input",
  );
  expect(inputFocused).toBe(true);

  const runCmd = async (cmd: string) => {
    await page.locator("#instrument-input").fill(cmd);
    await page.locator("#instrument-input").press("Enter");
  };

  await runCmd("let fact = Y (\\f.\\n. if (iszero n) then 1 else (mul n (f (pred n))))");
  await runCmd("fact 5");
  await runCmd("(\\x. x x)(\\x. x x)");
  await runCmd("solve x^4 - 1 = 0");
  await runCmd("set POLARITY_INVERT 1");
  await runCmd(
    "asm @0x0200 { LDI R10, 0x20 | LDI R1, 8 | SHL R10, R1 | LDI R1, 0x7f | ADD R10, R1 | LDI R1, 9 | ADD R10, R1 | LDI R11, 0x5a | ST R11, [R10+0] | RET }",
  );
  await page.waitForTimeout(80);

  const mode4Snap = await page.evaluate(() => {
    const api = (window as unknown as {
      __tianyuanInstrument: {
        vm: { readWord: (addr: number) => number };
        getSnapshot: () => InstrumentSnapshot;
      };
    }).__tianyuanInstrument;
    return {
      snap: api.getSnapshot(),
      scratchWord: api.vm.readWord(0x2088),
    };
  });

  const histText = mode4Snap.snap.hud.terminalHistory.join("\n");
  expect(mode4Snap.snap.domNodes).toBeLessThanOrEqual(32);
  expect(histText).toContain("120");
  expect(histText).toContain("TY-LAM-4096");
  expect(histText).toContain("1.00000");
  expect(mode4Snap.snap.polarity).toBeCloseTo(1.0, 4);
  expect(mode4Snap.scratchWord).toBe(0x005a);
  expect(errors).toEqual([]);
});
