import { describe, expect, it } from "vitest";
import {
  CRDT_HEAP_START,
  CRDT_HEAP_WORDS,
  MMIO,
  TDSE_GRID_CELLS,
} from "@tianyuan/shared-abi";
import {
  ClipboardForge,
  MultiWindowCavity,
  UrlRegisterBus,
  analyzePayloadEntropy,
  computeEdgeAdjacency,
  computeGlobalRect,
  formatRegisterHash,
  parseHashDirectives,
  type BroadcastChannelLike,
  type UrlBusVmTarget,
} from "../src/index.ts";

class MockVm implements UrlBusVmTarget {
  public readonly ram = new Uint16Array(32_768);
  public pc = 0x004f;
  public irqLog: Array<{ vector: number; addr: number; value: number }> = [];

  public views() {
    return { ram: this.ram };
  }

  public patchWord(addr: number, value: number): void {
    this.ram[addr & 0x7fff] = value & 0xffff;
  }

  public triggerIrq(vector: number, address: number, value: number): boolean {
    this.irqLog.push({ vector, addr: address, value });
    this.ram[address & 0x7fff] = value & 0xffff;
    return false;
  }

  public setPc(pc: number): void {
    this.pc = pc & 0x7fff;
  }
}

function createMockChannelHub() {
  const listeners = new Set<(ev: MessageEvent<unknown>) => void>();
  const makeEndpoint = (): BroadcastChannelLike => {
    const own = new Set<(ev: MessageEvent<unknown>) => void>();
    return {
      postMessage(message: unknown) {
        for (const fn of listeners) {
          if (!own.has(fn)) {
            fn({ data: message } as MessageEvent<unknown>);
          }
        }
      },
      addEventListener(_type, fn) {
        own.add(fn);
        listeners.add(fn);
      },
      removeEventListener(_type, fn) {
        own.delete(fn);
        listeners.delete(fn);
      },
      close() {
        for (const fn of own) listeners.delete(fn);
        own.clear();
      },
    };
  };
  return { makeEndpoint };
}

describe("host-bus: UrlRegisterBus, ClipboardForge & MultiWindowCavity", () => {
  it("UrlRegisterBus strictly throttles replaceState to >=250ms and never pollutes history", () => {
    const vm = new MockVm();
    let nowMs = 0;
    let hash = "";
    const replaceCalls: string[] = [];
    const hashListeners = new Set<() => void>();

    const bus = new UrlRegisterBus({
      vm,
      now: () => nowMs,
      history: {
        getHash: () => hash,
        replaceState: (_d, _u, url) => {
          hash = url;
          replaceCalls.push(url);
        },
        addHashChangeListener: (fn) => {
          hashListeners.add(fn);
          return () => hashListeners.delete(fn);
        },
      },
    });
    bus.attach(false);

    expect(formatRegisterHash({ pc: 0x004f, scaleLog10: 0, asemicByte: 0, polarityBit: 0 })).toBe(
      "#PC:004F|S:0.00|A:00|I:0",
    );

    expect(bus.syncState({ pc: 0x004f, scaleLog10: 0, asemicByte: 0, polarityBit: 0 })).toBe(true);
    nowMs = 100;
    expect(bus.syncState({ pc: 0x0050, scaleLog10: 0, asemicByte: 0, polarityBit: 0 })).toBe(false);
    nowMs = 249;
    expect(bus.syncState({ pc: 0x0051, scaleLog10: 0, asemicByte: 0, polarityBit: 0 })).toBe(false);
    nowMs = 250;
    expect(bus.syncState({ pc: 0x0052, scaleLog10: 1.25, asemicByte: 0x80, polarityBit: 1 })).toBe(
      true,
    );
    expect(replaceCalls).toEqual([
      "#PC:004F|S:0.00|A:00|I:0",
      "#PC:0052|S:1.25|A:80|I:1",
    ]);

    // Simulate user editing URL bar to #IRQ:0x200D=FFFF
    hash = "#IRQ:0x200D=FFFF";
    for (const fn of hashListeners) fn();
    expect(vm.ram[MMIO.POLARITY_INVERT]).toBe(0xffff);

    // Read-only MMIO (0x2015 HEAD_DX) must be rejected cleanly
    const parsed = parseHashDirectives("#IRQ:0x2015=1234|0x200A=7F00");
    expect(parsed.kind).toBe("irq");
    bus.applyHash("#IRQ:0x2015=1234|0x200A=7F00");
    expect(vm.ram[MMIO.HEAD_DX]).toBe(0);
    expect(vm.ram[MMIO.ASEMIC_ENTROPY]).toBe(0x7f00);

    bus.detach();
  });

  it("ClipboardForge maps Shannon entropy to TDSE V(x,y), safely bounds 0x6000 heap, and accumulates wear_level on copy", () => {
    const vm = new MockVm();
    let capturedPotential: Float32Array | null = null;
    let wearUpdates = 0;

    const forge = new ClipboardForge({
      vm,
      wearPerCopy: 0.12,
      copyRect: { x0: 0, y0: 0x60, width: 16, height: 2 },
      onPotentialInjected: (pot) => {
        capturedPotential = new Float32Array(pot);
      },
      onWearUpdated: () => {
        wearUpdates += 1;
      },
    });

    const lowEnt = analyzePayloadEntropy("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    const highEnt = analyzePayloadEntropy(
      "fn step_pde(p: &[f32], q: u16) -> f32 { (p[0] ^ q as f32) * 0.6929 + 3.1415926 }",
    );
    expect(lowEnt.shannonBitsPerByte).toBe(0);
    expect(highEnt.shannonBitsPerByte).toBeGreaterThan(4.0);

    // Oversized paste (> 7,168 words) must never overflow into 0x7C00 stack
    vm.ram[0x7c00] = 0xbeef;
    const huge = "天元一术".repeat(3000);
    forge.handlePasteText(huge);
    expect(vm.ram[0x7c00]).toBe(0xbeef);
    expect(vm.ram[CRDT_HEAP_START + CRDT_HEAP_WORDS - 1]).toBe(0);

    forge.handlePasteText("测圆海镜：洞渊九容");
    expect(capturedPotential).not.toBeNull();
    expect(capturedPotential!.length).toBe(TDSE_GRID_CELLS);
    expect(vm.ram[CRDT_HEAP_START]).toBe("测".charCodeAt(0));

    // Copy rubbing twice -> UTF-8 block matches & wear_level strictly accumulates
    const rubbed1 = forge.handleCopyRubbing();
    expect(rubbed1).toContain("测圆海镜：洞渊九容");
    expect(forge.wearMap[0x6000]).toBeCloseTo(0.12, 5);
    forge.handleCopyRubbing();
    expect(forge.wearMap[0x6000]).toBeCloseTo(0.24, 5);
    expect(wearUpdates).toBe(2);
  });

  it("MultiWindowCavity computes GlobalRect subtracting chrome, detects <120px adjacency, and elects Bully leader", () => {
    const rectA = computeGlobalRect({
      screenX: 100,
      screenY: 50,
      innerWidth: 800,
      innerHeight: 600,
      outerWidth: 816,
      outerHeight: 678,
    });
    expect(rectA).toEqual({ x: 108, y: 128, width: 800, height: 600 });

    const rectB = computeGlobalRect({
      screenX: 960,
      screenY: 50,
      innerWidth: 800,
      innerHeight: 600,
      outerWidth: 816,
      outerHeight: 678,
    });
    // Gap = 968 - (108 + 800) = 60px < 120px
    const adj = computeEdgeAdjacency(rectA, "peer-b", rectB, 120);
    expect(adj).not.toBeNull();
    expect(adj!.myEdge).toBe("right");
    expect(adj!.peerEdge).toBe("left");
    expect(adj!.gapPx).toBe(60);

    // Far window (>= 120px) must not couple
    const adjFar = computeEdgeAdjacency(rectA, "peer-far", { ...rectB, x: 1050 }, 120);
    expect(adjFar).toBeNull();

    // Bully leader election across 2 windows
    const hub = createMockChannelHub();
    let t = 1000;
    const winA = new MultiWindowCavity({
      peerId: "win-100",
      channel: hub.makeEndpoint(),
      storage: null,
      now: () => t,
      getWindowGeometry: () => ({
        screenX: 0,
        screenY: 0,
        innerWidth: 800,
        innerHeight: 600,
        outerWidth: 800,
        outerHeight: 640,
      }),
    });
    const winB = new MultiWindowCavity({
      peerId: "win-200",
      channel: hub.makeEndpoint(),
      storage: null,
      now: () => t,
      getWindowGeometry: () => ({
        screenX: 850,
        screenY: 0,
        innerWidth: 800,
        innerHeight: 600,
        outerWidth: 800,
        outerHeight: 640,
      }),
    });
    winA.start(false);
    winB.start(false);
    t += 200;
    winA.tickHeartbeat();
    winB.tickHeartbeat();

    expect(winB.isLeader).toBe(true);
    expect(winA.isLeader).toBe(false);
    expect(winA.currentLeaderId).toBe("win-200");
    expect(winA.getNeighbors()[0]?.gapPx).toBe(50);

    winA.stop();
    winB.stop();
  });
});
