// Zero-Asset Procedural Web Audio API Physical Soundscape:
// 1. Paul Kellet Pink Noise Wind Channel | 2. Paper-Fiber Brush Noise | 3. Damp Wet-Ink Drop Transient

import { createRng } from './noise.js';

export class WindAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.masterGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.paperGain = null;
    this.paperNoiseLevel = 0;
    this.isVisible = true;
  }

  _initGraph() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const sampleRate = ctx.sampleRate;
    const duration = 3.0;
    const length = Math.floor(sampleRate * duration);
    const rng = createRng(4099);

    // 1. Generate 3-second seamless Paul Kellet Pink Noise buffer
    const pinkBuf = ctx.createBuffer(1, length, sampleRate);
    const pink = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = rng() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
      b6 = white * 0.115926;
    }

    // Seamless edge crossfade over 0.12s so 3s loop has zero seam click
    const fadeSamples = Math.floor(sampleRate * 0.12);
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tail = pink[length - fadeSamples + i];
      pink[i] = pink[i] * t + tail * (1 - t);
    }

    // 2. Generate 2-second white noise buffer for paper-fiber rustle
    const whiteLen = Math.floor(sampleRate * 2.0);
    const whiteBuf = ctx.createBuffer(1, whiteLen, sampleRate);
    const whiteData = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      whiteData[i] = (rng() * 2 - 1) * 0.35;
    }

    // Master output gain (fade-safe)
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0, ctx.currentTime);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // Wind bandpass chain
    const windSource = ctx.createBufferSource();
    windSource.buffer = pinkBuf;
    windSource.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(280, ctx.currentTime);
    windFilter.Q.setValueAtTime(1.85, ctx.currentTime);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.012, ctx.currentTime);

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSource.start();

    this.windFilter = windFilter;
    this.windGain = windGain;

    // Paper fiber friction chain (high-pass 1800Hz, max gain 0.015)
    const paperSource = ctx.createBufferSource();
    paperSource.buffer = whiteBuf;
    paperSource.loop = true;

    const paperFilter = ctx.createBiquadFilter();
    paperFilter.type = 'highpass';
    paperFilter.frequency.setValueAtTime(1800, ctx.currentTime);

    const paperGain = ctx.createGain();
    paperGain.gain.setValueAtTime(0.0, ctx.currentTime);

    paperSource.connect(paperFilter);
    paperFilter.connect(paperGain);
    paperGain.connect(masterGain);
    paperSource.start();

    this.paperGain = paperGain;
  }

  async toggle() {
    if (!this.ctx) {
      this._initGraph();
    }
    if (!this.ctx) return false;

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.enabled = !this.enabled;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(this.enabled ? 1.0 : 0.0, now + 0.3);

    return this.enabled;
  }

  setVisibility(visible) {
    this.isVisible = visible;
    if (!this.ctx) return;
    if (!visible && this.ctx.state === 'running') {
      this.ctx.suspend();
    } else if (visible && this.enabled && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  onPointerMove(speedPx) {
    if (!this.enabled || !this.ctx) return;
    const target = Math.min(0.015, speedPx * 0.00055);
    if (target > this.paperNoiseLevel) {
      this.paperNoiseLevel = target;
    }
  }

  // Synthesizes a 110ms damp wet-ink drop (135Hz -> 58Hz sine sweep + 35ms low-pass noise)
  triggerInkDrop(scale = 1.0) {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.11);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.036 * scale, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);

    // 35ms low-pass noise puff for paper absorption
    const puffLen = Math.max(16, Math.floor(ctx.sampleRate * 0.035));
    const puffBuf = ctx.createBuffer(1, puffLen, ctx.sampleRate);
    const ch = puffBuf.getChannelData(0);
    const rng = createRng(Math.floor(now * 1000) + 19);
    for (let i = 0; i < puffLen; i++) {
      ch[i] = (rng() * 2 - 1) * (1 - i / puffLen);
    }

    const puffSrc = ctx.createBufferSource();
    puffSrc.buffer = puffBuf;
    const puffFilter = ctx.createBiquadFilter();
    puffFilter.type = 'lowpass';
    puffFilter.frequency.setValueAtTime(420, now);

    const puffGain = ctx.createGain();
    puffGain.gain.setValueAtTime(0.022 * scale, now);
    puffGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

    puffSrc.connect(puffFilter);
    puffFilter.connect(puffGain);
    puffGain.connect(this.masterGain);
    puffSrc.start(now);
  }

  // Smooth per-frame physical wind velocity & slow-shutter timeScale modulation
  update(avgWindSpeed, timeScale = 1.0) {
    if (!this.enabled || !this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;

    const effSpeed = Math.max(0, Math.min(2.6, avgWindSpeed)) * timeScale;
    const norm = Math.min(1, effSpeed / 1.85);
    const freq = 170 + norm * (880 - 170);
    const gain = (0.002 + norm * (0.048 - 0.002)) * Math.max(0, timeScale);

    this.windFilter.frequency.setTargetAtTime(freq, now, 0.12);
    this.windGain.gain.setTargetAtTime(gain, now, 0.12);

    // Decay pointer paper rustle smoothly
    this.paperNoiseLevel *= 0.86;
    if (this.paperGain) {
      this.paperGain.gain.setTargetAtTime(this.paperNoiseLevel * timeScale, now, 0.04);
    }
  }
}
