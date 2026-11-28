import { SpscRingBuffer } from "@tianyuan/shared-abi";

interface WorkletBase {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

interface WorkletScope {
  AudioWorkletProcessor?: new () => WorkletBase;
  registerProcessor?: (name: string, ctor: new () => WorkletBase) => void;
}

const scope = globalThis as unknown as WorkletScope;

if (typeof scope.AudioWorkletProcessor === "function" && typeof scope.registerProcessor === "function") {
  class MicCaptureProcessor extends scope.AudioWorkletProcessor {
    private ring: SpscRingBuffer | null = null;
    private disposed = false;
    private readonly scratchBytes = new Uint8Array(128 * 4);
    private readonly scratchF32 = new Float32Array(this.scratchBytes.buffer);

    public constructor() {
      super();
      this.port.onmessage = (ev: MessageEvent<{ readonly type: string; readonly rawRingBuffer?: SharedArrayBuffer }>) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === "dispose") {
          this.disposed = true;
          this.ring = null;
        } else if (msg.type === "init" && msg.rawRingBuffer) {
          this.ring = new SpscRingBuffer(msg.rawRingBuffer);
        }
      };
    }

    public override process(inputs: Float32Array[][]): boolean {
      if (this.disposed) return false;
      const ch0 = inputs[0]?.[0];
      if (!ch0 || this.ring === null) return true;
      const n = Math.min(128, ch0.length);
      for (let i = 0; i < n; i += 1) {
        this.scratchF32[i] = ch0[i] ?? 0;
      }
      this.ring.write(this.scratchBytes.subarray(0, n * 4));
      return true;
    }
  }

  scope.registerProcessor("tianyuan-mic-capture", MicCaptureProcessor);
}
