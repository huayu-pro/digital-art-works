/**
 * Mastering-Grade Inline AudioWorkletProcessor DSP Source (`src/audio/dspWorkletCode.ts`)
 * for NOON WITHOUT WEIGHT (《白炽正午》).
 *
 * Zero external files, 100% offline static inline Blob worklet running three physical DSP engines:
 *   1. 8-Voice Polyphonic 6-Modal Felt-Piano & Alabaster Resonator
 *      - 18ms velvet felt-hammer excitation impulse (850 Hz LP half-sine + 12% warm pink air)
 *      - 6 parallel high-Q 2nd-order modal resonators:
 *          ratios [1.0000, 2.0014, 3.0042, 4.0095, 5.0180, 6.0310]
 *          gains  [1.00,   0.36,   0.16,   0.07,   0.03,   0.012]
 *          T60    [4.6s,   3.2s,   2.1s,   1.3s,   0.8s,   0.45s]
 *      - Per-voice equal-power stereo panning
 *   2. 8x8 Orthogonal Hadamard FDN Velvet Hall Reverb
 *      - 8 mutually prime delay lines: [29.3, 37.1, 43.7, 53.3, 61.9, 71.3, 83.1, 97.7] ms
 *      - +-0.45 ms @ 0.17..0.31 Hz slow sinusoidal air-flow modulation (4-pt cubic Hermite)
 *      - Per-line 3400 Hz 1-pole air high-frequency absorption LP + uniform feedback g = 0.845
 *      - Fast 3-stage butterfly orthogonal 8x8 Hadamard matrix (1/sqrt(8) * H_8)
 *      - Odd/even cross-mixed wide stereo hall output
 *   3. Fluid-Coupled Warm Light Breathing Horizon & Particulate Sunlight Air Layer
 *      - 5-voice bandlimited warm wavetable with +-3.5 cents analog drift & 3.2s clickless glide
 *      - Dual 2-pole warm ladder LP filters (300..1380 Hz; 310..740 Hz resting breath)
 *      - Vorticity-coupled particulate pearl harmonic air silk
 *   4. Warm Analog Mastering Stage
 *      - tanh(x * 1.12) tape soft saturation
 *      - +2.4 dB @ 160 Hz RBJ low-shelf warmth
 *      - -4.2 dB @ 6.0 kHz RBJ high-shelf velvet de-harshness
 *      - Envelope-follower safety soft limiter (0% digital clipping)
 *      - 2.0s silk cosine-curve fade-in / fade-out master envelope
 */

export const WORKLET_PROCESSOR_NAME = 'noon-acoustic-sculpture';

export const DSP_WORKLET_CODE = /* js */ `
const TWO_PI = 6.283185307179586;
const LN_1000 = 6.907755278982137;
const INV_SQRT8 = 0.3535533905932738;
const DENORM_THRESH = 1e-20;

const MAX_VOICES = 8;
const NUM_MODES = 6;
const MODE_RATIOS = new Float64Array([1.0000, 2.0014, 3.0042, 4.0095, 5.0180, 6.0310]);
const MODE_GAINS  = new Float64Array([1.00,   0.36,   0.16,   0.07,   0.03,   0.012]);
const MODE_T60    = new Float64Array([4.6,    3.2,    2.1,    1.3,    0.8,    0.45]);

const FDN_CHANNELS = 8;
const FDN_DELAY_MS = new Float64Array([29.3, 37.1, 43.7, 53.3, 61.9, 71.3, 83.1, 97.7]);
const FDN_MOD_HZ   = new Float64Array([0.17, 0.19, 0.21, 0.23, 0.25, 0.27, 0.29, 0.31]);
const FDN_BUF_SIZE = 16384;
const FDN_BUF_MASK = FDN_BUF_SIZE - 1;

const HORIZON_VOICES = 5;
const HORIZON_DRIFT_HZ = new Float64Array([0.071, 0.089, 0.103, 0.117, 0.131]);
const HORIZON_PAN      = new Float64Array([-0.34, -0.17, 0.0, 0.17, 0.34]);
const HORIZON_WEIGHT   = new Float64Array([0.28,  0.23,  0.19, 0.16, 0.14]);
const WT_SIZE = 2048;
const WT_MASK = WT_SIZE - 1;

function flushDenorm(x) {
  return (x > -DENORM_THRESH && x < DENORM_THRESH) ? 0.0 : x;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function computeLowShelfCoeffs(fc, gainDb, slope, sr) {
  const safeFc = clamp(fc, 20.0, sr * 0.42);
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = TWO_PI * safeFc / sr;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = (sinW * 0.5) * Math.sqrt((A + 1.0 / A) * (1.0 / slope - 1.0) + 2.0);
  const twoSqrtAAlpha = 2.0 * Math.sqrt(A) * alpha;

  const b0 = A * ((A + 1.0) - (A - 1.0) * cosW + twoSqrtAAlpha);
  const b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * cosW);
  const b2 = A * ((A + 1.0) - (A - 1.0) * cosW - twoSqrtAAlpha);
  const a0 = (A + 1.0) + (A - 1.0) * cosW + twoSqrtAAlpha;
  const a1 = -2.0 * ((A - 1.0) + (A + 1.0) * cosW);
  const a2 = (A + 1.0) + (A - 1.0) * cosW - twoSqrtAAlpha;
  const invA0 = 1.0 / a0;
  return { b0: b0 * invA0, b1: b1 * invA0, b2: b2 * invA0, a1: a1 * invA0, a2: a2 * invA0 };
}

function computeHighShelfCoeffs(fc, gainDb, slope, sr) {
  const safeFc = clamp(fc, 20.0, sr * 0.42);
  const A = Math.pow(10.0, gainDb / 40.0);
  const w0 = TWO_PI * safeFc / sr;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = (sinW * 0.5) * Math.sqrt((A + 1.0 / A) * (1.0 / slope - 1.0) + 2.0);
  const twoSqrtAAlpha = 2.0 * Math.sqrt(A) * alpha;

  const b0 = A * ((A + 1.0) + (A - 1.0) * cosW + twoSqrtAAlpha);
  const b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cosW);
  const b2 = A * ((A + 1.0) + (A - 1.0) * cosW - twoSqrtAAlpha);
  const a0 = (A + 1.0) - (A - 1.0) * cosW + twoSqrtAAlpha;
  const a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cosW);
  const a2 = (A + 1.0) - (A - 1.0) * cosW - twoSqrtAAlpha;
  const invA0 = 1.0 / a0;
  return { b0: b0 * invA0, b1: b1 * invA0, b2: b2 * invA0, a1: a1 * invA0, a2: a2 * invA0 };
}

class NoonAcousticSculptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate || 48000;
    this.invSr = 1.0 / this.sr;

    // Deterministic xorshift32 PRNG + Paul Kellet 3-pole warm pink noise filter
    this.rngState = 0x13579bdf;
    this.pk0 = 0.0;
    this.pk1 = 0.0;
    this.pk2 = 0.0;

    // Hammer 850 Hz 1-pole lowpass coefficient
    this.hammerLen = Math.max(32, Math.round(0.018 * this.sr));
    this.hammerLpAlpha = 1.0 - Math.exp(-TWO_PI * 850.0 * this.invSr);

    // Engine 1: 8-Voice Polyphonic 6-Modal Felt-Piano & Alabaster Resonator Pool
    this.voices = [];
    for (let v = 0; v < MAX_VOICES; v++) {
      this.voices.push({
        active: false,
        age: 0,
        hammerIdx: 0,
        vel: 0.0,
        panL: 0.7071,
        panR: 0.7071,
        hammerLp: 0.0,
        excPrev1: 0.0,
        excPrev2: 0.0,
        lastSample: 0.0,
        a1: new Float64Array(NUM_MODES),
        a2: new Float64Array(NUM_MODES),
        b0: new Float64Array(NUM_MODES),
        y1: new Float64Array(NUM_MODES),
        y2: new Float64Array(NUM_MODES),
      });
    }
    this.stealDecayL = 0.0;
    this.stealDecayR = 0.0;
    this.stealAlpha = Math.exp(-1.0 / (0.004 * this.sr));

    // Engine 2: 8x8 Orthogonal Hadamard FDN Velvet Hall Reverb
    this.fdnBufs = [];
    this.fdnLp = new Float64Array(FDN_CHANNELS);
    this.fdnModPhase = new Float64Array(FDN_CHANNELS);
    this.fdnBaseSamples = new Float64Array(FDN_CHANNELS);
    this.fdnModInc = new Float64Array(FDN_CHANNELS);
    this.fdnReadOut = new Float64Array(FDN_CHANNELS);
    for (let c = 0; c < FDN_CHANNELS; c++) {
      this.fdnBufs.push(new Float32Array(FDN_BUF_SIZE));
      this.fdnBaseSamples[c] = FDN_DELAY_MS[c] * 0.001 * this.sr;
      this.fdnModPhase[c] = c * 0.7853981633974483;
      this.fdnModInc[c] = TWO_PI * FDN_MOD_HZ[c] * this.invSr;
    }
    this.fdnModDepthSamples = 0.00045 * this.sr; // +-0.45 ms
    this.fdnWriteIdx = 0;

    // Engine 3: 5-Voice Custom Warm Wavetable Horizon + Dual 2-Pole Warm Ladder LP
    this.wavetable = new Float32Array(WT_SIZE);
    for (let i = 0; i < WT_SIZE; i++) {
      const th = (i / WT_SIZE) * TWO_PI;
      this.wavetable[i] =
        (1.0 * Math.sin(th) +
          0.26 * Math.sin(2.0 * th) +
          0.11 * Math.sin(3.0 * th) +
          0.035 * Math.sin(4.0 * th) +
          0.012 * Math.sin(5.0 * th)) / 1.32;
    }
    this.horizonTargetFreq = new Float64Array([87.31, 130.97, 196.45, 218.28, 327.41]);
    this.horizonCurFreq    = new Float64Array([87.31, 130.97, 196.45, 218.28, 327.41]);
    this.horizonPhase      = new Float64Array([0.0, 0.19, 0.43, 0.67, 0.89]);
    this.horizonDriftPhase = new Float64Array([0.1, 1.3, 2.6, 3.9, 5.1]);
    this.horizonPanL       = new Float64Array(HORIZON_VOICES);
    this.horizonPanR       = new Float64Array(HORIZON_VOICES);
    for (let j = 0; j < HORIZON_VOICES; j++) {
      const pAng = (HORIZON_PAN[j] * 0.5 + 0.5) * (Math.PI * 0.5);
      this.horizonPanL[j] = Math.cos(pAng);
      this.horizonPanR[j] = Math.sin(pAng);
    }
    // 3.2s smooth 95% arrival time constant (tau = 3.2 / 3.0 = 1.067s)
    this.horizonFreqSlew = 1.0 - Math.exp(-this.invSr / 1.067);

    // Dual 2-pole warm ladder LP filter states (L and R)
    this.ladL1 = 0.0;
    this.ladL2 = 0.0;
    this.ladR1 = 0.0;
    this.ladR2 = 0.0;
    this.smoothCutoff = 440.0;

    // Particulate sunlight air layer (2 ultra-soft pearl overtones + filtered sunlit air)
    this.airPhaseA = 0.0;
    this.airPhaseB = 0.37;
    this.airBpZ1 = 0.0;
    this.airBpZ2 = 0.0;

    // Live control parameters smoothly slewed per sample (zero zipper noise)
    this.targetBreath = 0.5;
    this.smoothBreath = 0.5;
    this.targetSpeed = 0.0;
    this.smoothSpeed = 0.0;
    this.targetVort = 0.0;
    this.smoothVort = 0.0;
    this.targetFlux = 0.0;
    this.smoothFlux = 0.0;
    this.ctrlSlew = 1.0 - Math.exp(-this.invSr / 0.085);

    // Master 2.0s silk fade-in / fade-out envelope
    this.targetMaster = 0.0;
    this.masterFade = 0.0;
    this.masterFadeStep = this.invSr / 2.0;

    // Analog mastering EQ (+2.4 dB @ 160 Hz low shelf, -4.2 dB @ 6.0 kHz high shelf)
    this.lowShelf = computeLowShelfCoeffs(160.0, 2.4, 0.72, this.sr);
    this.highShelf = computeHighShelfCoeffs(6000.0, -4.2, 0.70, this.sr);
    this.lsL1 = 0.0; this.lsL2 = 0.0; this.lsR1 = 0.0; this.lsR2 = 0.0;
    this.hsL1 = 0.0; this.hsL2 = 0.0; this.hsR1 = 0.0; this.hsR2 = 0.0;

    // Safety soft limiter envelope (1.5ms attack, 90ms release)
    this.limEnv = 0.0;
    this.limAtt = 1.0 - Math.exp(-this.invSr / 0.0015);
    this.limRel = 1.0 - Math.exp(-this.invSr / 0.090);

    // Telemetry feedback to main thread (~10 Hz)
    this.meterSamples = 0;
    this.meterPeak = 0.0;
    this.meterInterval = Math.max(2048, Math.round(this.sr * 0.1));

    this.port.onmessage = (event) => this.handleMessage(event.data);
  }

  nextPinkNoise() {
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    const white = (this.rngState / 2147483648.0) - 1.0;

    // Paul Kellet 3-pole warm pinking approximation
    this.pk0 = 0.99765 * this.pk0 + white * 0.0990460;
    this.pk1 = 0.96300 * this.pk1 + white * 0.2965164;
    this.pk2 = 0.57000 * this.pk2 + white * 1.0526913;
    return clamp((this.pk0 + this.pk1 + this.pk2 + white * 0.1848) * 0.16, -1.0, 1.0);
  }

  triggerNote(msg) {
    const freq = clamp(Number(msg.freq) || 261.93, 45.0, this.sr * 0.18);
    const vel = clamp(Number(msg.velocity) || 0.45, 0.05, 1.0);
    const pan = clamp(Number(msg.pan) || 0.0, -0.85, 0.85);
    const decayScale = clamp(Number(msg.decayScale) || 1.0, 0.5, 1.8);
    const brilliance = clamp(Number(msg.brilliance) || 1.0, 0.4, 1.4);

    // Select free voice or steal oldest voice with click-guard transfer
    let chosen = null;
    for (let v = 0; v < MAX_VOICES; v++) {
      if (!this.voices[v].active) {
        chosen = this.voices[v];
        break;
      }
    }
    if (!chosen) {
      let oldestAge = -1;
      for (let v = 0; v < MAX_VOICES; v++) {
        if (this.voices[v].age > oldestAge) {
          oldestAge = this.voices[v].age;
          chosen = this.voices[v];
        }
      }
      if (chosen) {
        this.stealDecayL += chosen.lastSample * chosen.panL;
        this.stealDecayR += chosen.lastSample * chosen.panR;
      }
    }
    if (!chosen) return;

    chosen.active = true;
    chosen.age = 0;
    chosen.hammerIdx = 0;
    chosen.vel = vel;
    chosen.hammerLp = 0.0;
    chosen.excPrev1 = 0.0;
    chosen.excPrev2 = 0.0;
    chosen.lastSample = 0.0;

    // Equal-power stereo panning
    const theta = (pan * 0.5 + 0.5) * (Math.PI * 0.5);
    chosen.panL = Math.cos(theta);
    chosen.panR = Math.sin(theta);

    // String-impedance pitch coupling so C2 (65Hz) through E5 (662Hz) sing with balanced
    // studio warmth while keeping the 18ms 850Hz-LP felt-hammer overtone rolloff velvety
    const pitchNorm = freq / 261.93;
    const freqComp = 0.08 + 2.02 * Math.pow(pitchNorm, 1.62);

    for (let m = 0; m < NUM_MODES; m++) {
      const fm = freq * MODE_RATIOS[m];
      chosen.y1[m] = 0.0;
      chosen.y2[m] = 0.0;
      if (fm >= this.sr * 0.42) {
        chosen.b0[m] = 0.0;
        chosen.a1[m] = 0.0;
        chosen.a2[m] = 0.0;
        continue;
      }
      const t60 = Math.max(0.22, MODE_T60[m] * decayScale);
      const r = Math.exp(-LN_1000 / (t60 * this.sr));
      const omega = TWO_PI * fm * this.invSr;
      const modeTilt = m === 0 ? 1.0 : Math.pow(brilliance, m * 0.45);
      chosen.a1[m] = 2.0 * r * Math.cos(omega);
      chosen.a2[m] = -(r * r);
      // Calibrated felt-strike modal excitation gain (zero-DC bandpass resonator)
      chosen.b0[m] = 0.022 * MODE_GAINS[m] * modeTilt * freqComp;
    }
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'note':
        this.triggerNote(msg);
        break;
      case 'horizon':
        if (Array.isArray(msg.freqs)) {
          for (let j = 0; j < HORIZON_VOICES; j++) {
            const f = Number(msg.freqs[j]);
            if (Number.isFinite(f) && f >= 30.0 && f <= 2000.0) {
              this.horizonTargetFreq[j] = f;
              if (msg.snap) this.horizonCurFreq[j] = f;
            }
          }
        }
        break;
      case 'telemetry':
        if (Number.isFinite(msg.breath)) this.targetBreath = clamp(msg.breath, 0.0, 1.0);
        if (Number.isFinite(msg.meanSpeed)) this.targetSpeed = clamp(msg.meanSpeed, 0.0, 1.0);
        if (Number.isFinite(msg.vorticityEnergy)) this.targetVort = clamp(msg.vorticityEnergy, 0.0, 1.0);
        if (Number.isFinite(msg.chromaticFlux)) this.targetFlux = clamp(msg.chromaticFlux, 0.0, 1.0);
        break;
      case 'master':
        this.targetMaster = msg.enabled ? 1.0 : 0.0;
        break;
      default:
        break;
    }
  }

  readFdnCubic(buf, delaySamples) {
    let readPos = this.fdnWriteIdx - delaySamples;
    while (readPos < 0.0) readPos += FDN_BUF_SIZE;
    const i0 = Math.floor(readPos);
    const frac = readPos - i0;
    const yM1 = buf[(i0 - 1) & FDN_BUF_MASK];
    const y0  = buf[i0 & FDN_BUF_MASK];
    const y1  = buf[(i0 + 1) & FDN_BUF_MASK];
    const y2  = buf[(i0 + 2) & FDN_BUF_MASK];

    const c1 = 0.5 * (y1 - yM1);
    const c2 = yM1 - 2.5 * y0 + 2.0 * y1 - 0.5 * y2;
    const c3 = 0.5 * (y2 - yM1) + 1.5 * (y0 - y1);
    return ((c3 * frac + c2) * frac + c1) * frac + y0;
  }

  sampleWavetable(phase01) {
    const pos = phase01 * WT_SIZE;
    const idx = pos | 0;
    const frac = pos - idx;
    const s0 = this.wavetable[idx & WT_MASK];
    const s1 = this.wavetable[(idx + 1) & WT_MASK];
    return s0 + (s1 - s0) * frac;
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : out[0];
    const blockLen = outL.length;

    const ls = this.lowShelf;
    const hs = this.highShelf;

    for (let n = 0; n < blockLen; n++) {
      // 1. Master 2.0s silk fade-in / fade-out envelope (smooth cosine S-curve)
      if (this.masterFade < this.targetMaster) {
        this.masterFade = Math.min(this.targetMaster, this.masterFade + this.masterFadeStep);
      } else if (this.masterFade > this.targetMaster) {
        this.masterFade = Math.max(this.targetMaster, this.masterFade - this.masterFadeStep);
      }
      const masterGain = 0.5 - 0.5 * Math.cos(Math.PI * this.masterFade);

      // Smoothly slew control telemetry (zero zipper noise)
      this.smoothBreath += this.ctrlSlew * (this.targetBreath - this.smoothBreath);
      this.smoothSpeed  += this.ctrlSlew * (this.targetSpeed  - this.smoothSpeed);
      this.smoothVort   += this.ctrlSlew * (this.targetVort   - this.smoothVort);
      this.smoothFlux   += this.ctrlSlew * (this.targetFlux   - this.smoothFlux);

      const fluidEnergy = clamp(
        0.40 * this.smoothSpeed + 0.45 * this.smoothVort + 0.30 * this.smoothFlux,
        0.0,
        1.0
      );

      // Shared warm pink noise sample for felt-hammer friction & sunlit air
      const pink = this.nextPinkNoise();

      // 2. Engine 1: 8-Voice Polyphonic 6-Modal Felt-Piano & Alabaster Resonator
      let modalL = this.stealDecayL;
      let modalR = this.stealDecayR;
      this.stealDecayL = flushDenorm(this.stealDecayL * this.stealAlpha);
      this.stealDecayR = flushDenorm(this.stealDecayR * this.stealAlpha);

      for (let v = 0; v < MAX_VOICES; v++) {
        const voice = this.voices[v];
        if (!voice.active) continue;
        voice.age++;

        let exc = 0.0;
        if (voice.hammerIdx < this.hammerLen) {
          const u = voice.hammerIdx / this.hammerLen;
          // Slightly asymmetric velvet felt-hammer contact pulse (eliminates periodic spectral nulls)
          const halfSine = Math.sin(Math.PI * u) * (1.0 - 0.28 * u);
          const rawPulse = halfSine * (0.88 + 0.12 * pink) * voice.vel;
          voice.hammerLp += this.hammerLpAlpha * (rawPulse - voice.hammerLp);
          // Blend soft felt-body & gentle contact velocity for natural luminous attack
          exc = voice.hammerLp + 0.18 * (rawPulse - voice.hammerLp);
          voice.hammerIdx++;
        } else {
          voice.hammerLp = flushDenorm(voice.hammerLp * 0.96);
          exc = voice.hammerLp;
        }

        const xDiff = exc - voice.excPrev2;
        voice.excPrev2 = voice.excPrev1;
        voice.excPrev1 = exc;

        let voiceSum = 0.0;
        let energySq = 0.0;
        for (let m = 0; m < NUM_MODES; m++) {
          const b0 = voice.b0[m];
          if (b0 === 0.0) continue;
          const y = flushDenorm(b0 * xDiff + voice.a1[m] * voice.y1[m] + voice.a2[m] * voice.y2[m]);
          voice.y2[m] = voice.y1[m];
          voice.y1[m] = y;
          voiceSum += y;
          if (m < 2) energySq += y * y;
        }

        voice.lastSample = voiceSum;
        modalL += voiceSum * voice.panL;
        modalR += voiceSum * voice.panR;

        if (voice.hammerIdx >= this.hammerLen && energySq < 1e-11 && voice.age > this.hammerLen + 2400) {
          voice.active = false;
        }
      }

      // 3. Engine 3: Fluid-Coupled Warm Light Breathing Horizon + Particulate Sunlight Air
      let horL = 0.0;
      let horR = 0.0;
      for (let j = 0; j < HORIZON_VOICES; j++) {
        // 3.2s clickless just-intonation frequency slew
        const f = this.horizonCurFreq[j] + this.horizonFreqSlew * (this.horizonTargetFreq[j] - this.horizonCurFreq[j]);
        this.horizonCurFreq[j] = f;

        // Ultra-slow +-3.5 cents analog pitch drift
        let dp = this.horizonDriftPhase[j] + TWO_PI * HORIZON_DRIFT_HZ[j] * this.invSr;
        if (dp >= TWO_PI) dp -= TWO_PI;
        this.horizonDriftPhase[j] = dp;
        const driftMul = 1.0 + 0.002023 * Math.sin(dp); // exact 2^(3.5/1200) - 1 = 0.002023

        let ph = this.horizonPhase[j] + (f * driftMul) * this.invSr;
        if (ph >= 1.0) ph -= Math.floor(ph);
        this.horizonPhase[j] = ph;

        const wSample = this.sampleWavetable(ph) * HORIZON_WEIGHT[j];
        horL += wSample * this.horizonPanL[j];
        horR += wSample * this.horizonPanR[j];
      }

      // Resting: 310 <-> 740 Hz; Fluid vorticity & flux sweep open smoothly toward 1380 Hz
      const targetCutoff = clamp(
        310.0 + 430.0 * this.smoothBreath + 640.0 * fluidEnergy,
        300.0,
        1380.0
      );
      this.smoothCutoff += this.ctrlSlew * (targetCutoff - this.smoothCutoff);
      const ladG = Math.min(0.62, Math.tan(Math.PI * this.smoothCutoff * this.invSr));
      const ladA = ladG / (1.0 + ladG);

      // Dual 2-pole warm ladder LP with subtle internal tanh warmth
      const inLadL = horL - 0.16 * Math.tanh(this.ladL2);
      const vL1 = (inLadL - this.ladL1) * ladA;
      const sL1 = vL1 + this.ladL1;
      this.ladL1 = flushDenorm(sL1 + vL1);
      const vL2 = (sL1 - this.ladL2) * ladA;
      const sL2 = vL2 + this.ladL2;
      this.ladL2 = flushDenorm(sL2 + vL2);

      const inLadR = horR - 0.16 * Math.tanh(this.ladR2);
      const vR1 = (inLadR - this.ladR1) * ladA;
      const sR1 = vR1 + this.ladR1;
      this.ladR1 = flushDenorm(sR1 + vR1);
      const vR2 = (sR1 - this.ladR2) * ladA;
      const sR2 = vR2 + this.ladR2;
      this.ladR2 = flushDenorm(sR2 + vR2);

      const horizonBreathAmp = 0.22 + 0.06 * this.smoothBreath;
      const horizonOutL = sL2 * horizonBreathAmp;
      const horizonOutR = sR2 * horizonBreathAmp;

      // Particulate Sunlight Air Layer: whisper-soft pearl harmonic silk woken by fluid vorticity
      const airFreqA = clamp(this.horizonCurFreq[2] * 4.0, 520.0, 1760.0);
      const airFreqB = clamp(this.horizonCurFreq[4] * 3.0, 660.0, 2120.0);
      this.airPhaseA += airFreqA * this.invSr;
      if (this.airPhaseA >= 1.0) this.airPhaseA -= 1.0;
      this.airPhaseB += airFreqB * this.invSr;
      if (this.airPhaseB >= 1.0) this.airPhaseB -= 1.0;

      // Soft warm bandpass around ~2100 Hz on pink air
      const airLp = this.airBpZ1 + 0.24 * (pink - this.airBpZ1);
      this.airBpZ1 = flushDenorm(airLp);
      const airHp = airLp - this.airBpZ2;
      this.airBpZ2 = flushDenorm(this.airBpZ2 + 0.11 * (airLp - this.airBpZ2));

      const airGain = 0.008 * this.smoothBreath + 0.042 * fluidEnergy;
      const pearlA = Math.sin(TWO_PI * this.airPhaseA);
      const pearlB = Math.sin(TWO_PI * this.airPhaseB);
      const airL = (pearlA * 0.45 + pearlB * 0.25 + airHp * 0.55) * airGain;
      const airR = (pearlB * 0.45 + pearlA * 0.25 - airHp * 0.55) * airGain;

      // 4. Engine 2: 8x8 Orthogonal Hadamard FDN Velvet Hall Reverb
      const fdnInL = modalL * 0.78 + horizonOutL * 0.36 + airL * 0.85;
      const fdnInR = modalR * 0.78 + horizonOutR * 0.36 + airR * 0.85;

      // Per-channel air high-frequency absorption LP (3400 Hz resting -> 3950 Hz bloom)
      const airCutoff = 3400.0 + 550.0 * fluidEnergy;
      const fdnLpAlpha = 1.0 - Math.exp(-TWO_PI * airCutoff * this.invSr);
      // Uniform feedback g = 0.845 resting -> softly opens to 0.895 on fluid bloom (unconditionally < 0.91)
      const fdnG = 0.845 + 0.050 * fluidEnergy;

      for (let c = 0; c < FDN_CHANNELS; c++) {
        let mp = this.fdnModPhase[c] + this.fdnModInc[c];
        if (mp >= TWO_PI) mp -= TWO_PI;
        this.fdnModPhase[c] = mp;

        const modDelay = this.fdnBaseSamples[c] + this.fdnModDepthSamples * Math.sin(mp);
        const rawRead = this.readFdnCubic(this.fdnBufs[c], modDelay);
        const damped = flushDenorm(this.fdnLp[c] + fdnLpAlpha * (rawRead - this.fdnLp[c]));
        this.fdnLp[c] = damped;
        this.fdnReadOut[c] = damped;
      }

      const d0 = this.fdnReadOut[0], d1 = this.fdnReadOut[1], d2 = this.fdnReadOut[2], d3 = this.fdnReadOut[3];
      const d4 = this.fdnReadOut[4], d5 = this.fdnReadOut[5], d6 = this.fdnReadOut[6], d7 = this.fdnReadOut[7];

      // 3-Stage Fast Orthogonal 8x8 Butterfly Hadamard Transform (1/sqrt(8) * H_8)
      const s1_0 = d0 + d1, s1_1 = d0 - d1, s1_2 = d2 + d3, s1_3 = d2 - d3;
      const s1_4 = d4 + d5, s1_5 = d4 - d5, s1_6 = d6 + d7, s1_7 = d6 - d7;

      const s2_0 = s1_0 + s1_2, s2_1 = s1_1 + s1_3, s2_2 = s1_0 - s1_2, s2_3 = s1_1 - s1_3;
      const s2_4 = s1_4 + s1_6, s2_5 = s1_5 + s1_7, s2_6 = s1_4 - s1_6, s2_7 = s1_5 - s1_7;

      const h0 = (s2_0 + s2_4) * INV_SQRT8;
      const h1 = (s2_1 + s2_5) * INV_SQRT8;
      const h2 = (s2_2 + s2_6) * INV_SQRT8;
      const h3 = (s2_3 + s2_7) * INV_SQRT8;
      const h4 = (s2_0 - s2_4) * INV_SQRT8;
      const h5 = (s2_1 - s2_5) * INV_SQRT8;
      const h6 = (s2_2 - s2_6) * INV_SQRT8;
      const h7 = (s2_3 - s2_7) * INV_SQRT8;

      const wi = this.fdnWriteIdx;
      const inj = 0.34;
      this.fdnBufs[0][wi] = flushDenorm( h0 * fdnG + fdnInL * inj);
      this.fdnBufs[1][wi] = flushDenorm( h1 * fdnG + fdnInR * inj);
      this.fdnBufs[2][wi] = flushDenorm( h2 * fdnG - fdnInL * inj);
      this.fdnBufs[3][wi] = flushDenorm( h3 * fdnG - fdnInR * inj);
      this.fdnBufs[4][wi] = flushDenorm( h4 * fdnG + fdnInL * inj);
      this.fdnBufs[5][wi] = flushDenorm( h5 * fdnG - fdnInR * inj);
      this.fdnBufs[6][wi] = flushDenorm( h6 * fdnG - fdnInL * inj);
      this.fdnBufs[7][wi] = flushDenorm( h7 * fdnG + fdnInR * inj);
      this.fdnWriteIdx = (wi + 1) & FDN_BUF_MASK;

      // Cross-mixed odd/even wide true-stereo hall output
      const revL = 0.25 * (d0 - d2 + d4 - d6) + 0.08 * (d1 - d3 + d5 - d7);
      const revR = 0.25 * (d1 - d3 + d5 - d7) - 0.08 * (d0 - d2 + d4 - d6);

      const wetMix = 0.56 + 0.14 * fluidEnergy;
      const sumL = modalL * 0.68 + horizonOutL * 0.88 + airL * 0.55 + revL * wetMix;
      const sumR = modalR * 0.68 + horizonOutR * 0.88 + airR * 0.55 + revR * wetMix;

      // 5. Warm Analog Mastering Chain
      // 5A. Gentle tape soft saturation: tanh(x * 1.12)
      const satL = Math.tanh(sumL * 1.12);
      const satR = Math.tanh(sumR * 1.12);

      // 5B. Low-Shelf Warmth (+2.4 dB @ 160 Hz) — Direct Form II Transposed
      const lsOutL = ls.b0 * satL + this.lsL1;
      this.lsL1 = flushDenorm(ls.b1 * satL - ls.a1 * lsOutL + this.lsL2);
      this.lsL2 = flushDenorm(ls.b2 * satL - ls.a2 * lsOutL);

      const lsOutR = ls.b0 * satR + this.lsR1;
      this.lsR1 = flushDenorm(ls.b1 * satR - ls.a1 * lsOutR + this.lsR2);
      this.lsR2 = flushDenorm(ls.b2 * satR - ls.a2 * lsOutR);

      // 5C. High-Shelf Velvet De-Harshness (-4.2 dB @ 6.0 kHz)
      const hsOutL = hs.b0 * lsOutL + this.hsL1;
      this.hsL1 = flushDenorm(hs.b1 * lsOutL - hs.a1 * hsOutL + this.hsL2);
      this.hsL2 = flushDenorm(hs.b2 * lsOutL - hs.a2 * hsOutL);

      const hsOutR = hs.b0 * lsOutR + this.hsR1;
      this.hsR1 = flushDenorm(hs.b1 * lsOutR - hs.a1 * hsOutR + this.hsR2);
      this.hsR2 = flushDenorm(hs.b2 * lsOutR - hs.a2 * hsOutR);

      // 5D. Safety Soft Limiter (0% digital clipping)
      const absPeak = Math.max(Math.abs(hsOutL), Math.abs(hsOutR));
      const limCoeff = absPeak > this.limEnv ? this.limAtt : this.limRel;
      this.limEnv = flushDenorm(this.limEnv + limCoeff * (absPeak - this.limEnv));
      const limGain = this.limEnv > 0.84 ? (0.84 / this.limEnv) : 1.0;

      let finalL = Math.tanh(hsOutL * limGain * masterGain);
      let finalR = Math.tanh(hsOutR * limGain * masterGain);

      // Anti-NaN ultimate safety guard
      if (!Number.isFinite(finalL) || !Number.isFinite(finalR)) {
        finalL = 0.0;
        finalR = 0.0;
        this.lsL1 = this.lsL2 = this.lsR1 = this.lsR2 = 0.0;
        this.hsL1 = this.hsL2 = this.hsR1 = this.hsR2 = 0.0;
        this.ladL1 = this.ladL2 = this.ladR1 = this.ladR2 = 0.0;
      }

      outL[n] = finalL;
      if (outR !== outL) outR[n] = finalR;

      const pk = Math.max(Math.abs(finalL), Math.abs(finalR));
      if (pk > this.meterPeak) this.meterPeak = pk;
    }

    this.meterSamples += blockLen;
    if (this.meterSamples >= this.meterInterval) {
      let activeVoices = 0;
      for (let v = 0; v < MAX_VOICES; v++) {
        if (this.voices[v].active) activeVoices++;
      }
      this.port.postMessage({
        type: 'meter',
        activeVoices,
        cutoffHz: Math.round(this.smoothCutoff),
        peak: Number(this.meterPeak.toFixed(4)),
        masterGain: Number((0.5 - 0.5 * Math.cos(Math.PI * this.masterFade)).toFixed(4)),
      });
      this.meterSamples = 0;
      this.meterPeak = 0.0;
    }

    return true;
  }
}

registerProcessor('${WORKLET_PROCESSOR_NAME}', NoonAcousticSculptureProcessor);
`;
