import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NCA_CHANNELS,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  NCA_PARAM_COUNT,
  NCA_WEIGHTS_TOTAL_BYTES,
} from "@tianyuan/shared-abi";
import {
  makeNcaSeedState,
  parseNcaWeights,
  stepNcaCpu,
} from "../src/index.ts";

const WEIGHTS_DIR = resolve(import.meta.dirname, "../weights");
const WEIGHT_NAMES = ["song_caisson", "stele_lattice", "taiji_manifold"] as const;

describe("Pre-trained 16-channel NCA .nca.bin weight packs", () => {
  it("contains all 3 compact ~25KB .nca.bin weight packs with valid CRC32 and 6,256 params", () => {
    for (const name of WEIGHT_NAMES) {
      const filePath = resolve(WEIGHTS_DIR, `${name}.nca.bin`);
      expect(existsSync(filePath)).toBe(true);
      const raw = readFileSync(filePath);
      expect(raw.byteLength).toBe(NCA_WEIGHTS_TOTAL_BYTES);
      const parsed = parseNcaWeights(raw);
      expect(parsed.packed.length).toBe(NCA_PARAM_COUNT);
      expect(parsed.seedX).toBe(Math.floor(NCA_GRID_WIDTH / 2));
      expect(parsed.seedY).toBe(Math.floor(NCA_GRID_HEIGHT / 2));
    }
  });

  it("executes CPU reference stepNcaCpu deterministically with active growth from seed", () => {
    const raw = readFileSync(resolve(WEIGHTS_DIR, "song_caisson.nca.bin"));
    const weights = parseNcaWeights(raw);
    let state = makeNcaSeedState(NCA_GRID_WIDTH, NCA_GRID_HEIGHT, weights.seedX, weights.seedY);

    for (let step = 0; step < 10; step += 1) {
      state = stepNcaCpu(state, weights, step, 0x12345678, 0x9abcdef0);
    }

    let aliveCells = 0;
    for (let i = 0; i < NCA_GRID_WIDTH * NCA_GRID_HEIGHT; i += 1) {
      if ((state[i * NCA_CHANNELS + 3] ?? 0) > 0.1) aliveCells += 1;
    }
    expect(aliveCells).toBeGreaterThan(10);
  });
});
