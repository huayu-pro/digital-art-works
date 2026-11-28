import {
  NCA_ALIVE_THRESHOLD_DEFAULT,
  NCA_B1_FLOATS,
  NCA_CHANNELS,
  NCA_FIRE_RATE_DEFAULT,
  NCA_GRID_CELLS,
  NCA_GRID_HEIGHT,
  NCA_GRID_WIDTH,
  NCA_HIDDEN_DIM,
  NCA_PARAM_COUNT,
  NCA_PERCEPTION_CHANNELS,
  NCA_W1_FLOATS,
  NCA_W2_FLOATS,
  NCA_WEIGHTS_HEADER_BYTES,
  NCA_WEIGHTS_MAGIC,
  NCA_WEIGHTS_PAYLOAD_BYTES,
  NCA_WEIGHTS_TOTAL_BYTES,
  NCA_WEIGHTS_VERSION,
} from "@tianyuan/shared-abi";

export interface NcaWeights {
  readonly version: number;
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly seedX: number;
  readonly seedY: number;
  readonly crc32: number;
  /** Packed Float32Array(6256): W1[96,48], b1[96], W2_T[96,16], b2[16]. */
  readonly packed: Float32Array<ArrayBuffer>;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (CRC32_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function parseNcaWeights(buffer: ArrayBuffer | Uint8Array): NcaWeights {
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : new Uint8Array(buffer);
  if (bytes.byteLength !== NCA_WEIGHTS_TOTAL_BYTES) {
    throw new Error(
      `Invalid .nca.bin size: expected ${NCA_WEIGHTS_TOTAL_BYTES} bytes, got ${bytes.byteLength}`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== NCA_WEIGHTS_MAGIC) {
    throw new Error(`Invalid .nca.bin magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint32(4, true);
  if (version !== NCA_WEIGHTS_VERSION) {
    throw new Error(`Unsupported .nca.bin version: ${version}`);
  }
  const channels = view.getUint32(8, true);
  const perceptionChannels = view.getUint32(12, true);
  const hiddenDim = view.getUint32(16, true);
  const paramCount = view.getUint32(20, true);
  if (
    channels !== NCA_CHANNELS ||
    perceptionChannels !== NCA_PERCEPTION_CHANNELS ||
    hiddenDim !== NCA_HIDDEN_DIM ||
    paramCount !== NCA_PARAM_COUNT
  ) {
    throw new Error(
      `Incompatible NCA architecture (${channels}, ${perceptionChannels}, ${hiddenDim}, ${paramCount})`,
    );
  }

  const targetWidth = view.getUint32(24, true);
  const targetHeight = view.getUint32(28, true);
  const expectedCrc = view.getUint32(32, true);
  const seedX = view.getUint32(36, true);
  const seedY = view.getUint32(40, true);

  const payloadBytes = bytes.subarray(
    NCA_WEIGHTS_HEADER_BYTES,
    NCA_WEIGHTS_HEADER_BYTES + NCA_WEIGHTS_PAYLOAD_BYTES,
  );
  const actualCrc = computeCrc32(payloadBytes);
  if (actualCrc !== expectedCrc) {
    throw new Error(
      `Corrupt .nca.bin CRC32: expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)}`,
    );
  }

  const packed = new Float32Array(new ArrayBuffer(NCA_WEIGHTS_PAYLOAD_BYTES));
  for (let i = 0; i < NCA_PARAM_COUNT; i += 1) {
    const val = view.getFloat32(NCA_WEIGHTS_HEADER_BYTES + i * 4, true);
    if (!Number.isFinite(val)) {
      throw new Error(`Non-finite NCA weight at index ${i}`);
    }
    packed[i] = val;
  }

  return {
    version,
    targetWidth,
    targetHeight,
    seedX,
    seedY,
    crc32: actualCrc,
    packed,
  };
}

export function makeNcaSeedState(
  width = NCA_GRID_WIDTH,
  height = NCA_GRID_HEIGHT,
  seedX = Math.floor(width / 2),
  seedY = Math.floor(height / 2),
): Float32Array<ArrayBuffer> {
  const state = new Float32Array(new ArrayBuffer(width * height * NCA_CHANNELS * 4));
  if (seedX >= 0 && seedX < width && seedY >= 0 && seedY < height) {
    const base = (seedY * width + seedX) * NCA_CHANNELS;
    for (let c = 3; c < NCA_CHANNELS; c += 1) {
      state[base + c] = 1.0;
    }
  }
  return state;
}

export function computeNcaIoU(
  a: Float32Array,
  b: Float32Array,
  alphaThreshold = 0.5,
  cells = NCA_GRID_CELLS,
): number {
  let intersection = 0;
  let union = 0;
  for (let i = 0; i < cells; i += 1) {
    const ma = (a[i * NCA_CHANNELS + 3] ?? 0) > alphaThreshold;
    const mb = (b[i * NCA_CHANNELS + 3] ?? 0) > alphaThreshold;
    if (ma && mb) intersection += 1;
    if (ma || mb) union += 1;
  }
  return union === 0 ? 1.0 : intersection / union;
}

export function computeNcaVisibleRmse(
  a: Float32Array,
  b: Float32Array,
  cells = NCA_GRID_CELLS,
): number {
  let sqSum = 0;
  for (let i = 0; i < cells; i += 1) {
    const base = i * NCA_CHANNELS;
    for (let c = 0; c < 4; c += 1) {
      const d = (a[base + c] ?? 0) - (b[base + c] ?? 0);
      sqSum += d * d;
    }
  }
  return Math.sqrt(sqSum / (cells * 4));
}

/** Bit-exact CPU match to `pcg_hash_f32` in `nca_step.wgsl`. */
export function pcgHashWgslF32(
  cellIdx: number,
  stepIdx: number,
  seedLo: number,
  seedHi: number,
): number {
  let lo = (cellIdx ^ seedLo ^ Math.imul(stepIdx, 0x9e3779b9)) >>> 0;
  let hi = (Math.imul(cellIdx, 0x85ebca6b) ^ seedHi ^ Math.imul((stepIdx + 1) >>> 0, 0xc2b2ae35)) >>> 0;
  lo = Math.imul(lo ^ (lo >>> 16), 0x7feb352d) >>> 0;
  hi = Math.imul(hi ^ (hi >>> 15), 0x846ca68b) >>> 0;
  const mixed = Math.imul(lo ^ hi ^ (lo >>> 16) ^ (hi >>> 13), 0x27d4eb2d) >>> 0;
  const finalBits = (mixed ^ (mixed >>> 15)) >>> 0;
  return (finalBits & 0x00ffffff) * (1.0 / 16777216.0);
}

/** Reference CPU stepper matching `nca_step.wgsl` semantics for parity verification. */
export function stepNcaCpu(
  stateIn: Float32Array,
  weights: NcaWeights,
  stepIndex: number,
  seedLo: number,
  seedHi: number,
  fireRate = NCA_FIRE_RATE_DEFAULT,
  aliveThreshold = NCA_ALIVE_THRESHOLD_DEFAULT,
  stepScale = 1.0,
  width = NCA_GRID_WIDTH,
  height = NCA_GRID_HEIGHT,
): Float32Array<ArrayBuffer> {
  const cells = width * height;
  const mid = new Float32Array(new ArrayBuffer(cells * NCA_CHANNELS * 4));
  const out = new Float32Array(new ArrayBuffer(cells * NCA_CHANNELS * 4));
  const w = weights.packed;
  const b1Offset = NCA_W1_FLOATS;
  const w2Offset = b1Offset + NCA_B1_FLOATS;
  const b2Offset = w2Offset + NCA_W2_FLOATS;
  const perception = new Float32Array(NCA_PERCEPTION_CHANNELS);

  const sample = (x: number, y: number, c: number): number => {
    if (x < 0 || x >= width || y < 0 || y >= height) return 0;
    return stateIn[(y * width + x) * NCA_CHANNELS + c] ?? 0;
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cellIdx = y * width + x;
      const base = cellIdx * NCA_CHANNELS;

      let maxAlpha = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          maxAlpha = Math.max(maxAlpha, sample(x + dx, y + dy, 3));
        }
      }
      if (maxAlpha <= aliveThreshold) {
        continue;
      }

      const randU = pcgHashWgslF32(cellIdx, stepIndex, seedLo, seedHi);
      if (randU >= fireRate) {
        for (let c = 0; c < NCA_CHANNELS; c += 1) {
          mid[base + c] = stateIn[base + c] ?? 0;
        }
        continue;
      }

      for (let c = 0; c < NCA_CHANNELS; c += 1) {
        const tl = sample(x - 1, y - 1, c);
        const tc = sample(x, y - 1, c);
        const tr = sample(x + 1, y - 1, c);
        const ml = sample(x - 1, y, c);
        const mc = sample(x, y, c);
        const mr = sample(x + 1, y, c);
        const bl = sample(x - 1, y + 1, c);
        const bc = sample(x, y + 1, c);
        const br = sample(x + 1, y + 1, c);
        perception[c] = mc;
        perception[16 + c] = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * 0.125;
        perception[32 + c] = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * 0.125;
      }

      for (let c = 0; c < NCA_CHANNELS; c += 1) {
        mid[base + c] = (stateIn[base + c] ?? 0) + (w[b2Offset + c] ?? 0) * stepScale;
      }
      for (let h = 0; h < NCA_HIDDEN_DIM; h += 1) {
        let acc = w[b1Offset + h] ?? 0;
        const w1Row = h * NCA_PERCEPTION_CHANNELS;
        for (let p = 0; p < NCA_PERCEPTION_CHANNELS; p += 1) {
          acc += (w[w1Row + p] ?? 0) * (perception[p] ?? 0);
        }
        if (acc > 0) {
          const w2Row = w2Offset + h * NCA_CHANNELS;
          for (let c = 0; c < NCA_CHANNELS; c += 1) {
            mid[base + c] = (mid[base + c] ?? 0) + acc * (w[w2Row + c] ?? 0) * stepScale;
          }
        }
      }
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let postMax = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          postMax = Math.max(postMax, mid[(ny * width + nx) * NCA_CHANNELS + 3] ?? 0);
        }
      }
      if (postMax > aliveThreshold) {
        const base = (y * width + x) * NCA_CHANNELS;
        for (let c = 0; c < NCA_CHANNELS; c += 1) {
          out[base + c] = mid[base + c] ?? 0;
        }
      }
    }
  }

  return out;
}
