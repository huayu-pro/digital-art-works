import { SpscRingBuffer } from "@tianyuan/shared-abi";
import { MicFeedbackSuppressor } from "./micFdtdInjector.ts";

interface InitMsg {
  readonly type: "init";
  readonly rawRingBuffer: SharedArrayBuffer;
  readonly outRingBuffer: SharedArrayBuffer;
  readonly sampleRate: number;
  readonly physicsRateHz: number;
}

interface DuckMsg {
  readonly type: "duck";
  readonly speakerDuckRms: number;
}

let rawRing: SpscRingBuffer | null = null;
let outRing: SpscRingBuffer | null = null;
let suppressor: MicFeedbackSuppressor | null = null;
let speakerDuckRms = 0;
let resampleStep = 0.5;
let resamplePhase = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const inBytes = new Uint8Array(256 * 4);
const inF32 = new Float32Array(inBytes.buffer);
const condF32 = new Float32Array(256);
const outBytes = new Uint8Array(256 * 4);
const outF32 = new Float32Array(outBytes.buffer);

function pump(): void {
  if (rawRing === null || outRing === null || suppressor === null) return;
  const avail = Math.floor(rawRing.availableToRead() / 4);
  if (avail < 32) return;
  const count = Math.min(256, avail);
  const readBytes = rawRing.read(inBytes.subarray(0, count * 4));
  const got = Math.floor(readBytes / 4);
  if (got <= 0) return;

  const rms = suppressor.processBlock(inF32.subarray(0, got), condF32, speakerDuckRms);
  let outCount = 0;
  for (let i = 0; i < got; i += 1) {
    resamplePhase += resampleStep;
    if (resamplePhase >= 1.0) {
      resamplePhase -= 1.0;
      outF32[outCount] = condF32[i] ?? 0;
      outCount += 1;
    }
  }
  if (outCount > 0) {
    outRing.write(outBytes.subarray(0, outCount * 4));
  }
  self.postMessage({ type: "rms", rms });
}

self.onmessage = (ev: MessageEvent<InitMsg | DuckMsg>) => {
  const msg = ev.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "duck") {
    speakerDuckRms = msg.speakerDuckRms;
    return;
  }
  if (msg.type === "init") {
    rawRing = new SpscRingBuffer(msg.rawRingBuffer);
    outRing = new SpscRingBuffer(msg.outRingBuffer);
    suppressor = new MicFeedbackSuppressor({ sampleRate: msg.sampleRate });
    resampleStep = msg.physicsRateHz / Math.max(8_000, msg.sampleRate);
    if (timer !== null) clearInterval(timer);
    timer = setInterval(pump, 5);
  }
};
