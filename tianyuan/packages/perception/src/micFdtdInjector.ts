import { FDTD_PHYSICS_RATE_HZ, SpscRingBuffer } from "@tianyuan/shared-abi";

export interface MicSuppressorOptions {
  readonly sampleRate?: number;
  readonly highPassHz?: number;
  readonly gateOpenThreshold?: number;
  readonly gateCloseThreshold?: number;
  readonly maxOutputAmplitude?: number;
  readonly notchQ?: number;
}

const FFT_SIZE = 256;
const MAX_NOTCHES = 4;

/**
 * Zero-allocation anti-howling & safe-limiting DSP chain:
 *  1. 2nd-order Butterworth High-Pass Filter (default 120 Hz)
 *  2. Hysteretic Noise Gate
 *  3. 256-pt Radix-2 FFT PAPR Howling Detector + 4-band Adaptive Biquad Notch (Q=18)
 *  4. Speaker-RMS Ducking + `tanh` Soft Limiter (`[-0.35, 0.35]`)
 */
export class MicFeedbackSuppressor {
  public readonly sampleRate: number;
  private readonly gateOpen: number;
  private readonly gateClose: number;
  private readonly maxAmp: number;
  private readonly notchQ: number;

  // 2nd-order Butterworth HPF coefficients & state
  private readonly hpB0: number;
  private readonly hpB1: number;
  private readonly hpB2: number;
  private readonly hpA1: number;
  private readonly hpA2: number;
  private hpX1 = 0;
  private hpX2 = 0;
  private hpY1 = 0;
  private hpY2 = 0;

  // Noise gate envelope
  private gateGain = 0;
  private envRms = 0;

  // Adaptive notch filter bank (4 biquads)
  private readonly notchActive = new Uint8Array(MAX_NOTCHES);
  private readonly notchFreqHz = new Float32Array(MAX_NOTCHES);
  private readonly notchB0 = new Float32Array(MAX_NOTCHES);
  private readonly notchB1 = new Float32Array(MAX_NOTCHES);
  private readonly notchB2 = new Float32Array(MAX_NOTCHES);
  private readonly notchA1 = new Float32Array(MAX_NOTCHES);
  private readonly notchA2 = new Float32Array(MAX_NOTCHES);
  private readonly notchZ1 = new Float32Array(MAX_NOTCHES);
  private readonly notchZ2 = new Float32Array(MAX_NOTCHES);
  private nextNotchSlot = 0;

  // Pre-allocated 256-pt FFT analysis buffers
  private readonly fftRing = new Float32Array(FFT_SIZE);
  private fftWriteIdx = 0;
  private readonly fftRe = new Float32Array(FFT_SIZE);
  private readonly fftIm = new Float32Array(FFT_SIZE);
  private readonly hann = new Float32Array(FFT_SIZE);
  private readonly fftCos = new Float32Array(FFT_SIZE / 2);
  private readonly fftSin = new Float32Array(FFT_SIZE / 2);
  private readonly bitRev = new Uint16Array(FFT_SIZE);
  private candidateBin = -1;
  private candidateStreak = 0;

  private lastRms = 0;

  public constructor(options: MicSuppressorOptions = {}) {
    this.sampleRate = Math.max(8_000, options.sampleRate ?? 48_000);
    const hpHz = Math.max(40, Math.min(500, options.highPassHz ?? 120));
    this.gateOpen = options.gateOpenThreshold ?? 0.008;
    this.gateClose = options.gateCloseThreshold ?? 0.004;
    this.maxAmp = Math.max(0.05, Math.min(0.5, options.maxOutputAmplitude ?? 0.35));
    this.notchQ = Math.max(6, options.notchQ ?? 18);

    // Compute 2nd-order Butterworth HPF
    const w0 = (2 * Math.PI * hpHz) / this.sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / Math.SQRT2;
    const a0 = 1 + alpha;
    this.hpB0 = (1 + cosW0) / 2 / a0;
    this.hpB1 = -(1 + cosW0) / a0;
    this.hpB2 = (1 + cosW0) / 2 / a0;
    this.hpA1 = (-2 * cosW0) / a0;
    this.hpA2 = (1 - alpha) / a0;

    for (let i = 0; i < MAX_NOTCHES; i += 1) {
      this.notchB0[i] = 1;
    }

    for (let i = 0; i < FFT_SIZE; i += 1) {
      this.hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
      let x = i;
      let r = 0;
      for (let b = 0; b < 8; b += 1) {
        r = (r << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = r;
    }
    for (let i = 0; i < FFT_SIZE / 2; i += 1) {
      const ang = (-2 * Math.PI * i) / FFT_SIZE;
      this.fftCos[i] = Math.cos(ang);
      this.fftSin[i] = Math.sin(ang);
    }
  }

  public get rms(): number {
    return this.lastRms;
  }

  public get activeNotchFrequencies(): number[] {
    const freqs: number[] = [];
    for (let i = 0; i < MAX_NOTCHES; i += 1) {
      if (this.notchActive[i]) {
        freqs.push(this.notchFreqHz[i] ?? 0);
      }
    }
    return freqs;
  }

  public lockNotch(freqHz: number): void {
    const clamped = Math.max(150, Math.min(this.sampleRate * 0.45, freqHz));
    // Avoid duplicating an existing close notch
    for (let i = 0; i < MAX_NOTCHES; i += 1) {
      if (this.notchActive[i] && Math.abs((this.notchFreqHz[i] ?? 0) - clamped) < 60) {
        return;
      }
    }
    const slot = this.nextNotchSlot;
    this.nextNotchSlot = (this.nextNotchSlot + 1) % MAX_NOTCHES;

    const w0 = (2 * Math.PI * clamped) / this.sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * this.notchQ);
    const a0 = 1 + alpha;

    this.notchActive[slot] = 1;
    this.notchFreqHz[slot] = clamped;
    this.notchB0[slot] = 1 / a0;
    this.notchB1[slot] = (-2 * cosW0) / a0;
    this.notchB2[slot] = 1 / a0;
    this.notchA1[slot] = (-2 * cosW0) / a0;
    this.notchA2[slot] = (1 - alpha) / a0;
    this.notchZ1[slot] = 0;
    this.notchZ2[slot] = 0;
  }

  private analyzeSpectrumForHowling(): void {
    for (let i = 0; i < FFT_SIZE; i += 1) {
      const rev = this.bitRev[i] ?? 0;
      const sample = this.fftRing[(this.fftWriteIdx + rev) & (FFT_SIZE - 1)] ?? 0;
      this.fftRe[i] = sample * (this.hann[rev] ?? 1);
      this.fftIm[i] = 0;
    }

    for (let size = 2; size <= FFT_SIZE; size <<= 1) {
      const half = size >> 1;
      const stride = FFT_SIZE / size;
      for (let i = 0; i < FFT_SIZE; i += size) {
        for (let k = 0; k < half; k += 1) {
          const wIdx = k * stride;
          const wr = this.fftCos[wIdx] ?? 1;
          const wi = this.fftSin[wIdx] ?? 0;
          const even = i + k;
          const odd = even + half;
          const or = this.fftRe[odd] ?? 0;
          const oi = this.fftIm[odd] ?? 0;
          const tr = or * wr - oi * wi;
          const ti = or * wi + oi * wr;
          this.fftRe[odd] = (this.fftRe[even] ?? 0) - tr;
          this.fftIm[odd] = (this.fftIm[even] ?? 0) - ti;
          this.fftRe[even] = (this.fftRe[even] ?? 0) + tr;
          this.fftIm[even] = (this.fftIm[even] ?? 0) + ti;
        }
      }
    }

    const minBin = Math.max(2, Math.ceil((180 * FFT_SIZE) / this.sampleRate));
    const maxBin = Math.min(FFT_SIZE / 2 - 2, Math.floor((6000 * FFT_SIZE) / this.sampleRate));
    let sumPow = 0;
    let peakPow = 0;
    let peakBin = -1;
    let bins = 0;

    for (let b = minBin; b <= maxBin; b += 1) {
      const re = this.fftRe[b] ?? 0;
      const im = this.fftIm[b] ?? 0;
      const p = re * re + im * im;
      sumPow += p;
      bins += 1;
      if (p > peakPow) {
        peakPow = p;
        peakBin = b;
      }
    }

    const avgPow = sumPow / Math.max(1, bins);
    // Peak-to-average power ratio > 18 (~12.5 dB) indicates narrowband howling resonance
    if (peakBin > 0 && avgPow > 1e-10 && peakPow / avgPow > 18.0) {
      if (Math.abs(peakBin - this.candidateBin) <= 1) {
        this.candidateStreak += 1;
        if (this.candidateStreak >= 3) {
          this.lockNotch((peakBin * this.sampleRate) / FFT_SIZE);
          this.candidateStreak = 0;
        }
      } else {
        this.candidateBin = peakBin;
        this.candidateStreak = 1;
      }
    } else {
      this.candidateStreak = 0;
    }
  }

  /**
   * Condition `input` block into `output` in-place/pre-allocated with zero heap allocations.
   */
  public processBlock(
    input: Float32Array,
    output: Float32Array,
    speakerDuckRms = 0,
  ): number {
    const n = Math.min(input.length, output.length);
    let sumSq = 0;
    const duck = 1.0 / (1.0 + Math.max(0, speakerDuckRms) * 6.0);

    for (let i = 0; i < n; i += 1) {
      const raw = input[i] ?? 0;
      const x = Number.isFinite(raw) ? raw : 0;

      // 1. 120 Hz 2nd-order Butterworth High-Pass Filter
      let y =
        this.hpB0 * x +
        this.hpB1 * this.hpX1 +
        this.hpB2 * this.hpX2 -
        this.hpA1 * this.hpY1 -
        this.hpA2 * this.hpY2;
      this.hpX2 = this.hpX1;
      this.hpX1 = x;
      this.hpY2 = this.hpY1;
      this.hpY1 = y;

      // 2. Adaptive Narrowband Feedback Notch Filters
      for (let s = 0; s < MAX_NOTCHES; s += 1) {
        if (this.notchActive[s]) {
          const outN = (this.notchB0[s] ?? 1) * y + (this.notchZ1[s] ?? 0);
          this.notchZ1[s] =
            (this.notchB1[s] ?? 0) * y - (this.notchA1[s] ?? 0) * outN + (this.notchZ2[s] ?? 0);
          this.notchZ2[s] = (this.notchB2[s] ?? 0) * y - (this.notchA2[s] ?? 0) * outN;
          y = outN;
        }
      }

      // Feed howling detector ring
      this.fftRing[this.fftWriteIdx] = y;
      this.fftWriteIdx = (this.fftWriteIdx + 1) & (FFT_SIZE - 1);
      if (this.fftWriteIdx === 0) {
        this.analyzeSpectrumForHowling();
      }

      // 3. Hysteretic Noise Gate
      this.envRms = 0.995 * this.envRms + 0.005 * Math.abs(y);
      const targetGate =
        this.envRms >= this.gateOpen
          ? 1.0
          : this.envRms <= this.gateClose
            ? 0.0
            : this.gateGain;
      this.gateGain += (targetGate - this.gateGain) * 0.02;

      // 4. Speaker Ducking + tanh Soft Limiter
      const scaled = y * this.gateGain * duck;
      const limited = Math.tanh(scaled / this.maxAmp) * this.maxAmp;
      output[i] = limited;
      sumSq += limited * limited;
    }

    this.lastRms = n > 0 ? Math.sqrt(sumSq / n) : 0;
    return this.lastRms;
  }
}

export type MicInjectorStatus = "idle" | "starting" | "active" | "degraded";

export interface MicFdtdInjectorOptions {
  readonly sourceX?: number;
  readonly sourceY?: number;
  readonly onConditionedSamples?: (samples24k: Float32Array, rms: number) => void;
  readonly onStatusChanged?: (status: MicInjectorStatus, reason?: string) => void;
}

/**
 * Local Privacy-Safe Microphone-to-FDTD Acoustic Source Injector:
 * - Strictly requires `{ userGesture: true }` before calling `getUserMedia`
 * - Zero direct speaker pass-through (`micCaptureWorklet` has `numberOfOutputs: 0`)
 * - Processes audio in an isolated Web Worker with `MicFeedbackSuppressor`
 * - Feeds bounded 24 kHz PCM source term `S(x,y,t)` into the 2D FDTD wave PDE
 */
export class MicFdtdInjector {
  private readonly options: MicFdtdInjectorOptions;
  private sourceX: number;
  private sourceY: number;

  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private worker: Worker | null = null;

  private readonly rawRingBuffer: SharedArrayBuffer;
  private readonly outRingBuffer: SharedArrayBuffer;
  private readonly outRing: SpscRingBuffer;
  private readonly drainBytes = new Uint8Array(512);
  private readonly drainFloats = new Float32Array(this.drainBytes.buffer);
  private readonly syntheticSuppressor = new MicFeedbackSuppressor({ sampleRate: 48_000 });
  private readonly syntheticOut = new Float32Array(256);

  private status: MicInjectorStatus = "idle";
  private lastReason = "";
  private latestRms = 0;
  private speakerDuckRms = 0;

  public constructor(options: MicFdtdInjectorOptions = {}) {
    this.options = options;
    this.sourceX = options.sourceX ?? 80;
    this.sourceY = options.sourceY ?? 40;
    this.rawRingBuffer =
      typeof SharedArrayBuffer !== "undefined"
        ? new SharedArrayBuffer(16 + 32_768)
        : (new ArrayBuffer(16 + 32_768) as unknown as SharedArrayBuffer);
    this.outRingBuffer =
      typeof SharedArrayBuffer !== "undefined"
        ? new SharedArrayBuffer(16 + 32_768)
        : (new ArrayBuffer(16 + 32_768) as unknown as SharedArrayBuffer);
    this.outRing = new SpscRingBuffer(this.outRingBuffer);
  }

  public get currentStatus(): MicInjectorStatus {
    return this.status;
  }

  public get statusReason(): string {
    return this.lastReason;
  }

  public get rms(): number {
    return this.latestRms;
  }

  public get rmsU16(): number {
    return Math.round(Math.min(1, this.latestRms * 3.0) * 0xffff) & 0xffff;
  }

  public setSourcePosition(gridX: number, gridY: number): void {
    this.sourceX = Math.max(6, Math.min(153, gridX | 0));
    this.sourceY = Math.max(6, Math.min(73, gridY | 0));
  }

  public setSpeakerDuckRms(rms: number): void {
    this.speakerDuckRms = Number.isFinite(rms) ? Math.max(0, rms) : 0;
    this.worker?.postMessage({ type: "duck", speakerDuckRms: this.speakerDuckRms });
  }

  private setStatus(status: MicInjectorStatus, reason = ""): void {
    this.status = status;
    this.lastReason = reason;
    this.options.onStatusChanged?.(status, reason);
  }

  /**
   * Explicitly enable microphone FDTD injection.
   * NEVER auto-requested; silently degrades on permission denial or missing hardware.
   */
  public async enable(opts: { readonly userGesture: boolean }): Promise<MicInjectorStatus> {
    if (!opts.userGesture) {
      this.setStatus("degraded", "explicit user gesture required");
      return this.status;
    }
    if (this.status === "active" || this.status === "starting") {
      return this.status;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      this.setStatus("degraded", "mediaDevices.getUserMedia unavailable");
      return this.status;
    }

    this.setStatus("starting");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });
    } catch (err) {
      this.setStatus(
        "degraded",
        err instanceof Error ? err.message : "microphone permission denied",
      );
      return this.status;
    }

    try {
      const AudioCtx =
        globalThis.AudioContext ??
        (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error("AudioContext unavailable");
      }
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }
      await this.audioCtx.audioWorklet.addModule(
        new URL("./micCaptureWorklet.ts", import.meta.url).href,
      );

      this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
      // numberOfOutputs: 0 guarantees zero direct pass-through to speakers!
      this.workletNode = new AudioWorkletNode(this.audioCtx, "tianyuan-mic-capture", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
      });
      this.workletNode.port.postMessage({ type: "init", rawRingBuffer: this.rawRingBuffer });
      this.sourceNode.connect(this.workletNode);

      if (typeof Worker !== "undefined") {
        this.worker = new Worker(new URL("./micProcessorWorker.ts", import.meta.url), {
          type: "module",
        });
        this.worker.onmessage = (ev: MessageEvent<{ readonly type: string; readonly rms?: number }>) => {
          if (ev.data?.type === "rms" && typeof ev.data.rms === "number") {
            this.latestRms = ev.data.rms;
          }
        };
        this.worker.postMessage({
          type: "init",
          rawRingBuffer: this.rawRingBuffer,
          outRingBuffer: this.outRingBuffer,
          sampleRate: this.audioCtx.sampleRate,
          physicsRateHz: FDTD_PHYSICS_RATE_HZ,
        });
      }

      this.setStatus("active");
    } catch (err) {
      this.disable();
      this.setStatus(
        "degraded",
        err instanceof Error ? err.message : "mic worklet/worker init failed",
      );
    }
    return this.status;
  }

  /**
   * Drain conditioned 24 kHz PCM samples from the Worker and push them to FDTD.
   * Zero hot-loop allocations.
   */
  public drainToFdtd(
    pushSample: (sample: number, gridX: number, gridY: number) => void,
    maxSamplesPerTick = 64,
  ): number {
    if (this.status !== "active") return 0;
    const availFloats = Math.floor(this.outRing.availableToRead() / 4);
    const count = Math.min(maxSamplesPerTick, availFloats, this.drainFloats.length);
    if (count <= 0) return 0;
    const readBytes = this.outRing.read(this.drainBytes.subarray(0, count * 4));
    const got = Math.floor(readBytes / 4);
    for (let i = 0; i < got; i += 1) {
      pushSample(this.drainFloats[i] ?? 0, this.sourceX, this.sourceY);
    }
    return got;
  }

  /**
   * Process synthetic mic PCM block through the real `MicFeedbackSuppressor`
   * and push downsampled 24 kHz source samples to FDTD (for E2E/CI without hardware mic).
   */
  public pushSyntheticPcm(
    pcm48k: Float32Array,
    pushSample: (sample: number, gridX: number, gridY: number) => void,
  ): number {
    if (this.status !== "active") {
      this.setStatus("active", "synthetic");
    }
    const len = Math.min(pcm48k.length, this.syntheticOut.length);
    this.latestRms = this.syntheticSuppressor.processBlock(
      pcm48k.subarray(0, len),
      this.syntheticOut,
      this.speakerDuckRms,
    );
    // 48kHz -> 24kHz 2:1 decimation
    let pushed = 0;
    for (let i = 0; i < len; i += 2) {
      pushSample(this.syntheticOut[i] ?? 0, this.sourceX, this.sourceY);
      pushed += 1;
    }
    return pushed;
  }

  public disable(): void {
    if (this.worker !== null) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workletNode !== null) {
      this.workletNode.port.postMessage({ type: "dispose" });
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.sourceNode !== null) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.stream !== null) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioCtx !== null && this.audioCtx.state !== "closed") {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.latestRms = 0;
    this.setStatus("idle");
  }
}
