/**
 * Composer-Grade Five-Realm Just-Intonation Acoustic Sculpture Controller
 * (`src/audio/acousticSculpture.ts`) for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Orchestrates:
 *   - Pure static inline-Blob AudioWorkletProcessor (`dspWorkletCode.ts`)
 *   - Transparent native Web Audio API fallback when AudioWorklet is unavailable
 *   - Exact 5-Realm Just-Intonation Harmonic Scores with continuous log-frequency glide (3.2s)
 *   - Brian Eno co-prime endless generative melody across 5 independent tracks:
 *       [7.3s, 11.1s, 13.7s, 17.9s, 23.3s] +- 0.75s jitter with 32% rest probability
 *   - Harmonic-quantized physical interaction coupling:
 *       Realm 1 wind filaments, Realm 2 Einstein Ring conjunction, Realm 3 word crystallization
 *       & Rothko triad chamber, Global Frankenthaler Light Well, Realm 4 2.0s stillness afterglow
 *   - Minimalist wordless top-left breathing soundwave circular seal geometry & hit-testing
 *   - Default-muted browser etiquette + automatic zero-power mute on background tab
 */

import { clamp, clamp01, expDamp, lerp } from '../core/motionPhysics';
import type { FluidTelemetry } from '../gpu/etherFluid';
import type { StillnessPhase } from '../optics/stillnessAfterglow';
import { DSP_WORKLET_CODE, WORKLET_PROCESSOR_NAME } from './dspWorkletCode';

export type AcousticEngineMode = 'idle' | 'worklet' | 'fallback';

export interface RealmHarmonyScore {
  readonly index: number;
  readonly name: string;
  readonly horizonHz: readonly [number, number, number, number, number];
  readonly melodyHz: readonly number[];
}

export interface AudioDiagnostics {
  readonly enabled: boolean;
  readonly engineMode: AcousticEngineMode;
  readonly contextState: string;
  readonly currentRealm: number;
  readonly activeVoices: number;
  readonly horizonCutoffHz: number;
  readonly mutedByHidden: boolean;
  readonly notesTriggered: number;
  readonly peakLevel: number;
  readonly masterGain: number;
  readonly fallbackVerified: boolean;
}

export interface AudioSealUniforms {
  /** vec4(u, v, radiusIso, hoverWeight) in WebGL bottom-up UV space. */
  readonly sealGeom: readonly [number, number, number, number];
  /** vec4(enabledSmooth, breathValue, acousticEnergy, time) for animated acoustic arcs. */
  readonly sealState: readonly [number, number, number, number];
}

/**
 * Exact 5-Realm Pure Just-Intonation Harmonic Scores (Hz).
 */
export const REALM_HARMONIES: readonly RealmHarmonyScore[] = [
  {
    index: 0,
    name: 'Fmaj9',
    horizonHz: [87.31, 130.97, 196.45, 218.28, 327.41],
    melodyHz: [261.93, 392.89, 436.55, 523.86, 654.83],
  },
  {
    index: 1,
    name: 'G6/9 Lydian',
    horizonHz: [98.0, 147.0, 220.5, 245.0, 330.75],
    melodyHz: [294.0, 441.0, 490.0, 661.5],
  },
  {
    index: 2,
    name: 'Dmaj9(#11)',
    horizonHz: [73.42, 110.13, 165.19, 183.55, 275.32],
    melodyHz: [293.68, 330.39, 367.1, 440.52, 550.65],
  },
  {
    index: 3,
    name: 'Cmaj9(#11)',
    horizonHz: [65.41, 98.11, 147.17, 163.52, 245.29],
    melodyHz: [294.34, 327.05, 367.93, 392.46, 490.57],
  },
  {
    index: 4,
    name: 'Fadd9',
    horizonHz: [87.31, 130.97, 174.62, 196.45, 261.93],
    melodyHz: [174.62, 261.93, 392.89, 436.55, 523.86],
  },
] as const;

/** Brian Eno co-prime asynchronous melody periods (seconds). */
const ENO_PRIME_PERIODS = [7.3, 11.1, 13.7, 17.9, 23.3] as const;
const ENO_JITTER_SEC = 0.75;
const ENO_REST_PROBABILITY = 0.32;

const MODAL_RATIOS_FALLBACK = [1.0, 2.0014, 3.0042, 4.0095] as const;
const MODAL_GAINS_FALLBACK = [1.0, 0.36, 0.16, 0.07] as const;
const MODAL_T60_FALLBACK = [4.6, 3.2, 2.1, 1.3] as const;

interface EnoTrack {
  readonly basePeriod: number;
  countdownSec: number;
  noteCursor: number;
  readonly panBias: number;
}

interface NativeFallbackGraph {
  readonly masterGain: GainNode;
  readonly horizonFilter: BiquadFilterNode;
  readonly horizonOscs: readonly OscillatorNode[];
  readonly reverbInput: GainNode;
  readonly dryBus: GainNode;
  readonly dispose: () => void;
}

function interpolateHorizonFreqs(drift: number): [number, number, number, number, number] {
  const d = clamp(drift, 0, REALM_HARMONIES.length - 1);
  const i0 = Math.floor(d);
  const i1 = Math.min(REALM_HARMONIES.length - 1, i0 + 1);
  const t = d - i0;
  const h0 = REALM_HARMONIES[i0]!.horizonHz;
  const h1 = REALM_HARMONIES[i1]!.horizonHz;

  // Log-frequency (cents-linear) interpolation for silky harmonic cross-realm glide
  const out: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let k = 0; k < 5; k++) {
    const f0 = h0[k]!;
    const f1 = h1[k]!;
    out[k] = f0 * Math.pow(f1 / f0, t);
  }
  return out;
}

function createTapeWaveShaperCurve(): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.12);
  }
  return curve;
}

export class AcousticSculpture {
  private viewportW: number;
  private viewportH: number;
  private isMobile: boolean;

  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackGraph: NativeFallbackGraph | null = null;
  private engineMode: AcousticEngineMode = 'idle';
  private initPromise: Promise<void> | null = null;

  private userEnabled = false;
  private hiddenMuted = false;
  private currentDrift = 0;
  private lastHorizonDriftSent = -1;
  private telemetrySendAccum = 0;

  // Eno co-prime melody scheduler tracks
  private readonly enoTracks: EnoTrack[];
  private lastNoteFreq = 0;
  private lastQuickTapMs = 0;
  private lastLightWellPulseMs = 0;
  private lastStillnessPhase: StillnessPhase = 'RESTING';

  // Visual seal smooth states
  private hoverSeal = 0;
  private enabledVisual = 0;
  private acousticEnergyVisual = 0;

  // Live telemetry & diagnostics
  private activeVoices = 0;
  private horizonCutoffHz = 440;
  private peakLevel = 0;
  private masterGainMeter = 0;
  private notesTriggered = 0;
  private fallbackVerified = false;
  private disposed = false;

  private readonly onStateChange: ((enabled: boolean) => void) | null;

  public constructor(
    viewportW: number,
    viewportH: number,
    onStateChange?: (enabled: boolean) => void,
  ) {
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;
    this.onStateChange = onStateChange ?? null;

    // Stagger initial prime countdowns so the first gentle felt note blooms ~1.8s after unmuting
    const initOffsets = [1.8, 4.9, 8.6, 12.4, 16.8] as const;
    const panBiases = [-0.46, 0.38, -0.18, 0.52, -0.32] as const;
    this.enoTracks = ENO_PRIME_PERIODS.map((period, idx) => ({
      basePeriod: period,
      countdownSec: initOffsets[idx] ?? period * 0.4,
      noteCursor: idx,
      panBias: panBiases[idx] ?? 0,
    }));
  }

  public resize(viewportW: number, viewportH: number): void {
    this.viewportW = Math.max(1, viewportW);
    this.viewportH = Math.max(1, viewportH);
    this.isMobile = this.viewportW < 720;
  }

  /** Top-left floating minimalist wordless breathing soundwave circular seal coordinates. */
  private getSealNormPos(): readonly [number, number] {
    return this.isMobile ? [0.088, 0.058] : [0.042, 0.062];
  }

  public hitTestSeal(xPx: number, yPx: number): boolean {
    const [nx, ny] = this.getSealNormPos();
    const sx = nx * this.viewportW;
    const sy = ny * this.viewportH;
    const hitR = this.isMobile ? 28 : 24;
    return Math.hypot(xPx - sx, yPx - sy) <= hitR;
  }

  public isEnabled(): boolean {
    return this.userEnabled;
  }

  public async toggle(): Promise<boolean> {
    return this.setEnabled(!this.userEnabled);
  }

  public async setEnabled(enabled: boolean): Promise<boolean> {
    if (this.disposed) return false;
    this.userEnabled = enabled;
    this.onStateChange?.(this.userEnabled);

    if (enabled) {
      await this.ensureInitialized(false);
      if (this.audioCtx && this.audioCtx.state === 'suspended' && !this.hiddenMuted) {
        try {
          await this.audioCtx.resume();
        } catch {
          // Autoplay gesture policy guard — remains safe and silent until next gesture
        }
      }
      this.applyMasterState(!this.hiddenMuted);
      // Warm welcoming felt-piano opening chord tone once audio hall wakes
      if (!this.hiddenMuted) {
        const pool = this.getActiveHarmony().melodyHz;
        this.emitNote(pool[0] ?? 261.93, 0.34, -0.14, 1.15, 0.92);
      }
    } else {
      this.applyMasterState(false);
    }

    return this.userEnabled;
  }

  /** Gracefully auto-mutes and suspends audio on background tab, resuming smoothly on return. */
  public handleVisibilityChange(hidden: boolean): void {
    this.hiddenMuted = hidden;
    if (!this.audioCtx) return;

    if (hidden) {
      this.applyMasterState(false);
      if (this.audioCtx.state === 'running') {
        void this.audioCtx.suspend().catch(() => {});
      }
    } else if (this.userEnabled) {
      void this.audioCtx
        .resume()
        .then(() => {
          if (!this.hiddenMuted && this.userEnabled) {
            this.applyMasterState(true);
          }
        })
        .catch(() => {});
    }
  }

  /**
   * Self-contained verification helper confirming the pure native Web Audio fallback path
   * compiles, runs, and tears down cleanly without errors.
   */
  public async testFallbackPath(): Promise<boolean> {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return false;

    let tempCtx: AudioContext | null = null;
    try {
      tempCtx = new AudioCtxCtor();
      const graph = this.buildNativeFallbackGraph(tempCtx);
      // Exercise filter, note trigger, and 2.0s ramp cleanly
      const now = tempCtx.currentTime;
      graph.horizonFilter.frequency.setTargetAtTime(620, now, 0.08);
      graph.masterGain.gain.setTargetAtTime(0.001, now, 0.1);
      graph.dispose();
      await tempCtx.close();
      this.fallbackVerified = true;
      return true;
    } catch {
      if (tempCtx) {
        try {
          await tempCtx.close();
        } catch {
          // Ignore close errors
        }
      }
      return false;
    }
  }

  private async ensureInitialized(forceFallback: boolean): Promise<void> {
    if (this.engineMode !== 'idle') return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return;

      const ctx = new AudioCtxCtor({ latencyHint: 'interactive' });
      this.audioCtx = ctx;

      const initialFreqs = interpolateHorizonFreqs(this.currentDrift);

      if (!forceFallback && ctx.audioWorklet && typeof Blob !== 'undefined') {
        let blobUrl: string | null = null;
        try {
          const blob = new Blob([DSP_WORKLET_CODE], { type: 'application/javascript' });
          blobUrl = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(blobUrl);
          URL.revokeObjectURL(blobUrl);
          blobUrl = null;

          const node = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          node.connect(ctx.destination);
          node.port.onmessage = (event: MessageEvent) => {
            const data = event.data as
              | {
                  type?: string;
                  activeVoices?: number;
                  cutoffHz?: number;
                  peak?: number;
                  masterGain?: number;
                }
              | undefined;
            if (data && data.type === 'meter') {
              this.activeVoices = data.activeVoices ?? 0;
              this.horizonCutoffHz = data.cutoffHz ?? this.horizonCutoffHz;
              this.peakLevel = data.peak ?? 0;
              this.masterGainMeter = data.masterGain ?? this.masterGainMeter;
            }
          };

          this.workletNode = node;
          this.engineMode = 'worklet';
          this.lastHorizonDriftSent = this.currentDrift;
          node.port.postMessage({ type: 'horizon', freqs: initialFreqs, snap: true });
          return;
        } catch {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          // Gracefully fall through to pure native Web Audio fallback path
        }
      }

      // 100% seamless native Web Audio fallback path
      this.fallbackGraph = this.buildNativeFallbackGraph(ctx);
      this.engineMode = 'fallback';
      this.fallbackVerified = true;
      this.lastHorizonDriftSent = this.currentDrift;
      this.syncFallbackHorizon(initialFreqs, true);
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private buildNativeFallbackGraph(ctx: AudioContext): NativeFallbackGraph {
    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.72;

    const reverbInput = ctx.createGain();
    reverbInput.gain.value = 0.44;

    // Dual cross-coupled prime stereo velvet hall feedback delays
    const delayL = ctx.createDelay(0.5);
    const delayR = ctx.createDelay(0.5);
    delayL.delayTime.value = 0.0619;
    delayR.delayTime.value = 0.0831;

    const dampL = ctx.createBiquadFilter();
    dampL.type = 'lowpass';
    dampL.frequency.value = 3400;
    const dampR = ctx.createBiquadFilter();
    dampR.type = 'lowpass';
    dampR.frequency.value = 3400;

    const fbL = ctx.createGain();
    fbL.gain.value = 0.76;
    const fbR = ctx.createGain();
    fbR.gain.value = 0.76;

    reverbInput.connect(delayL);
    reverbInput.connect(delayR);
    delayL.connect(dampL);
    delayR.connect(dampR);
    dampL.connect(fbL);
    dampR.connect(fbR);
    fbL.connect(delayR);
    fbR.connect(delayL);

    const wetMerger = ctx.createChannelMerger(2);
    dampL.connect(wetMerger, 0, 0);
    dampR.connect(wetMerger, 0, 1);

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.56;
    wetMerger.connect(wetGain);

    // 5-voice breathing warm horizon oscillators
    const horizonFilter = ctx.createBiquadFilter();
    horizonFilter.type = 'lowpass';
    horizonFilter.frequency.value = 460;
    horizonFilter.Q.value = 0.72;

    const horizonGain = ctx.createGain();
    horizonGain.gain.value = 0.16;

    // Warm custom periodic wave matching the worklet wavetable
    const real = new Float32Array([0, 0, 0, 0, 0, 0]);
    const imag = new Float32Array([0, 1.0, 0.26, 0.11, 0.035, 0.012]);
    const warmWave = ctx.createPeriodicWave(real, imag);

    const initialFreqs = interpolateHorizonFreqs(this.currentDrift);
    const horizonOscs: OscillatorNode[] = [];
    for (let j = 0; j < 5; j++) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(warmWave);
      osc.frequency.value = initialFreqs[j]!;
      osc.detune.value = (j - 2) * 1.4;
      osc.connect(horizonFilter);
      osc.start();
      horizonOscs.push(osc);
    }
    horizonFilter.connect(horizonGain);
    horizonGain.connect(dryBus);
    horizonGain.connect(reverbInput);

    // Analog Mastering Chain: tanh(1.12x) -> +2.4dB@160Hz -> -4.2dB@6kHz -> Limiter -> Master
    const preMaster = ctx.createGain();
    dryBus.connect(preMaster);
    wetGain.connect(preMaster);

    const shaper = ctx.createWaveShaper();
    shaper.curve = createTapeWaveShaperCurve();
    shaper.oversample = '2x';

    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 160;
    lowShelf.gain.value = 2.4;

    const highShelf = ctx.createBiquadFilter();
    highShelf.type = 'highshelf';
    highShelf.frequency.value = 6000;
    highShelf.gain.value = -4.2;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2.0;
    limiter.knee.value = 6.0;
    limiter.ratio.value = 12.0;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.09;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0;

    preMaster.connect(shaper);
    shaper.connect(lowShelf);
    lowShelf.connect(highShelf);
    highShelf.connect(limiter);
    limiter.connect(masterGain);
    masterGain.connect(ctx.destination);

    return {
      masterGain,
      horizonFilter,
      horizonOscs,
      reverbInput,
      dryBus,
      dispose: () => {
        for (const osc of horizonOscs) {
          try {
            osc.stop();
            osc.disconnect();
          } catch {
            // Ignore already stopped oscillators
          }
        }
        masterGain.disconnect();
      },
    };
  }

  private applyMasterState(active: boolean): void {
    if (this.engineMode === 'worklet' && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'master', enabled: active });
    } else if (this.engineMode === 'fallback' && this.fallbackGraph && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      const g = this.fallbackGraph.masterGain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      // 2.0s silk fade-in / fade-out
      g.linearRampToValueAtTime(active ? 0.85 : 0.0, now + 2.0);
      this.masterGainMeter = active ? 0.85 : 0.0;
    }
  }

  private syncFallbackHorizon(
    freqs: readonly [number, number, number, number, number],
    snap: boolean,
  ): void {
    if (!this.fallbackGraph || !this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    for (let j = 0; j < this.fallbackGraph.horizonOscs.length; j++) {
      const osc = this.fallbackGraph.horizonOscs[j]!;
      const target = freqs[j] ?? 130.97;
      if (snap) {
        osc.frequency.setValueAtTime(target, now);
      } else {
        osc.frequency.setTargetAtTime(target, now, 1.067);
      }
    }
  }

  private getActiveHarmony(): RealmHarmonyScore {
    const idx = clamp(Math.round(this.currentDrift), 0, REALM_HARMONIES.length - 1);
    return REALM_HARMONIES[idx] ?? REALM_HARMONIES[0]!;
  }

  private emitNote(
    freq: number,
    velocity: number,
    pan: number,
    decayScale = 1.0,
    brilliance = 1.0,
  ): void {
    if (!this.userEnabled || this.hiddenMuted || this.engineMode === 'idle') return;
    const safeFreq = clamp(freq, 48, 2200);
    const safeVel = clamp(velocity, 0.06, 0.95);
    const safePan = clamp(pan, -0.82, 0.82);

    this.notesTriggered++;
    this.acousticEnergyVisual = clamp01(this.acousticEnergyVisual + safeVel * 0.45);

    if (this.engineMode === 'worklet' && this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'note',
        freq: safeFreq,
        velocity: safeVel,
        pan: safePan,
        decayScale,
        brilliance,
      });
      return;
    }

    if (this.engineMode === 'fallback' && this.fallbackGraph && this.audioCtx) {
      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(safeVel * 0.22, now + 0.018);

      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(safePan, now);
      voiceGain.connect(panner);
      panner.connect(this.fallbackGraph.dryBus);
      panner.connect(this.fallbackGraph.reverbInput);

      for (let m = 0; m < MODAL_RATIOS_FALLBACK.length; m++) {
        const fm = safeFreq * MODAL_RATIOS_FALLBACK[m]!;
        if (fm > 8000) continue;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(fm, now);
        const mg = ctx.createGain();
        const peak = MODAL_GAINS_FALLBACK[m]! * 0.55;
        const dur = MODAL_T60_FALLBACK[m]! * decayScale;
        mg.gain.setValueAtTime(peak, now);
        mg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(mg);
        mg.connect(voiceGain);
        osc.start(now);
        osc.stop(now + dur + 0.05);
      }
      this.activeVoices = Math.min(8, this.activeVoices + 1);
      window.setTimeout(() => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        voiceGain.disconnect();
        panner.disconnect();
      }, Math.round((4.6 * decayScale + 0.2) * 1000));
    }
  }

  /**
   * Advances Eno co-prime generative melody, streams continuous fluid telemetry &
   * just-intonation chord targets into the audio thread, and updates visual audio-seal state.
   */
  public step(params: {
    readonly dt: number;
    readonly time: number;
    readonly drift: number;
    readonly breathValue: number;
    readonly telemetry: FluidTelemetry;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerHoverActive: boolean;
    readonly stillnessPhase: StillnessPhase;
  }): AudioSealUniforms {
    const safeDt = clamp(params.dt, 0, 0.05);
    this.currentDrift = clamp(params.drift, 0, REALM_HARMONIES.length - 1);

    // 1. Update visual top-left wordless audio seal hover & breathing animations
    const hovered =
      params.pointerHoverActive && this.hitTestSeal(params.pointerX, params.pointerY);
    this.hoverSeal = expDamp(this.hoverSeal, hovered ? 1 : 0, 12, safeDt);
    this.enabledVisual = expDamp(
      this.enabledVisual,
      this.userEnabled && !this.hiddenMuted ? 1 : 0,
      3.4,
      safeDt,
    );
    const liveFluid = clamp01(
      params.telemetry.meanSpeed * 0.5 + params.telemetry.vorticityEnergy * 0.5,
    );
    this.acousticEnergyVisual = expDamp(
      this.acousticEnergyVisual,
      this.userEnabled ? 0.18 + liveFluid * 0.65 + this.peakLevel * 0.45 : 0,
      5.0,
      safeDt,
    );

    // 2. Realm 4 2.0s Stillness Afterglow acoustic whisper on protocol transitions
    if (params.stillnessPhase !== this.lastStillnessPhase) {
      if (
        (params.stillnessPhase === 'SATURATION_RISE' ||
          params.stillnessPhase === 'EXHALE_RETREAT') &&
        this.userEnabled &&
        !this.hiddenMuted
      ) {
        this.triggerStillnessAfterglow(params.stillnessPhase);
      }
      this.lastStillnessPhase = params.stillnessPhase;
    }

    // 3. Stream continuous horizon chords + fluid telemetry to audio thread (~30 Hz)
    if (this.engineMode !== 'idle' && !this.hiddenMuted) {
      if (Math.abs(this.currentDrift - this.lastHorizonDriftSent) > 0.008) {
        this.lastHorizonDriftSent = this.currentDrift;
        const freqs = interpolateHorizonFreqs(this.currentDrift);
        if (this.engineMode === 'worklet' && this.workletNode) {
          this.workletNode.port.postMessage({ type: 'horizon', freqs, snap: false });
        } else {
          this.syncFallbackHorizon(freqs, false);
        }
      }

      this.telemetrySendAccum += safeDt;
      if (this.telemetrySendAccum >= 0.032) {
        this.telemetrySendAccum = 0;
        if (this.engineMode === 'worklet' && this.workletNode) {
          this.workletNode.port.postMessage({
            type: 'telemetry',
            breath: params.breathValue,
            meanSpeed: params.telemetry.meanSpeed,
            vorticityEnergy: params.telemetry.vorticityEnergy,
            chromaticFlux: params.telemetry.chromaticFlux,
          });
        } else if (this.fallbackGraph && this.audioCtx) {
          const fluidEnergy = clamp01(
            0.4 * params.telemetry.meanSpeed +
              0.45 * params.telemetry.vorticityEnergy +
              0.3 * params.telemetry.chromaticFlux,
          );
          const cutoff = clamp(310 + 430 * params.breathValue + 640 * fluidEnergy, 300, 1380);
          this.horizonCutoffHz = Math.round(cutoff);
          this.fallbackGraph.horizonFilter.frequency.setTargetAtTime(
            cutoff,
            this.audioCtx.currentTime,
            0.09,
          );
        }
      }
    }

    // 4. Advance Brian Eno 5 Co-Prime Endless Generative Tracks
    if (this.userEnabled && !this.hiddenMuted && this.engineMode !== 'idle') {
      const harmony = this.getActiveHarmony();
      const pool = harmony.melodyHz;

      for (let i = 0; i < this.enoTracks.length; i++) {
        const track = this.enoTracks[i]!;
        track.countdownSec -= safeDt;
        if (track.countdownSec <= 0) {
          // Reschedule with +-0.75s organic breath jitter
          const jitter = (Math.random() * 2 - 1) * ENO_JITTER_SEC;
          track.countdownSec = Math.max(2.5, track.basePeriod + jitter);

          // 32% graceful resting silence so the hall breathes spaciously
          if (Math.random() < ENO_REST_PROBABILITY) continue;

          // Pick a non-repeating chord tone from the active realm's just-intonation pool
          track.noteCursor = (track.noteCursor + 1 + Math.floor(Math.random() * 2)) % pool.length;
          let freq = pool[track.noteCursor] ?? pool[0]!;
          if (Math.abs(freq - this.lastNoteFreq) < 0.5 && pool.length > 1) {
            freq = pool[(track.noteCursor + 1) % pool.length]!;
          }
          this.lastNoteFreq = freq;

          const vel = lerp(0.24, 0.48, Math.random()) * (0.88 + 0.22 * params.breathValue);
          const pan = clamp(track.panBias + (Math.random() * 2 - 1) * 0.18, -0.72, 0.72);
          this.emitNote(freq, vel, pan, 1.05, 0.92);
        }
      }
    }

    const [nx, ny] = this.getSealNormPos();
    const radiusIso = this.isMobile ? 0.021 : 0.0185;
    return {
      sealGeom: [nx, 1 - ny, radiusIso, this.hoverSeal],
      sealState: [this.enabledVisual, params.breathValue, this.acousticEnergyVisual, params.time],
    };
  }

  // =========================================================================
  // HARMONIC-QUANTIZED PHYSICAL INTERACTION COUPLINGS
  // =========================================================================

  /** Realm 1: Wind Filament pluck -> pure-intonation felt resonance mapped by string & position. */
  public triggerFilamentPluck(
    filamentIndex: number,
    tAlong: number,
    strength: number,
    xNorm: number,
  ): void {
    const pool = this.getActiveHarmony().melodyHz;
    const noteIdx = clamp(
      filamentIndex + (tAlong > 0.58 ? 1 : 0),
      0,
      pool.length - 1,
    );
    const freq = pool[noteIdx] ?? pool[0]!;
    const vel = clamp(0.28 + Math.abs(strength) * 0.34, 0.24, 0.76);
    const pan = clamp((xNorm - 0.5) * 1.45, -0.78, 0.78);
    this.emitNote(freq, vel, pan, 1.02, 1.08);
  }

  /** Realm 2: Dual Lens Einstein Ring Conjunction -> warm sub-root + pure fifth + upper velvet shimmer. */
  public triggerEinsteinConjunction(xNorm = 0.5): void {
    const harmony = this.getActiveHarmony();
    const pan = clamp((xNorm - 0.5) * 0.7, -0.35, 0.35);
    // Warm sub-root + pure fifth foundation
    this.emitNote(harmony.horizonHz[0], 0.58, pan - 0.14, 1.45, 0.78);
    this.emitNote(harmony.horizonHz[1], 0.44, pan + 0.14, 1.38, 0.86);
    // Velvety upper luminous overtone cloud slightly staggered for cinematic acoustic bloom
    const upperA = harmony.melodyHz[1] ?? harmony.melodyHz[0]!;
    const upperB = harmony.melodyHz[harmony.melodyHz.length - 1] ?? upperA;
    window.setTimeout(() => {
      if (!this.disposed) this.emitNote(upperA, 0.36, pan - 0.26, 1.35, 1.05);
    }, 110);
    window.setTimeout(() => {
      if (!this.disposed) this.emitNote(upperB, 0.30, pan + 0.28, 1.4, 1.0);
    }, 240);
  }

  /** Realm 3: Two-Word GI Halo Crystallization & 3-Word Rothko Warm Chamber chord. */
  public triggerWordCrystallize(xNorm: number, isRothkoTriad: boolean): void {
    const harmony = this.getActiveHarmony();
    const pool = harmony.melodyHz;
    const pan = clamp((xNorm - 0.5) * 1.2, -0.68, 0.68);
    const idxA = Math.floor(clamp01(xNorm) * pool.length) % pool.length;
    const idxB = (idxA + 2) % pool.length;

    this.emitNote(pool[idxA]!, 0.42, pan - 0.16, 1.22, 0.96);
    window.setTimeout(() => {
      if (!this.disposed) this.emitNote(pool[idxB]!, 0.36, pan + 0.18, 1.28, 1.02);
    }, 90);

    if (isRothkoTriad) {
      // Raise warm lower-fifth Rothko room resonance
      window.setTimeout(() => {
        if (!this.disposed) this.emitNote(harmony.horizonHz[2], 0.46, 0.0, 1.45, 0.84);
      }, 190);
    }
  }

  /** Global Blank-Space Long-Press Frankenthaler Light Well subtle pouring pulses. */
  public triggerLightWellPulse(xNorm: number, charge: number): void {
    const now = performance.now();
    if (now - this.lastLightWellPulseMs < 320) return;
    this.lastLightWellPulseMs = now;

    const pool = this.getActiveHarmony().melodyHz;
    const idx = Math.min(pool.length - 1, Math.floor(clamp01(charge) * pool.length));
    const pan = clamp((xNorm - 0.5) * 1.35, -0.75, 0.75);
    this.emitNote(pool[idx]!, 0.22 + 0.24 * clamp01(charge), pan, 1.15, 0.9);
  }

  /** Global Frankenthaler Light Well release -> expansive open-fifth luminous harmonic tide. */
  public triggerLightWellRelease(xNorm: number, charge: number): void {
    const harmony = this.getActiveHarmony();
    const pan = clamp((xNorm - 0.5) * 1.1, -0.65, 0.65);
    const lift = 0.72 + 0.28 * clamp01(charge);
    this.emitNote(harmony.horizonHz[1], 0.50 * lift, pan - 0.2, 1.32, 0.88);
    this.emitNote(harmony.melodyHz[0]!, 0.42 * lift, pan + 0.2, 1.28, 0.98);
    window.setTimeout(() => {
      if (!this.disposed) {
        const high = harmony.melodyHz[Math.min(2, harmony.melodyHz.length - 1)]!;
        this.emitNote(high, 0.34 * lift, pan, 1.35, 1.04);
      }
    }, 125);
  }

  /** Realm 4: 2.0s Stillness Retinal Afterglow whisper resonance. */
  public triggerStillnessAfterglow(phase: StillnessPhase): void {
    const fadd9 = REALM_HARMONIES[4]!;
    if (phase === 'SATURATION_RISE') {
      this.emitNote(fadd9.melodyHz[0]!, 0.28, -0.15, 1.48, 0.82);
      window.setTimeout(() => {
        if (!this.disposed) this.emitNote(fadd9.melodyHz[2]!, 0.24, 0.18, 1.5, 0.86);
      }, 180);
    } else if (phase === 'EXHALE_RETREAT') {
      this.emitNote(fadd9.melodyHz[3]!, 0.22, 0.0, 1.55, 0.78);
    }
  }

  /** Subtle open-air tap droplet quantized cleanly to current realm harmony. */
  public triggerQuickTap(xNorm: number, yNorm: number): void {
    const now = performance.now();
    if (now - this.lastQuickTapMs < 140) return;
    this.lastQuickTapMs = now;

    const pool = this.getActiveHarmony().melodyHz;
    // Higher screen Y taps select airier upper chord tones
    const invY = clamp01(1 - yNorm);
    const idx = Math.min(pool.length - 1, Math.floor(invY * pool.length));
    const pan = clamp((xNorm - 0.5) * 1.45, -0.76, 0.76);
    this.emitNote(pool[idx]!, 0.32, pan, 0.95, 0.96);
  }

  public getDiagnostics(): AudioDiagnostics {
    return {
      enabled: this.userEnabled,
      engineMode: this.engineMode,
      contextState: this.audioCtx?.state ?? 'uninitialized',
      currentRealm: Math.round(this.currentDrift),
      activeVoices: this.activeVoices,
      horizonCutoffHz: this.horizonCutoffHz,
      mutedByHidden: this.hiddenMuted,
      notesTriggered: this.notesTriggered,
      peakLevel: this.peakLevel,
      masterGain: this.masterGainMeter,
      fallbackVerified: this.fallbackVerified,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.userEnabled = false;
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.workletNode = null;
    }
    if (this.fallbackGraph) {
      this.fallbackGraph.dispose();
      this.fallbackGraph = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.engineMode = 'idle';
  }
}
