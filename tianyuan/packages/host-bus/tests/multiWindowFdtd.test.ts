import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AcousticInstrument,
  FDTD_EDGE_LEFT,
  FDTD_EDGE_MAX_LEN,
  FDTD_EDGE_RIGHT,
  FDTD_GRID_HEIGHT,
  FDTD_INTERIOR_X_MAX,
  FDTD_INTERIOR_X_MIN,
  FDTD_PHYSICS_RATE_HZ,
  packAcousticControl,
  packAcousticPosition,
} from "@tianyuan/shared-abi";
import type { FdtdWasmExports } from "../../audio-fdtd/src/fdtdWorklet.ts";
import {
  AcousticGapDelayLine,
  MultiWindowCavity,
  type BroadcastChannelLike,
} from "../src/index.ts";

const wasmPath = fileURLToPath(new URL("../../audio-fdtd/pkg/audio_fdtd.wasm", import.meta.url));
const wasmBytes = readFileSync(wasmPath);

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

describe("multi-window cross-desktop FDTD acoustic wave propagation", () => {
  it("transmits an acoustic pulse from left window across desktop gap to right window at theoretical delay delta_t = delta_x / c (< 5% error)", async () => {
    const mod = await WebAssembly.compile(wasmBytes);
    const instA = await WebAssembly.instantiate(mod, {});
    const instB = await WebAssembly.instantiate(mod, {});
    const wasmA = instA.exports as unknown as FdtdWasmExports;
    const wasmB = instB.exports as unknown as FdtdWasmExports;

    wasmA.fdtd_init(48_000);
    wasmB.fdtd_init(48_000);
    // Use clean lossless open medium with known Courant number lambda = 0.625 (Q8.8 = 160)
    const lambda = 160 / 256; // 0.625 cells / physics step
    wasmA.fdtd_set_wave_c_q88(160);
    wasmB.fdtd_set_wave_c_q88(160);
    wasmA.fdtd_set_damping_q88(0);
    wasmB.fdtd_set_damping_q88(0);
    wasmA.fdtd_set_coupled_edges(FDTD_EDGE_RIGHT);
    wasmB.fdtd_set_coupled_edges(FDTD_EDGE_LEFT);

    const outPA = new Float32Array(wasmA.memory.buffer, wasmA.fdtd_edge_out_p_ptr(), FDTD_EDGE_MAX_LEN);
    const outVnA = new Float32Array(wasmA.memory.buffer, wasmA.fdtd_edge_out_vn_ptr(), FDTD_EDGE_MAX_LEN);
    const inPB = new Float32Array(wasmB.memory.buffer, wasmB.fdtd_edge_in_p_ptr(), FDTD_EDGE_MAX_LEN);
    const inVnB = new Float32Array(wasmB.memory.buffer, wasmB.fdtd_edge_in_vn_ptr(), FDTD_EDGE_MAX_LEN);

    const hub = createMockChannelHub();
    const gapPx = 64; // < 120px physical desktop gap between windows
    const cellsPerPx = 0.2; // 160 cells / 800 px = 0.2 cells/px
    const gapCells = gapPx * cellsPerPx; // 12.8 grid cells
    const gapDelay = new AcousticGapDelayLine(256, FDTD_EDGE_MAX_LEN);
    const delayedP = new Float32Array(FDTD_EDGE_MAX_LEN);
    const delayedVn = new Float32Array(FDTD_EDGE_MAX_LEN);

    let timeMs = 1000;
    const cavA = new MultiWindowCavity({
      peerId: "win-left",
      channel: hub.makeEndpoint(),
      storage: null,
      now: () => timeMs,
      getWindowGeometry: () => ({
        screenX: 0,
        screenY: 0,
        innerWidth: 800,
        innerHeight: 600,
        outerWidth: 800,
        outerHeight: 600,
      }),
    });
    const cavB = new MultiWindowCavity({
      peerId: "win-right",
      channel: hub.makeEndpoint(),
      storage: null,
      now: () => timeMs,
      getWindowGeometry: () => ({
        screenX: 800 + gapPx,
        screenY: 0,
        innerWidth: 800,
        innerHeight: 600,
        outerWidth: 800,
        outerHeight: 600,
      }),
      onFdtdStrip: (adj, p, vn) => {
        gapDelay.push(p, vn);
        const gapSteps = (adj.gapPx * cellsPerPx) / lambda;
        gapDelay.readDelayed(gapSteps, delayedP, delayedVn, FDTD_GRID_HEIGHT);
        inPB.set(delayedP);
        inVnB.set(delayedVn);
        wasmB.fdtd_inject_edge(FDTD_EDGE_LEFT, FDTD_GRID_HEIGHT, adj.offsetCells);
      },
    });

    cavA.start(false);
    cavB.start(false);
    timeMs += 150;
    cavA.tickHeartbeat();
    cavB.tickHeartbeat();

    const neighborsA = cavA.getNeighbors();
    expect(neighborsA).toHaveLength(1);
    const adjAB = neighborsA[0]!;
    expect(adjAB.gapPx).toBe(gapPx);

    // Trigger Dirac impulse in Left Window at (x=133, y=40), 20 cells from right interior edge (153)
    const srcX = 133;
    const srcY = 40;
    const rxX = 26; // 20 cells inside Right Window from left interior edge (6)
    const rxY = 40;
    const ctrl = packAcousticControl(AcousticInstrument.DIRAC_IMPULSE, 0, 0, 1, 3);
    const pos = packAcousticPosition(srcX, srcY);
    wasmA.fdtd_trigger_excitation(ctrl, pos, 0);

    const dLeft = FDTD_INTERIOR_X_MAX - srcX; // 20 cells
    const dRight = rxX - FDTD_INTERIOR_X_MIN; // 20 cells
    const totalDeltaX = dLeft + gapCells + dRight; // 52.8 cells
    const theoreticalSteps = totalDeltaX / lambda; // 84.48 steps
    const theoreticalTimeSec = theoreticalSteps / FDTD_PHYSICS_RATE_HZ;

    const totalSteps = 180;
    const rxTrace = new Float32Array(totalSteps);
    for (let step = 0; step < totalSteps; step += 1) {
      wasmA.fdtd_step_once();
      wasmA.fdtd_extract_edge(FDTD_EDGE_RIGHT);
      cavA.sendFdtdStrip(adjAB, outPA, outVnA, step);
      wasmB.fdtd_step_once();
      rxTrace[step] = wasmB.fdtd_sample_bilinear(rxX, rxY);
    }

    // Find peak arrival step of the diffracted wavefront in Right Window
    let peakVal = 0;
    let peakStep = -1;
    for (let step = 0; step < totalSteps; step += 1) {
      const a = Math.abs(rxTrace[step] ?? 0);
      if (a > peakVal) {
        peakVal = a;
        peakStep = step;
      }
    }
    expect(peakVal).toBeGreaterThan(1e-4);

    const measuredTimeSec = peakStep / FDTD_PHYSICS_RATE_HZ;
    const relError = Math.abs(measuredTimeSec - theoreticalTimeSec) / theoreticalTimeSec;
    console.info(
      `[multi-window FDTD] theoretical=${(theoreticalTimeSec * 1000).toFixed(3)}ms (${theoreticalSteps.toFixed(1)} steps), measured=${(measuredTimeSec * 1000).toFixed(3)}ms (step ${peakStep}), relErr=${(relError * 100).toFixed(2)}%`,
    );
    expect(relError).toBeLessThan(0.05);

    cavA.stop();
    cavB.stop();
  });
});
