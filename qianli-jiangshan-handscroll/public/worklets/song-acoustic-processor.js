// public/worklets/song-acoustic-processor.js
// 离主线程宋代古琴丝弦 / 洞箫气声 / 非谐波古铜钟物理建模处理器（Zero-GC, 48kHz）

class SilkGuqinVoice {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.maxDelay = Math.ceil(sampleRate / 55);
    this.buf = new Float32Array(this.maxDelay);
    this.writeIdx = 0;
    this.active = false;
    this.age = 0;
    this.duration = 0;
    this.baseFreq = 146.83;
    this.damping = 0.9945;
    this.brightness = 0.36;
    this.lpState = 0;
    this.dcX1 = 0;
    this.dcY1 = 0;
    this.gain = 0;
    this.panL = 0.707;
    this.panR = 0.707;
    this.yinNaoDepth = 0.0045;
    this.yinNaoRate = 2.6;
    this.slideTarget = 0;
    this.isHarmonic = false;
    this.scrapeEnv = 0;
  }

  trigger(freq, velocity, pan, isHarmonic, seed) {
    this.baseFreq = Math.max(65, Math.min(1200, freq));
    this.isHarmonic = isHarmonic;
    this.active = true;
    this.age = 0;
    this.duration = isHarmonic ? this.sr * 5.2 : this.sr * 7.8;
    this.gain = velocity * (isHarmonic ? 0.24 : 0.32);
    this.damping = isHarmonic ? 0.9962 : 0.9946;
    this.brightness = isHarmonic ? 0.22 : (0.30 + velocity * 0.16);
    this.yinNaoDepth = isHarmonic ? 0.0012 : (0.0032 + (seed % 10) * 0.00025);
    this.yinNaoRate = 2.1 + (seed % 7) * 0.22;
    this.slideTarget = isHarmonic ? 0.0 : -0.014;

    const angle = (Math.max(-1, Math.min(1, pan)) + 1) * Math.PI * 0.25;
    this.panL = Math.cos(angle);
    this.panR = Math.sin(angle);

    this.buf.fill(0);
    this.lpState = 0;
    this.dcX1 = 0;
    this.dcY1 = 0;
    this.scrapeEnv = isHarmonic ? 0.012 : 0.028 * velocity;

    const period = Math.min(this.maxDelay - 4, Math.floor(this.sr / this.baseFreq));
    let pink = 0;
    let rng = (seed * 1664525 + 1013904223) >>> 0;
    for (let i = 0; i < period; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const white = (rng / 4294967296) * 2 - 1;
      pink = 0.82 * pink + 0.18 * white;
      const phase = (i / period) * Math.PI * 2;
      const body = isHarmonic
        ? Math.sin(phase) * 0.65 + Math.sin(phase * 2) * 0.2
        : Math.sin(phase) * 0.45 + Math.sin(phase * 2) * 0.18;
      const win = Math.sin((i / period) * Math.PI);
      this.buf[i] = (pink * (isHarmonic ? 0.25 : 0.52) + body * 0.48) * win;
    }
    this.writeIdx = period % this.maxDelay;
  }

  processSample(outLR) {
    if (!this.active) return;
    const t = this.age / this.sr;
    const slide = this.slideTarget * Math.exp(-t * 18.0);
    const vibratoEnv = Math.min(1, Math.max(0, (t - 0.32) * 1.4)) * Math.exp(-t * 0.38);
    const vibrato = Math.sin(2 * Math.PI * this.yinNaoRate * t) * this.yinNaoDepth * vibratoEnv;
    const instFreq = this.baseFreq * (1 + slide + vibrato);

    const delayF = Math.max(2.0, Math.min(this.maxDelay - 3.0, this.sr / instFreq));
    let readPos = this.writeIdx - delayF;
    if (readPos < 0) readPos += this.maxDelay;
    const i0 = Math.floor(readPos);
    const f = readPos - i0;
    const i1 = (i0 + 1) % this.maxDelay;
    const i2 = (i0 + 2) % this.maxDelay;

    const c0 = (f - 1) * (f - 2) * 0.5;
    const c1 = -f * (f - 2);
    const c2 = f * (f - 1) * 0.5;
    const delayed = c0 * this.buf[i0] + c1 * this.buf[i1] + c2 * this.buf[i2];

    this.lpState = this.lpState + this.brightness * (delayed - this.lpState);
    const nextVal = this.lpState * this.damping;
    this.buf[this.writeIdx] = nextVal;
    this.writeIdx = (this.writeIdx + 1) % this.maxDelay;

    let scrape = 0;
    if (this.scrapeEnv > 0.0001) {
      scrape = (Math.random() * 2 - 1) * this.scrapeEnv * Math.sin(t * 240);
      this.scrapeEnv *= 0.9978;
    }

    const raw = nextVal + scrape;
    const clean = raw - this.dcX1 + 0.995 * this.dcY1;
    this.dcX1 = raw;
    this.dcY1 = clean;

    const attack = Math.min(1.0, this.age / (this.sr * 0.012));
    const tailFade = this.age > this.duration * 0.72
      ? Math.max(0, 1 - (this.age - this.duration * 0.72) / (this.duration * 0.28))
      : 1.0;

    const sample = clean * this.gain * attack * tailFade;
    outLR[0] += sample * this.panL;
    outLR[1] += sample * this.panR;

    this.age++;
    if (this.age >= this.duration || (t > 1.5 && Math.abs(nextVal) < 1e-5)) {
      this.active = false;
    }
  }
}

class BronzeBellVoice {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.active = false;
    this.age = 0;
    this.duration = sampleRate * 15.0;
    this.baseFreq = 110.0;
    this.gain = 0;
    this.ratios = [1.0, 1.0032, 2.001, 2.756, 3.012, 4.072, 5.404];
    this.amps = [0.42, 0.34, 0.22, 0.14, 0.09, 0.06, 0.035];
    this.decays = [0.22, 0.24, 0.38, 0.55, 0.72, 1.15, 1.65];
    this.phases = new Float64Array(7);
  }

  trigger(baseFreq, velocity) {
    this.baseFreq = baseFreq;
    this.gain = velocity * 0.16;
    this.age = 0;
    this.active = true;
    this.phases.fill(0);
  }

  processSample(outLR) {
    if (!this.active) return;
    const t = this.age / this.sr;
    const attack = Math.min(1, t / 0.035);
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      this.phases[i] += (2 * Math.PI * this.baseFreq * this.ratios[i]) / this.sr;
      sum += Math.sin(this.phases[i]) * this.amps[i] * Math.exp(-t * this.decays[i]);
    }
    const val = sum * this.gain * attack;
    outLR[0] += val * 0.68;
    outLR[1] += val * 0.74;
    this.age++;
    if (this.age >= this.duration) this.active = false;
  }
}

class XiaoBreathVoice {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.active = false;
    this.age = 0;
    this.duration = sampleRate * 5.5;
    this.freq = 293.66;
    this.phase = 0;
    this.gain = 0;
    this.panL = 0.7;
    this.panR = 0.7;
    this.bpState1 = 0;
    this.bpState2 = 0;
  }

  trigger(freq, durationSec, velocity, pan) {
    this.freq = freq;
    this.duration = Math.floor(durationSec * this.sr);
    this.age = 0;
    this.phase = 0;
    this.gain = velocity * 0.11;
    this.active = true;
    const a = (Math.max(-1, Math.min(1, pan)) + 1) * Math.PI * 0.25;
    this.panL = Math.cos(a);
    this.panR = Math.sin(a);
  }

  processSample(outLR) {
    if (!this.active) return;
    const u = this.age / this.duration;
    const env = Math.pow(Math.sin(Math.PI * u), 1.65);
    const t = this.age / this.sr;
    const breathVib = 1 + Math.sin(2 * Math.PI * 3.8 * t) * 0.0035 * Math.min(1, t * 0.7);
    this.phase += (2 * Math.PI * this.freq * breathVib) / this.sr;

    const tone = Math.sin(this.phase) * 0.76 + Math.sin(this.phase * 2) * 0.16 + Math.sin(this.phase * 3) * 0.05;
    const white = Math.random() * 2 - 1;
    this.bpState1 = this.bpState1 * 0.92 + white * 0.08;
    this.bpState2 = this.bpState2 * 0.85 + (this.bpState1 - this.bpState2) * 0.35;
    const air = this.bpState2 * 0.28;

    const s = (tone + air) * env * this.gain;
    outLR[0] += s * this.panL;
    outLR[1] += s * this.panR;
    this.age++;
    if (this.age >= this.duration) this.active = false;
  }
}

class SongAcousticProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.guqinPool = Array.from({ length: 10 }, () => new SilkGuqinVoice(sampleRate));
    this.guqinCursor = 0;
    this.bell = new BronzeBellVoice(sampleRate);
    this.xiao = new XiaoBreathVoice(sampleRate);
    this.scratch = new Float32Array(2);
    this.seed = 1113;

    this.ambientEnabled = false;
    this.windEnergy = 0.0;
    this.targetWindEnergy = 0.0;
    this.b0 = 0;
    this.b1 = 0;
    this.b2 = 0;
    this.lpL = 0;
    this.lpR = 0;

    this.port.onmessage = (e) => {
      const m = e.data;
      this.seed = (this.seed + 7919) >>> 0;
      if (m.type === 'guqin') {
        const v = this.guqinPool[this.guqinCursor];
        this.guqinCursor = (this.guqinCursor + 1) % this.guqinPool.length;
        v.trigger(m.freq, m.velocity ?? 0.7, m.pan ?? 0, Boolean(m.harmonic), this.seed);
      } else if (m.type === 'bell') {
        this.bell.trigger(m.freq ?? 110.0, m.velocity ?? 0.8);
      } else if (m.type === 'xiao') {
        this.xiao.trigger(m.freq ?? 293.66, m.duration ?? 5.6, m.velocity ?? 0.65, m.pan ?? 0.2);
      } else if (m.type === 'ambient') {
        this.ambientEnabled = Boolean(m.enabled);
        this.targetWindEnergy = m.energy ?? 0.15;
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length < 2) return true;
    const L = out[0];
    const R = out[1];

    for (let i = 0; i < L.length; i++) {
      this.scratch[0] = 0;
      this.scratch[1] = 0;

      for (let v = 0; v < this.guqinPool.length; v++) {
        this.guqinPool[v].processSample(this.scratch);
      }
      this.bell.processSample(this.scratch);
      this.xiao.processSample(this.scratch);

      if (this.ambientEnabled) {
        this.windEnergy += (this.targetWindEnergy - this.windEnergy) * 0.00025;
        const w = Math.random() * 2 - 1;
        this.b0 = 0.997 * this.b0 + w * 0.029;
        this.b1 = 0.985 * this.b1 + w * 0.032;
        this.b2 = 0.950 * this.b2 + w * 0.048;
        const pink = (this.b0 + this.b1 + this.b2) * 0.022 * this.windEnergy;
        const cut = 0.025 + Math.min(0.08, this.windEnergy * 0.04);
        this.lpL += cut * (pink - this.lpL);
        this.lpR += cut * (pink * 0.96 - this.lpR);
        this.scratch[0] += this.lpL;
        this.scratch[1] += this.lpR;
      }

      L[i] = Math.tanh(this.scratch[0]);
      R[i] = Math.tanh(this.scratch[1]);
    }
    return true;
  }
}

registerProcessor('song-acoustic-processor', SongAcousticProcessor);
