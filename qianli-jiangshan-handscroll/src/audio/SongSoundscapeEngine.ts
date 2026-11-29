// src/audio/SongSoundscapeEngine.ts
// 零 AI 味：真实非遗器乐多轨实录优先 + 宋代散板「十息六息留白」非循环调度 + X/Z 双轴空间声景

export type MaterialSurface = 'water' | 'mountain' | 'village' | 'sky' | 'silk';

interface FieldStemTrack {
  key: string;
  url: string;
  buffer: AudioBuffer | null;
  source: AudioBufferSourceNode | null;
  gainNode: GainNode;
  filterNode: BiquadFilterNode;
  pannerNode: StereoPannerNode;
}

interface AudioManifest {
  ir?: string;
  fields?: Record<string, string>;
  guqinPhrases?: string[];
  xiaoPhrases?: string[];
  bells?: string[];
  oneshots?: Record<string, string[]>;
}

const GUQIN_PENTATONIC = [
  { name: 'gong', freqs: [146.83, 293.66, 587.33] },
  { name: 'shang', freqs: [164.81, 329.63, 659.25] },
  { name: 'jue', freqs: [196.00, 392.00, 783.99] },
  { name: 'zhi', freqs: [220.00, 440.00, 880.00] },
  { name: 'yu', freqs: [261.63, 523.25, 1046.5] },
] as const;

const MODE_AFFINITY: readonly (readonly number[])[] = [
  [0.10, 0.25, 0.20, 0.30, 0.15],
  [0.30, 0.08, 0.27, 0.20, 0.15],
  [0.20, 0.25, 0.08, 0.22, 0.25],
  [0.35, 0.15, 0.18, 0.10, 0.22],
  [0.25, 0.18, 0.27, 0.22, 0.08],
];

export class SongSoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private macroBus: GainNode | null = null;
  private microBus: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetConvolver: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private worklet: AudioWorkletNode | null = null;

  private active = false;
  private initialized = false;
  private hasRealFieldStems = false;

  private guqinPhrases: AudioBuffer[] = [];
  private xiaoPhrases: AudioBuffer[] = [];
  private bellSamples: AudioBuffer[] = [];
  private roundRobinOneShots: Map<string, AudioBuffer[]> = new Map();
  private roundRobinCursor: Map<string, number> = new Map();
  private fieldTracks: Map<string, FieldStemTrack> = new Map();

  private sanbanTimer: number | null = null;
  private lastModeIdx = 0;
  private lastPhraseIdx = -1;
  private lastBellTime = 0;
  private lastAmbientPostTime = 0;

  private weatherMoisture = 0;
  private timeOfDay = 0.5;

  public isActive(): boolean {
    return this.active;
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx({ sampleRate: 48000 });
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0001;
    this.masterGain.connect(this.ctx.destination);

    this.macroBus = this.ctx.createGain();
    this.macroBus.gain.value = 1.0;
    this.microBus = this.ctx.createGain();
    this.microBus.gain.value = 0.0001;

    this.dryBus = this.ctx.createGain();
    this.dryBus.gain.value = 0.68;

    this.wetConvolver = this.ctx.createConvolver();
    this.wetGain = this.ctx.createGain();
    this.wetGain.gain.value = 0.44;

    this.macroBus.connect(this.dryBus);
    this.macroBus.connect(this.wetConvolver);
    this.microBus.connect(this.masterGain);
    this.dryBus.connect(this.masterGain);
    this.wetConvolver.connect(this.wetGain);
    this.wetGain.connect(this.masterGain);

    try {
      await this.ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}worklets/song-acoustic-processor.js`);
      this.worklet = new AudioWorkletNode(this.ctx, 'song-acoustic-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      this.worklet.connect(this.macroBus);
    } catch {
      // 安全降级
    }

    this.wetConvolver.buffer = this.synthesizeValleyIR(3.4);

    // 仅当部署了外部非遗实录清单时才按清单拉取实录 .opus（零 404）
    const manifest = (window as unknown as { __QIANLI_AUDIO_MANIFEST__?: AudioManifest }).__QIANLI_AUDIO_MANIFEST__;
    if (manifest) {
      void this.loadRealAcousticAssets(manifest);
    }

    this.initialized = true;
  }

  public async toggle(forceState?: boolean): Promise<boolean> {
    if (!this.initialized) await this.init();
    if (!this.ctx || !this.masterGain) return false;
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    const next = typeof forceState === 'boolean' ? forceState : !this.active;
    this.active = next;

    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.exponentialRampToValueAtTime(next ? 0.82 : 0.0001, now + (next ? 2.4 : 1.6));

    if (this.worklet) {
      this.worklet.port.postMessage({
        type: 'ambient',
        enabled: next && !this.hasRealFieldStems,
        energy: 0.16,
      });
    }

    if (next) {
      this.startFieldStemsIfReady();
      this.scheduleNextSanbanEvent(1100);
    } else if (this.sanbanTimer !== null) {
      window.clearTimeout(this.sanbanTimer);
      this.sanbanTimer = null;
    }
    return this.active;
  }

  public updateSpatialTelemetry(
    scrollProgress: number,
    diveFactor: number,
    weatherMoisture: number,
    fluidEnergy: number,
    timeOfDay: number,
    stillnessFactor: number
  ): void {
    this.weatherMoisture = weatherMoisture;
    this.timeOfDay = timeOfDay;

    if (!this.active || !this.ctx || !this.macroBus || !this.microBus) return;
    const now = this.ctx.currentTime;

    const macroTarget = 1.0 - diveFactor * 0.48;
    const microTarget = Math.max(0.0001, diveFactor * 0.72);
    this.macroBus.gain.setTargetAtTime(macroTarget, now, 0.35);
    this.microBus.gain.setTargetAtTime(microTarget, now, 0.35);

    const waterfallWeight = Math.exp(-Math.pow((scrollProgress - 0.22) / 0.11, 2));
    const riverWeight = 0.22
      + 0.58 * Math.exp(-Math.pow((scrollProgress - 0.42) / 0.16, 2))
      + 0.45 * Math.exp(-Math.pow((scrollProgress - 0.80) / 0.15, 2));
    const pineWeight = 0.26 + fluidEnergy * 0.55;
    const rainWeight = Math.max(0, (weatherMoisture - 0.35) / 0.65) * 0.68;

    this.modulateFieldTrack('wind', pineWeight, 520 + fluidEnergy * 1100, (scrollProgress - 0.5) * 0.25);
    this.modulateFieldTrack('waterfall', waterfallWeight * 0.65, 1600, (0.22 - scrollProgress) * 3.5);
    this.modulateFieldTrack('river', riverWeight * 0.42, 950 + fluidEnergy * 450, 0);
    this.modulateFieldTrack('rain', rainWeight, 2400, 0);
    this.modulateFieldTrack('micro', diveFactor * 0.85, 3200, 0);

    const realNow = performance.now();
    if (this.worklet && !this.hasRealFieldStems && realNow - this.lastAmbientPostTime > 120) {
      this.lastAmbientPostTime = realNow;
      this.worklet.port.postMessage({
        type: 'ambient',
        enabled: true,
        energy: 0.14 + fluidEnergy * 0.52 + waterfallWeight * 0.22 + rainWeight * 0.25,
      });
    }

    const atMainPeak = Math.abs(scrollProgress - 0.59) < 0.10;
    if (atMainPeak && stillnessFactor > 0.92 && realNow - this.lastBellTime > 42000) {
      this.lastBellTime = realNow;
      this.triggerTempleBell();
    }
  }

  public triggerInteractiveNote(normalizedY: number, normalizedX: number, surface: MaterialSurface): void {
    if (!this.active || !this.ctx) return;
    const idx = Math.max(0, Math.min(4, Math.floor((1 - normalizedY) * 5)));
    this.lastModeIdx = idx;
    const note = GUQIN_PENTATONIC[idx];
    const pan = (normalizedX - 0.5) * 1.1;
    const isHarmonic = normalizedY < 0.38 || surface === 'silk';
    const velocity = surface === 'water' ? 0.68 : surface === 'silk' ? 0.48 : 0.54;

    const rrPool = this.roundRobinOneShots.get(note.name);
    if (rrPool && rrPool.length > 0 && this.macroBus) {
      const cur = (this.roundRobinCursor.get(note.name) ?? 0) % rrPool.length;
      this.roundRobinCursor.set(note.name, cur + 1);
      this.playAcousticOneShot(rrPool[cur], velocity, pan, 1.0 + (Math.random() - 0.5) * 0.004);
      return;
    }

    if (this.worklet) {
      const octave = isHarmonic ? 2 : normalizedY > 0.68 ? 0 : 1;
      this.worklet.port.postMessage({
        type: 'guqin',
        freq: note.freqs[octave],
        velocity,
        pan,
        harmonic: isHarmonic,
      });
    }
  }

  public dispose(): void {
    if (this.sanbanTimer !== null) {
      window.clearTimeout(this.sanbanTimer);
      this.sanbanTimer = null;
    }
    this.fieldTracks.forEach((tr) => {
      if (tr.source) {
        try {
          tr.source.stop();
        } catch {
          // ignore
        }
      }
    });
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private scheduleNextSanbanEvent(overrideDelayMs?: number): void {
    if (!this.active) return;
    if (this.sanbanTimer !== null) window.clearTimeout(this.sanbanTimer);

    const baseWait = overrideDelayMs ?? (3800 + (-Math.log(1 - Math.random() * 0.85)) * 4200);
    this.sanbanTimer = window.setTimeout(() => {
      if (!this.active) return;
      this.playSanbanMoment();
      this.scheduleNextSanbanEvent();
    }, baseWait);
  }

  private playSanbanMoment(): void {
    if (!this.ctx || !this.macroBus) return;
    const isNightOrMist = this.timeOfDay < 0.22 || this.timeOfDay > 0.78 || this.weatherMoisture > 0.5;
    const roll = Math.random();

    if (this.guqinPhrases.length > 0 && roll < 0.72) {
      let pick = Math.floor(Math.random() * this.guqinPhrases.length);
      if (pick === this.lastPhraseIdx && this.guqinPhrases.length > 1) {
        pick = (pick + 1) % this.guqinPhrases.length;
      }
      this.lastPhraseIdx = pick;
      this.playAcousticOneShot(this.guqinPhrases[pick], 0.76, (Math.random() - 0.5) * 0.4, 1.0);
      return;
    }

    if (isNightOrMist && roll >= 0.72) {
      if (this.xiaoPhrases.length > 0) {
        const buf = this.xiaoPhrases[Math.floor(Math.random() * this.xiaoPhrases.length)];
        this.playAcousticOneShot(buf, 0.58, (Math.random() - 0.5) * 0.6, 1.0);
      } else if (this.worklet) {
        const note = GUQIN_PENTATONIC[this.nextModeByAffinity()];
        this.worklet.port.postMessage({
          type: 'xiao',
          freq: note.freqs[1],
          duration: 4.8 + Math.random() * 2.4,
          velocity: 0.52,
          pan: (Math.random() - 0.5) * 0.55,
        });
      }
      return;
    }

    if (this.worklet) {
      const noteCount = Math.random() < 0.55 ? 1 : Math.random() < 0.85 ? 2 : 3;
      let offsetMs = 0;
      for (let k = 0; k < noteCount; k++) {
        const modeIdx = this.nextModeByAffinity();
        const note = GUQIN_PENTATONIC[modeIdx];
        const harmonic = k === noteCount - 1 && Math.random() < 0.45;
        const octave = harmonic ? 2 : Math.random() < 0.45 ? 0 : 1;
        const vel = 0.44 + Math.random() * 0.26;
        const pan = (Math.random() - 0.5) * 0.5;
        window.setTimeout(() => {
          if (this.active && this.worklet) {
            this.worklet.port.postMessage({ type: 'guqin', freq: note.freqs[octave], velocity: vel, pan, harmonic });
          }
        }, offsetMs);
        offsetMs += 520 + Math.random() * 1180;
      }
    }
  }

  private triggerTempleBell(): void {
    if (!this.active || !this.ctx) return;
    if (this.bellSamples.length > 0) {
      const buf = this.bellSamples[Math.floor(Math.random() * this.bellSamples.length)];
      this.playAcousticOneShot(buf, 0.52, -0.18, 1.0);
    } else if (this.worklet) {
      this.worklet.port.postMessage({ type: 'bell', freq: 110.0, velocity: 0.72 });
    }
  }

  private nextModeByAffinity(): number {
    const row = MODE_AFFINITY[this.lastModeIdx];
    let r = Math.random();
    for (let i = 0; i < row.length; i++) {
      r -= row[i];
      if (r <= 0) {
        this.lastModeIdx = i;
        return i;
      }
    }
    this.lastModeIdx = 0;
    return 0;
  }

  private playAcousticOneShot(buffer: AudioBuffer, gain: number, pan: number, rate: number): void {
    if (!this.ctx || !this.macroBus) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));

    src.connect(g);
    g.connect(p);
    p.connect(this.macroBus);
    src.start();
  }

  private modulateFieldTrack(key: string, gainVal: number, cutoffHz: number, panVal: number): void {
    const tr = this.fieldTracks.get(key);
    if (!tr || !this.ctx) return;
    const now = this.ctx.currentTime;
    tr.gainNode.gain.setTargetAtTime(Math.max(0.0001, gainVal), now, 0.45);
    tr.filterNode.frequency.setTargetAtTime(Math.max(180, Math.min(8000, cutoffHz)), now, 0.45);
    tr.pannerNode.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, panVal)), now, 0.45);
  }

  private async loadRealAcousticAssets(manifest: AudioManifest): Promise<void> {
    if (!this.ctx || !this.macroBus || !this.microBus) return;

    if (manifest.ir && this.wetConvolver) {
      const ir = await this.tryFetchAudio(manifest.ir);
      if (ir) this.wetConvolver.buffer = ir;
    }

    if (manifest.fields) {
      for (const [key, url] of Object.entries(manifest.fields)) {
        const isMicro = key === 'micro';
        const buf = await this.tryFetchAudio(url);
        if (buf && this.ctx && this.macroBus && this.microBus) {
          const gainNode = this.ctx.createGain();
          gainNode.gain.value = 0.0001;
          const filterNode = this.ctx.createBiquadFilter();
          filterNode.type = 'lowpass';
          filterNode.frequency.value = 1800;
          const pannerNode = this.ctx.createStereoPanner();
          filterNode.connect(gainNode);
          gainNode.connect(pannerNode);
          pannerNode.connect(isMicro ? this.microBus : this.macroBus);
          this.fieldTracks.set(key, { key, url, buffer: buf, source: null, gainNode, filterNode, pannerNode });
          this.hasRealFieldStems = true;
        }
      }
      if (this.active && this.hasRealFieldStems) {
        this.startFieldStemsIfReady();
        this.worklet?.port.postMessage({ type: 'ambient', enabled: false, energy: 0 });
      }
    }

    for (const url of manifest.guqinPhrases ?? []) {
      const b = await this.tryFetchAudio(url);
      if (b) this.guqinPhrases.push(b);
    }
    for (const url of manifest.xiaoPhrases ?? []) {
      const b = await this.tryFetchAudio(url);
      if (b) this.xiaoPhrases.push(b);
    }
    for (const url of manifest.bells ?? []) {
      const b = await this.tryFetchAudio(url);
      if (b) this.bellSamples.push(b);
    }
    if (manifest.oneshots) {
      for (const [noteName, urls] of Object.entries(manifest.oneshots)) {
        const list: AudioBuffer[] = [];
        for (const url of urls) {
          const b = await this.tryFetchAudio(url);
          if (b) list.push(b);
        }
        if (list.length > 0) this.roundRobinOneShots.set(noteName, list);
      }
    }
  }

  private startFieldStemsIfReady(): void {
    if (!this.ctx) return;
    this.fieldTracks.forEach((tr) => {
      if (tr.buffer && !tr.source) {
        const src = this.ctx!.createBufferSource();
        src.buffer = tr.buffer;
        src.loop = true;
        src.connect(tr.filterNode);
        src.start();
        tr.source = src;
      }
    });
  }

  private async tryFetchAudio(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private synthesizeValleyIR(durationSec: number): AudioBuffer {
    const sr = this.ctx!.sampleRate;
    const len = Math.floor(sr * durationSec);
    const buf = this.ctx!.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const early = (i === Math.floor(sr * (0.042 + ch * 0.011)) || i === Math.floor(sr * 0.118)) ? 0.35 : 0;
        const env = Math.pow(1 - t, 3.1);
        const white = (Math.random() * 2 - 1) * env * 0.24;
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp + early;
      }
    }
    return buf;
  }
}
