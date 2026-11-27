(function (global) {
  'use strict';

  var SOMNUS = global.SOMNUS;
  if (!SOMNUS) {
    return;
  }

  var MATH = SOMNUS.MATH;
  var EVENTS = SOMNUS.EVENTS;

  var UNLOCK_FADE_SEC = 4.0;
  var NOMINAL_MASTER_GAIN = 0.78;
  var REVERB_DURATION_SEC = 6.5;
  var CHOIR_CYCLE_SEC = 18.0;

  // Vocal formant targets: /u/ -> /a/ -> /o/ -> /u/
  var VOWEL_U = [300, 870, 2240];
  var VOWEL_A = [730, 1090, 2440];
  var VOWEL_O = [570, 840, 2410];

  // Choir base cluster pitches (A2, D3, F3 — dark modal harmonic bed below F1)
  var CHOIR_BASE_FREQS = [110.0, 146.83, 174.61];
  var CHOIR_VIB_RATES = [0.19, 0.27, 0.34];
  var CHOIR_VIB_DEPTHS = [12.0, 14.5, 16.0];

  // Glass harmonica minor-2nd & suspended-9th eerie interval pool
  var GLASS_PATTERNS = [
    [587.33, 622.25],   // D5 - Eb5 (minor 2nd)
    [880.00, 932.33],   // A5 - Bb5 (minor 2nd)
    [659.25, 698.46],   // E5 - F5  (sus9 / b2)
    [587.33, 659.25],   // D5 - E5  (suspended 9th)
    [1108.73, 1174.66], // C#6 - D6 (distant b2)
    [739.99, 698.46]    // F#5 - F5 (cross-relation)
  ];

  // False Awakening 0~0.9s cruel morning major-9 shimmer frequencies
  var FA_MORNING_FREQS = [587.33, 739.99, 880.00, 1108.73, 1318.51];

  // Stage 6 Seam Touch Climax pure-5th abyssal glass resonance chord (D4 - A4 - D5 - A5 - D6)
  var SEAM_CHORD_FREQS = [293.66, 440.00, 587.33, 880.00, 1174.66];
  // Stage 11 The Quiet Floor suspended deep-sea elegy chord (D3 + A3 + E4 + F4 slightly detuned)
  var QUIET_CHORD_FREQS = [146.83, 220.00, 329.63, 349.23];
  var QUIET_CHORD_DETUNES = [-4.5, 3.2, -5.8, 6.4];
  var SEAM_GLIDE_LEFT_START = 293.66;  // D4
  var SEAM_GLIDE_RIGHT_START = 311.13; // Eb4 (icy minor 2nd)
  var SEAM_GLIDE_TARGET = 302.27;      // Unison convergence before pure-5th bloom
  var SCHISM_DETUNE_LOOP_SEC = 6.0;
  // Exact -6 cents continuous downward Doppler slope: 1 - 2^(-6/1200) = 0.0034597 s/s
  var SCHISM_DETUNE_DEPTH_SEC = 6.0 * (1.0 - Math.pow(2, -6.0 / 1200.0));

  var initialized = false;
  var gestureBound = false;
  var ctx = null;
  var graphReady = false;

  // Core routing & protection nodes
  var submergedBus = null;
  var worldHPF = null;
  var worldLPF = null;
  var reverbSend = null;
  var reverbPreHPF = null;
  var convolver = null;
  var reverbReturn = null;
  var faShimmerBus = null;
  var impactBus = null;
  var softClipper = null;
  var compressor = null;
  var masterGain = null;
  var analyser = null;

  // Shared synthesized audio buffers
  var breathNoiseBuf = null;
  var burstNoiseBuf = null;

  // Layer 1: Amniotic heartbeat dedicated 95Hz steep lowpass bus
  var hbBus = null;
  var hbLPF1 = null;
  var hbLPF2 = null;
  var prevHeartbeatPhase = 0;
  var hasHeartbeatRef = false;
  var subPulseEnv = 0;

  // Layer 2: Shepard-Risset 6-voice velvet descending glissando
  var shepardBus = null;
  var shepardLPF = null;
  var shepardVoices = [];
  var shepardCycle = 0.12;

  // Layer 3: Vocal Formant Choir
  var choirVoices = [];
  var choirBreathGain = null;
  var choirFormants = [];
  var choirOutBus = null;
  var choirDryGain = null;
  var choirWetGain = null;
  var choirCycle = 0;

  // Layer 4: Glass Harmonica scheduler & dedicated bus
  var glassBus = null;
  var glassTimer = 4.5;
  var lastGlassIdx = -1;

  // Stage 6: True Stereo Temporal Split (L=NOW, R=1.85s dark -6 cents delayed), Breath Airflow & Seam Touch Voices
  var breathAirBus = null;
  var breathAirBPF = null;
  var breathAirGain = null;
  var schismSplitIn = null;
  var schismNormalDry = null;
  var schismNormalWet = null;
  var schismLeftGain = null;
  var schismRightGain = null;
  var schismDelayA = null;
  var schismDelayB = null;
  var schismRightLPF = null;
  var schismWetSend = null;
  var seamVoiceL = null;
  var seamVoiceR = null;
  var seamChargeSmoothed = 0;

  // Stage 8: Somatic Drowning (Tactile wet-glass wipe noise & underwater ear muffling)
  var wipeBPF = null;
  var wipeLPF = null;
  var wipeGain = null;

  // Stage 9: Tactile Abyss (Karplus-Strong underwater strings, taut wet-rope resonance, abyssal knocks)
  var STRING_BASE_FREQS = [73.42, 110.00, 155.56, 174.61, 261.63]; // D2, A2, Eb3, F3, C4
  var STRING_DURATION_SEC = 4.2;
  var MAX_ACTIVE_STRINGS = 6;
  var activeStringVoices = 0;
  var relicCordOsc = null;
  var relicCordSubOsc = null;
  var relicCordLPF = null;
  var relicCordNoiseBPF = null;
  var relicCordGain = null;
  var relicTensionSmoothed = 0;

  // Layer 5: Interactive synesthesia & False Awakening states
  var unlockElapsed = 0;
  var vortexAudio = 0;
  var faWasActive = false;
  var faDropFired = false;
  var faActiveShimmerNodes = [];

  // Stage 11: The Quiet Floor suspended D3+A3+E4+F4 elegy bus
  var quietChordBus = null;
  var quietChordVoices = [];

  // Stage 12: Basinski 16.0s Disintegration Loop, Heavy-Liquid Tank Slosh & Wet-Plate Shutter
  var TAPE_LOOP_SEC = 16.0;
  var MAX_TAPE_IMPRINTS = 24;
  var DISINTEGRATION_WHISPERS = [
    ['声', '在', '散'],
    ['声', '沉', '于', '梦']
  ];
  var tapeImprints = [];
  var tapeHead = 0;
  var disintWhisperIdx = 0;
  var disintWhisperCooldown = 0;
  var sloshNoiseBuf = null;
  var sloshLPF = null;
  var sloshBPF = null;
  var sloshGain = null;
  var sloshPanner = null;

  // Stage 15: Apnea Vacuum Window (-42dB dry/wet pullout for 2.4s + 36Hz eardrum pressure + 28s cooldown)
  var APNEA_VACUUM_SEC = 2.4;
  var APNEA_COOLDOWN_SEC = 28.0;
  var APNEA_DUCK_GAIN = 0.00794; // exact -42dB
  var APNEA_PRESSURE_HZ = 36.0;
  var APNEA_REVERB_BASE = 0.64;
  var apneaDryDuck = null;
  var apneaPressureGain = null;
  var apneaActive = false;
  var apneaElapsed = 0;
  var apneaCooldown = 0;
  var apneaSoloBeatFired = false;
  var apneaReturnSighFired = false;
  var prevBreathPhaseForApnea = 0;
  var hasBreathPhaseRef = false;

  // Pre-allocated zero-GC waveform scratch buffer
  var internalWaveBuf = new Uint8Array(64);

  function setTargetSafe(param, value, now, tc) {
    if (!param || typeof param.setTargetAtTime !== 'function') {
      return;
    }
    var safeVal = typeof value === 'number' && isFinite(value) ? value : 0;
    param.setTargetAtTime(safeVal, now, Math.max(0.004, tc || 0.04));
  }

  function createSoftLimiterCurve() {
    var samples = 4096;
    var curve = new Float32Array(samples);
    var drive = 1.18;
    var norm = Math.tanh(drive);
    for (var i = 0; i < samples; i++) {
      var x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  function buildBreathNoiseBuffer(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.floor(sr * 3.0);
    var buf = audioCtx.createBuffer(2, len, sr);
    var seed = 0x19a4c7d1;
    var cross = Math.floor(sr * 0.12);

    for (var ch = 0; ch < 2; ch++) {
      var data = buf.getChannelData(ch);
      var b0 = 0;
      var b1 = 0;
      var b2 = 0;
      for (var i = 0; i < len; i++) {
        seed ^= (seed << 13);
        seed ^= (seed >>> 17);
        seed ^= (seed << 5);
        var white = ((seed >>> 0) / 4294967296) * 2 - 1;
        // Gentle pink-tilted airy breath noise
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.22) * 0.34;
      }
      // Seamless loop boundary crossfade
      for (var k = 0; k < cross; k++) {
        var u = k / cross;
        var tailIdx = len - cross + k;
        data[tailIdx] = data[tailIdx] * (1 - u) + data[k] * u;
      }
    }
    return buf;
  }

  function buildBurstNoiseBuffer(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.floor(sr * 1.6);
    var buf = audioCtx.createBuffer(2, len, sr);
    var seed = 0x6b2f91e3;
    for (var ch = 0; ch < 2; ch++) {
      var data = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        seed ^= (seed << 13);
        seed ^= (seed >>> 17);
        seed ^= (seed << 5);
        data[i] = ((seed >>> 0) / 4294967296) * 2 - 1;
      }
    }
    return buf;
  }

  function buildSloshBrownNoiseBuffer(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.floor(sr * 3.0);
    var buf = audioCtx.createBuffer(2, len, sr);
    var seed = 0x41c64e6d;
    var cross = Math.floor(sr * 0.14);

    for (var ch = 0; ch < 2; ch++) {
      var data = buf.getChannelData(ch);
      var brown = 0;
      for (var i = 0; i < len; i++) {
        seed ^= (seed << 13);
        seed ^= (seed >>> 17);
        seed ^= (seed << 5);
        var white = ((seed >>> 0) / 4294967296) * 2 - 1;
        brown = (brown + 0.032 * white) * 0.986;
        data[i] = MATH.clamp(brown * 2.8, -0.88, 0.88);
      }
      for (var k = 0; k < cross; k++) {
        var u = k / cross;
        var tailIdx = len - cross + k;
        data[tailIdx] = data[tailIdx] * (1 - u) + data[k] * u;
      }
    }
    return buf;
  }

  function buildDeepSeaReverbBuffer(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.floor(sr * REVERB_DURATION_SEC);
    var buf = audioCtx.createBuffer(2, len, sr);

    // Sparse cavernous early reflection taps (in seconds)
    var earlyTaps = [0.034, 0.067, 0.109, 0.163, 0.227, 0.311];
    var seedL = 0x31415927;
    var seedR = 0x27182819;

    for (var ch = 0; ch < 2; ch++) {
      var data = buf.getChannelData(ch);
      var seed = ch === 0 ? seedL : seedR;
      var lpState = 0;
      var lpState2 = 0;
      var sumSq = 0;

      for (var i = 0; i < len; i++) {
        var t = i / sr;
        var normT = t / REVERB_DURATION_SEC;

        seed ^= (seed << 13);
        seed ^= (seed >>> 17);
        seed ^= (seed << 5);
        var white = ((seed >>> 0) / 4294967296) * 2 - 1;

        // Progressive underwater high-frequency damping across 6.5s tail
        var dampAlpha = 0.055 + 0.30 * Math.exp(-t * 0.62);
        lpState += dampAlpha * (white - lpState);
        lpState2 += (dampAlpha * 1.15) * (lpState - lpState2);

        // Smooth foggy 90ms swell + deep cathedral decay + exact zero tail closure
        var swell = MATH.smoothstep(0.0, 0.092, t);
        var tailClose = 1.0 - MATH.smoothstep(0.86, 1.0, normT);
        var decay = Math.exp(-t * 0.74) * 0.76 + Math.exp(-t * 2.15) * 0.24;

        var sample = lpState2 * swell * decay * tailClose;
        data[i] = sample;
        sumSq += sample * sample;
      }

      // Inject dark early sanctuary reflections
      for (var e = 0; e < earlyTaps.length; e++) {
        var tapSec = earlyTaps[e] + (ch === 1 ? 0.0045 : 0);
        var tapIdx = Math.floor(tapSec * sr);
        var tapGain = 0.14 * Math.pow(0.76, e) * (e % 2 === 0 ? 1 : -1);
        for (var w = 0; w < 24 && tapIdx + w < len; w++) {
          var win = Math.sin((w / 23) * Math.PI);
          data[tapIdx + w] += tapGain * win * 0.18;
        }
      }

      // Normalize RMS for safe, consistent ConvolverNode headroom
      var rms = Math.sqrt(sumSq / Math.max(1, len));
      var scale = rms > 0.0001 ? (0.115 / rms) : 1.0;
      for (var j = 0; j < len; j++) {
        data[j] = MATH.clamp(data[j] * scale, -0.85, 0.85);
      }
    }

    return buf;
  }

  function createPannerIfSupported(audioCtx, panValue) {
    if (typeof audioCtx.createStereoPanner === 'function') {
      var panner = audioCtx.createStereoPanner();
      panner.pan.value = MATH.clamp(panValue, -1, 1);
      return panner;
    }
    return null;
  }

  // Dual-tap Hann-windowed Doppler control buffers for click-free constant -6 cents ghost detune
  function buildDetuneControlBuffers(audioCtx) {
    var sr = audioCtx.sampleRate || 44100;
    var len = Math.max(1024, Math.floor(sr * SCHISM_DETUNE_LOOP_SEC));
    var delayBuf = audioCtx.createBuffer(2, len, sr);
    var winBuf = audioCtx.createBuffer(2, len, sr);
    var dA = delayBuf.getChannelData(0);
    var dB = delayBuf.getChannelData(1);
    var wA = winBuf.getChannelData(0);
    var wB = winBuf.getChannelData(1);

    for (var i = 0; i < len; i++) {
      var pA = i / len;
      var pB = MATH.fract(pA + 0.5);
      // Delay ramps linearly upward so playback rate = 1 - d(tau)/dt = 2^(-6/1200) (-6 cents)
      // Discontinuous wrap occurs strictly where sin^2 window === 0.0 -> zero click
      dA[i] = pA * SCHISM_DETUNE_DEPTH_SEC;
      dB[i] = pB * SCHISM_DETUNE_DEPTH_SEC;
      var sA = Math.sin(Math.PI * pA);
      var sB = Math.sin(Math.PI * pB);
      wA[i] = sA * sA;
      wB[i] = sB * sB;
    }
    return { delayBuf: delayBuf, winBuf: winBuf };
  }

  function buildAudioGraph() {
    if (graphReady || !ctx) {
      return;
    }
    var now = ctx.currentTime;

    breathNoiseBuf = buildBreathNoiseBuffer(ctx);
    burstNoiseBuf = buildBurstNoiseBuffer(ctx);
    sloshNoiseBuf = buildSloshBrownNoiseBuffer(ctx);

    // Master protection chain: submergedBus -> worldHPF -> worldLPF -> softClipper -> compressor -> masterGain -> analyser -> destination
    submergedBus = ctx.createGain();
    submergedBus.gain.setValueAtTime(1.0, now);

    worldHPF = ctx.createBiquadFilter();
    worldHPF.type = 'highpass';
    worldHPF.frequency.setValueAtTime(18, now);
    worldHPF.Q.setValueAtTime(0.72, now);

    worldLPF = ctx.createBiquadFilter();
    worldLPF.type = 'lowpass';
    worldLPF.frequency.setValueAtTime(6800, now);
    worldLPF.Q.setValueAtTime(0.68, now);

    softClipper = ctx.createWaveShaper();
    softClipper.curve = createSoftLimiterCurve();
    softClipper.oversample = '2x';

    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-11, now);
    compressor.knee.setValueAtTime(18, now);
    compressor.ratio.setValueAtTime(6, now);
    compressor.attack.setValueAtTime(0.008, now);
    compressor.release.setValueAtTime(0.24, now);

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);

    analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.72;

    submergedBus.connect(worldHPF);
    worldHPF.connect(worldLPF);
    worldLPF.connect(softClipper);
    softClipper.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    // 6.5s Algorithmic Deep-Sea Reverb Bus
    reverbSend = ctx.createGain();
    reverbSend.gain.setValueAtTime(1.0, now);

    reverbPreHPF = ctx.createBiquadFilter();
    reverbPreHPF.type = 'highpass';
    reverbPreHPF.frequency.setValueAtTime(115, now);
    reverbPreHPF.Q.setValueAtTime(0.7, now);

    convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = buildDeepSeaReverbBuffer(ctx);

    reverbReturn = ctx.createGain();
    reverbReturn.gain.setValueAtTime(0.64, now);

    reverbSend.connect(reverbPreHPF);
    reverbPreHPF.connect(convolver);
    convolver.connect(reverbReturn);
    reverbReturn.connect(worldLPF);

    // Dedicated False Awakening Morning Shimmer Bus (clears above HPF vacuum)
    faShimmerBus = ctx.createGain();
    faShimmerBus.gain.setValueAtTime(0.0001, now);
    var faShimmerDry = ctx.createGain();
    faShimmerDry.gain.setValueAtTime(0.36, now);
    var faShimmerWet = ctx.createGain();
    faShimmerWet.gain.setValueAtTime(0.85, now);
    faShimmerBus.connect(faShimmerDry);
    faShimmerDry.connect(softClipper);
    faShimmerBus.connect(faShimmerWet);
    faShimmerWet.connect(reverbSend);

    // Impact Bus (0.9s Abyssal Slam, 80ms Film Tear, Tab Caught Recoil)
    impactBus = ctx.createGain();
    impactBus.gain.setValueAtTime(1.0, now);
    var impactWet = ctx.createGain();
    impactWet.gain.setValueAtTime(0.24, now);
    impactBus.connect(softClipper);
    impactBus.connect(impactWet);
    impactWet.connect(reverbSend);

    // LAYER 1: Amniotic Heartbeat dual-cascaded 95Hz LPF bus
    hbBus = ctx.createGain();
    hbBus.gain.setValueAtTime(1.0, now);
    hbLPF1 = ctx.createBiquadFilter();
    hbLPF1.type = 'lowpass';
    hbLPF1.frequency.setValueAtTime(95, now);
    hbLPF1.Q.setValueAtTime(1.15, now);
    hbLPF2 = ctx.createBiquadFilter();
    hbLPF2.type = 'lowpass';
    hbLPF2.frequency.setValueAtTime(95, now);
    hbLPF2.Q.setValueAtTime(0.72, now);
    hbBus.connect(hbLPF1);
    hbLPF1.connect(hbLPF2);
    hbLPF2.connect(submergedBus);

    // LAYER 2: 6-voice Velvet Shepard-Risset Infinite Descending Glissando
    shepardBus = ctx.createGain();
    shepardBus.gain.setValueAtTime(0.16, now);
    shepardLPF = ctx.createBiquadFilter();
    shepardLPF.type = 'lowpass';
    shepardLPF.frequency.setValueAtTime(1380, now);
    shepardLPF.Q.setValueAtTime(0.65, now);
    var shepardWet = ctx.createGain();
    shepardWet.gain.setValueAtTime(0.22, now);
    shepardBus.connect(shepardLPF);
    shepardLPF.connect(submergedBus);
    shepardLPF.connect(shepardWet);
    shepardWet.connect(reverbSend);

    shepardVoices = [];
    var panLayout = [-0.45, -0.27, -0.09, 0.09, 0.27, 0.45];
    for (var s = 0; s < 6; s++) {
      var sOsc = ctx.createOscillator();
      sOsc.type = 'sine';
      var uInit = 1.0 - MATH.fract(shepardCycle + s / 6.0);
      sOsc.frequency.setValueAtTime(36.708 * Math.pow(2, uInit * 6.0), now);

      var sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.0001, now);

      var sPan = createPannerIfSupported(ctx, panLayout[s]);
      sOsc.connect(sGain);
      if (sPan) {
        sGain.connect(sPan);
        sPan.connect(shepardBus);
      } else {
        sGain.connect(shepardBus);
      }
      sOsc.start(now);

      shepardVoices.push({
        osc: sOsc,
        gain: sGain,
        prevU: uInit
      });
    }

    // LAYER 3: Pure-Code Vocal Formant Ghost Choir
    var choirPreHPF = ctx.createBiquadFilter();
    choirPreHPF.type = 'highpass';
    choirPreHPF.frequency.setValueAtTime(85, now);
    var choirPreLPF = ctx.createBiquadFilter();
    choirPreLPF.type = 'lowpass';
    choirPreLPF.frequency.setValueAtTime(3100, now);
    choirPreLPF.Q.setValueAtTime(0.6, now);

    var choirFormantIn = ctx.createGain();
    choirFormantIn.gain.setValueAtTime(1.0, now);
    choirPreHPF.connect(choirPreLPF);
    choirPreLPF.connect(choirFormantIn);

    choirVoices = [];
    var choirDetunes = [-6.5, 1.5, 6.0];
    for (var c = 0; c < 3; c++) {
      var baseF = CHOIR_BASE_FREQS[c];

      var saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.setValueAtTime(baseF, now);
      saw.detune.setValueAtTime(choirDetunes[c], now);

      var tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(baseF, now);
      tri.detune.setValueAtTime(-choirDetunes[c] * 0.85, now);

      var sawGain = ctx.createGain();
      sawGain.gain.setValueAtTime(0.19, now);
      var triGain = ctx.createGain();
      triGain.gain.setValueAtTime(0.14, now);

      // Slow asynchronous LFO vibrato per choral micro-cluster
      var lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(CHOIR_VIB_RATES[c], now);
      var lfoDepth = ctx.createGain();
      lfoDepth.gain.setValueAtTime(CHOIR_VIB_DEPTHS[c], now);

      lfo.connect(lfoDepth);
      lfoDepth.connect(saw.detune);
      lfoDepth.connect(tri.detune);

      saw.connect(sawGain);
      tri.connect(triGain);
      sawGain.connect(choirPreHPF);
      triGain.connect(choirPreHPF);

      saw.start(now);
      tri.start(now);
      lfo.start(now);

      choirVoices.push({
        baseFreq: baseF,
        saw: saw,
        tri: tri,
        lfo: lfo
      });
    }

    // Light airy breath white noise mixed into the vocal tract formants
    var breathSrc = ctx.createBufferSource();
    breathSrc.buffer = breathNoiseBuf;
    breathSrc.loop = true;
    var breathBPF = ctx.createBiquadFilter();
    breathBPF.type = 'bandpass';
    breathBPF.frequency.setValueAtTime(1450, now);
    breathBPF.Q.setValueAtTime(0.85, now);
    choirBreathGain = ctx.createGain();
    choirBreathGain.gain.setValueAtTime(0.042, now);
    breathSrc.connect(breathBPF);
    breathBPF.connect(choirBreathGain);
    choirBreathGain.connect(choirFormantIn);
    breathSrc.start(now);

    // 3 Parallel High-Q Bandpass Vocal Formant Filters (F1, F2, F3)
    // Routed through Stage 6 True Stereo Temporal Split matrix alongside Glass Harmonica & Breath Airflow
    schismSplitIn = ctx.createGain();
    schismSplitIn.gain.setValueAtTime(1.0, now);

    // Pre-schism normal stereo dry/wet bus (crossfades cleanly to 0 as schismIntensity -> 1)
    apneaDryDuck = ctx.createGain();
    apneaDryDuck.gain.setValueAtTime(1.0, now);
    schismSplitIn.connect(apneaDryDuck);

    schismNormalDry = ctx.createGain();
    schismNormalDry.gain.setValueAtTime(0.24, now);
    schismNormalWet = ctx.createGain();
    schismNormalWet.gain.setValueAtTime(0.92, now);
    apneaDryDuck.connect(schismNormalDry);
    schismNormalDry.connect(submergedBus);
    apneaDryDuck.connect(schismNormalWet);
    schismNormalWet.connect(reverbSend);

    // Stage 6 Stereo Temporal Split branch: Left Ear = NOW, Right Ear = 1.85s delayed darker -6 cents ghost
    var schismMonoSum = ctx.createGain();
    schismMonoSum.channelCount = 1;
    schismMonoSum.channelCountMode = 'explicit';
    schismMonoSum.gain.setValueAtTime(1.0, now);
    apneaDryDuck.connect(schismMonoSum);

    schismLeftGain = ctx.createGain();
    schismLeftGain.gain.setValueAtTime(0.0001, now);
    schismMonoSum.connect(schismLeftGain);

    // Right Ear 2-tap 1.85s (-6 cents) Doppler delay + dark underwater lowpass
    schismDelayA = ctx.createDelay(2.6);
    schismDelayA.delayTime.setValueAtTime(1.85, now);
    schismDelayB = ctx.createDelay(2.6);
    schismDelayB.delayTime.setValueAtTime(1.85, now);

    var schismWinA = ctx.createGain();
    schismWinA.gain.setValueAtTime(0.0, now);
    var schismWinB = ctx.createGain();
    schismWinB.gain.setValueAtTime(0.0, now);

    var ctrlBufs = buildDetuneControlBuffers(ctx);
    var delayCtrlSrc = ctx.createBufferSource();
    delayCtrlSrc.buffer = ctrlBufs.delayBuf;
    delayCtrlSrc.loop = true;
    var delayCtrlSplit = ctx.createChannelSplitter(2);
    delayCtrlSrc.connect(delayCtrlSplit);
    delayCtrlSplit.connect(schismDelayA.delayTime, 0);
    delayCtrlSplit.connect(schismDelayB.delayTime, 1);
    delayCtrlSrc.start(now);

    var winCtrlSrc = ctx.createBufferSource();
    winCtrlSrc.buffer = ctrlBufs.winBuf;
    winCtrlSrc.loop = true;
    var winCtrlSplit = ctx.createChannelSplitter(2);
    winCtrlSrc.connect(winCtrlSplit);
    winCtrlSplit.connect(schismWinA.gain, 0);
    winCtrlSplit.connect(schismWinB.gain, 1);
    winCtrlSrc.start(now);

    schismRightLPF = ctx.createBiquadFilter();
    schismRightLPF.type = 'lowpass';
    schismRightLPF.frequency.setValueAtTime(1320, now);
    schismRightLPF.Q.setValueAtTime(0.72, now);

    schismRightGain = ctx.createGain();
    schismRightGain.gain.setValueAtTime(0.0001, now);

    schismMonoSum.connect(schismDelayA);
    schismMonoSum.connect(schismDelayB);
    schismDelayA.connect(schismWinA);
    schismDelayB.connect(schismWinB);
    schismWinA.connect(schismRightLPF);
    schismWinB.connect(schismRightLPF);
    schismRightLPF.connect(schismRightGain);

    var schismMerger = ctx.createChannelMerger(2);
    schismLeftGain.connect(schismMerger, 0, 0);
    schismRightGain.connect(schismMerger, 0, 1);

    var schismSplitOut = ctx.createGain();
    schismSplitOut.gain.setValueAtTime(0.76, now);
    schismWetSend = ctx.createGain();
    schismWetSend.gain.setValueAtTime(0.0001, now);
    schismMerger.connect(schismSplitOut);
    schismSplitOut.connect(submergedBus);
    schismMerger.connect(schismWetSend);
    schismWetSend.connect(reverbSend);

    // Glass Harmonica bus -> schismSplitIn
    glassBus = ctx.createGain();
    glassBus.gain.setValueAtTime(1.0, now);
    glassBus.connect(schismSplitIn);

    // Deep-sea Breath Airflow bus -> schismSplitIn (Left ear inhales while Right ear exhales 1.85s behind)
    breathAirBus = ctx.createGain();
    breathAirBus.gain.setValueAtTime(1.0, now);
    var lungSrc = ctx.createBufferSource();
    lungSrc.buffer = breathNoiseBuf;
    lungSrc.loop = true;
    var lungHPF = ctx.createBiquadFilter();
    lungHPF.type = 'highpass';
    lungHPF.frequency.setValueAtTime(240, now);
    breathAirBPF = ctx.createBiquadFilter();
    breathAirBPF.type = 'bandpass';
    breathAirBPF.frequency.setValueAtTime(620, now);
    breathAirBPF.Q.setValueAtTime(1.35, now);
    breathAirGain = ctx.createGain();
    breathAirGain.gain.setValueAtTime(0.0001, now);
    lungSrc.connect(lungHPF);
    lungHPF.connect(breathAirBPF);
    breathAirBPF.connect(breathAirGain);
    breathAirGain.connect(breathAirBus);
    breathAirBus.connect(schismSplitIn);
    lungSrc.start(now);

    // Stage 8: Wet palm on frosted glass low-frequency friction whisper
    var wipeSrc = ctx.createBufferSource();
    wipeSrc.buffer = breathNoiseBuf;
    wipeSrc.loop = true;
    wipeBPF = ctx.createBiquadFilter();
    wipeBPF.type = 'bandpass';
    wipeBPF.frequency.setValueAtTime(520, now);
    wipeBPF.Q.setValueAtTime(1.55, now);
    wipeLPF = ctx.createBiquadFilter();
    wipeLPF.type = 'lowpass';
    wipeLPF.frequency.setValueAtTime(1180, now);
    wipeGain = ctx.createGain();
    wipeGain.gain.setValueAtTime(0.0001, now);
    wipeSrc.connect(wipeBPF);
    wipeBPF.connect(wipeLPF);
    wipeLPF.connect(wipeGain);
    wipeGain.connect(submergedBus);
    wipeSrc.start(now);

    // Stage 9: Taut wet-cord low-frequency resonance for hauling sinking memory relics
    relicCordOsc = ctx.createOscillator();
    relicCordOsc.type = 'triangle';
    relicCordOsc.frequency.setValueAtTime(64, now);

    relicCordSubOsc = ctx.createOscillator();
    relicCordSubOsc.type = 'sine';
    relicCordSubOsc.frequency.setValueAtTime(96, now);

    var relicSubMix = ctx.createGain();
    relicSubMix.gain.setValueAtTime(0.42, now);

    relicCordLPF = ctx.createBiquadFilter();
    relicCordLPF.type = 'lowpass';
    relicCordLPF.frequency.setValueAtTime(220, now);
    relicCordLPF.Q.setValueAtTime(2.6, now);

    var cordNoiseSrc = ctx.createBufferSource();
    cordNoiseSrc.buffer = breathNoiseBuf;
    cordNoiseSrc.loop = true;
    relicCordNoiseBPF = ctx.createBiquadFilter();
    relicCordNoiseBPF.type = 'bandpass';
    relicCordNoiseBPF.frequency.setValueAtTime(280, now);
    relicCordNoiseBPF.Q.setValueAtTime(6.2, now);
    var cordNoiseGain = ctx.createGain();
    cordNoiseGain.gain.setValueAtTime(0.32, now);

    relicCordGain = ctx.createGain();
    relicCordGain.gain.setValueAtTime(0.0001, now);

    var relicCordWet = ctx.createGain();
    relicCordWet.gain.setValueAtTime(0.38, now);

    relicCordOsc.connect(relicCordLPF);
    relicCordSubOsc.connect(relicSubMix);
    relicSubMix.connect(relicCordLPF);
    cordNoiseSrc.connect(relicCordNoiseBPF);
    relicCordNoiseBPF.connect(cordNoiseGain);
    cordNoiseGain.connect(relicCordGain);
    relicCordLPF.connect(relicCordGain);
    relicCordGain.connect(submergedBus);
    relicCordGain.connect(relicCordWet);
    relicCordWet.connect(reverbSend);

    relicCordOsc.start(now);
    relicCordSubOsc.start(now);
    cordNoiseSrc.start(now);

    choirOutBus = ctx.createGain();
    choirOutBus.gain.setValueAtTime(0.24, now);
    choirDryGain = ctx.createGain();
    choirDryGain.gain.setValueAtTime(1.0, now);
    choirWetGain = ctx.createGain();
    choirWetGain.gain.setValueAtTime(0.0, now);
    choirOutBus.connect(choirDryGain);
    choirDryGain.connect(schismSplitIn);

    var formantQs = [7.5, 9.5, 12.0];
    var formantGains = [1.0, 0.64, 0.28];
    var formantPans = [-0.18, 0.16, -0.06];
    choirFormants = [];

    for (var f = 0; f < 3; f++) {
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(VOWEL_U[f], now);
      bp.Q.setValueAtTime(formantQs[f], now);

      var fg = ctx.createGain();
      fg.gain.setValueAtTime(formantGains[f], now);

      var fp = createPannerIfSupported(ctx, formantPans[f]);
      choirFormantIn.connect(bp);
      bp.connect(fg);
      if (fp) {
        fg.connect(fp);
        fp.connect(choirOutBus);
      } else {
        fg.connect(choirOutBus);
      }
      choirFormants.push(bp);
    }

    // Stage 6 Seam Touch Charging Binaural Vocal Formant Voices (minor 2nd -> unison convergence)
    function createSeamChargeVoice(startFreq, panInit) {
      var oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.setValueAtTime(startFreq, now);
      var oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.setValueAtTime(startFreq, now);
      oscB.detune.setValueAtTime(4.5, now);

      var mixG = ctx.createGain();
      mixG.gain.setValueAtTime(0.45, now);
      var f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(640, now);
      f1.Q.setValueAtTime(6.2, now);
      var f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(1220, now);
      f2.Q.setValueAtTime(8.5, now);

      var envG = ctx.createGain();
      envG.gain.setValueAtTime(0.0001, now);
      var pan = createPannerIfSupported(ctx, panInit);

      oscA.connect(mixG);
      oscB.connect(mixG);
      mixG.connect(f1);
      mixG.connect(f2);
      f1.connect(envG);
      f2.connect(envG);
      if (pan) {
        envG.connect(pan);
        pan.connect(submergedBus);
        pan.connect(reverbSend);
      } else {
        envG.connect(submergedBus);
        envG.connect(reverbSend);
      }
      oscA.start(now);
      oscB.start(now);
      return { oscA: oscA, oscB: oscB, gain: envG, pan: pan };
    }

    seamVoiceL = createSeamChargeVoice(SEAM_GLIDE_LEFT_START, -0.78);
    seamVoiceR = createSeamChargeVoice(SEAM_GLIDE_RIGHT_START, 0.78);

    // Stage 11: Suspended D3 + A3 + E4 + F4 Quiet Floor Elegy (ethereal glass + soft /u-o/ formant choir in 6.5s reverb)
    quietChordBus = ctx.createGain();
    quietChordBus.gain.setValueAtTime(0.0001, now);
    var quietLPF = ctx.createBiquadFilter();
    quietLPF.type = 'lowpass';
    quietLPF.frequency.setValueAtTime(2450, now);
    quietLPF.Q.setValueAtTime(0.65, now);

    var quietDry = ctx.createGain();
    quietDry.gain.setValueAtTime(0.24, now);
    var quietWet = ctx.createGain();
    quietWet.gain.setValueAtTime(0.95, now);

    quietChordBus.connect(quietLPF);
    quietLPF.connect(quietDry);
    quietDry.connect(softClipper);
    quietLPF.connect(quietWet);
    quietWet.connect(reverbSend);

    var quietPans = [-0.36, 0.28, -0.18, 0.42];
    var quietWeights = [0.30, 0.26, 0.22, 0.22];
    quietChordVoices = [];
    for (var q = 0; q < QUIET_CHORD_FREQS.length; q++) {
      var qFreq = QUIET_CHORD_FREQS[q];
      var qGlass = ctx.createOscillator();
      qGlass.type = 'sine';
      qGlass.frequency.setValueAtTime(qFreq, now);
      qGlass.detune.setValueAtTime(QUIET_CHORD_DETUNES[q], now);

      var qChoir = ctx.createOscillator();
      qChoir.type = 'triangle';
      qChoir.frequency.setValueAtTime(qFreq, now);
      qChoir.detune.setValueAtTime(-QUIET_CHORD_DETUNES[q] * 0.6, now);

      var qFormant = ctx.createBiquadFilter();
      qFormant.type = 'bandpass';
      qFormant.frequency.setValueAtTime(q < 2 ? 420 : 680, now);
      qFormant.Q.setValueAtTime(3.2, now);

      var qLfo = ctx.createOscillator();
      qLfo.type = 'sine';
      qLfo.frequency.setValueAtTime(0.11 + q * 0.037, now);
      var qLfoDepth = ctx.createGain();
      qLfoDepth.gain.setValueAtTime(5.5, now);
      qLfo.connect(qLfoDepth);
      qLfoDepth.connect(qGlass.detune);
      qLfoDepth.connect(qChoir.detune);

      var qMix = ctx.createGain();
      qMix.gain.setValueAtTime(quietWeights[q], now);
      var qChoirG = ctx.createGain();
      qChoirG.gain.setValueAtTime(0.36, now);

      qGlass.connect(qMix);
      qChoir.connect(qFormant);
      qFormant.connect(qChoirG);
      qChoirG.connect(qMix);

      var qPan = createPannerIfSupported(ctx, quietPans[q]);
      if (qPan) {
        qMix.connect(qPan);
        qPan.connect(quietChordBus);
      } else {
        qMix.connect(quietChordBus);
      }

      qGlass.start(now);
      qChoir.start(now);
      qLfo.start(now);
      quietChordVoices.push({ glass: qGlass, choir: qChoir, lfo: qLfo });
    }

    // Stage 12: Heavy-Liquid Window Tank Slosh Brown-Noise Stereo Swell
    if (sloshNoiseBuf) {
      var sloshSrc = ctx.createBufferSource();
      sloshSrc.buffer = sloshNoiseBuf;
      sloshSrc.loop = true;

      sloshLPF = ctx.createBiquadFilter();
      sloshLPF.type = 'lowpass';
      sloshLPF.frequency.setValueAtTime(160, now);
      sloshLPF.Q.setValueAtTime(1.15, now);

      sloshBPF = ctx.createBiquadFilter();
      sloshBPF.type = 'peaking';
      sloshBPF.frequency.setValueAtTime(125, now);
      sloshBPF.Q.setValueAtTime(1.4, now);
      sloshBPF.gain.setValueAtTime(4.5, now);

      sloshGain = ctx.createGain();
      sloshGain.gain.setValueAtTime(0.0001, now);

      var sloshWet = ctx.createGain();
      sloshWet.gain.setValueAtTime(0.38, now);

      sloshPanner = createPannerIfSupported(ctx, 0);
      sloshSrc.connect(sloshLPF);
      sloshLPF.connect(sloshBPF);
      sloshBPF.connect(sloshGain);
      if (sloshPanner) {
        sloshGain.connect(sloshPanner);
        sloshPanner.connect(submergedBus);
        sloshPanner.connect(sloshWet);
      } else {
        sloshGain.connect(submergedBus);
        sloshGain.connect(sloshWet);
      }
      sloshWet.connect(reverbSend);
      sloshSrc.start(now);
    }

    // Stage 15: 36Hz Eardrum Barometric Vacuum Standing Wave & Sub-Audible Air-Floor
    var apneaOscA = ctx.createOscillator();
    apneaOscA.type = 'sine';
    apneaOscA.frequency.setValueAtTime(APNEA_PRESSURE_HZ, now);

    var apneaOscB = ctx.createOscillator();
    apneaOscB.type = 'sine';
    apneaOscB.frequency.setValueAtTime(APNEA_PRESSURE_HZ + 0.35, now);
    var apneaOscBGain = ctx.createGain();
    apneaOscBGain.gain.setValueAtTime(0.42, now);

    var apneaLPF = ctx.createBiquadFilter();
    apneaLPF.type = 'lowpass';
    apneaLPF.frequency.setValueAtTime(68, now);
    apneaLPF.Q.setValueAtTime(1.1, now);

    apneaPressureGain = ctx.createGain();
    apneaPressureGain.gain.setValueAtTime(0.0001, now);

    apneaOscA.connect(apneaLPF);
    apneaOscB.connect(apneaOscBGain);
    apneaOscBGain.connect(apneaLPF);
    if (sloshNoiseBuf) {
      var vacAirSrc = ctx.createBufferSource();
      vacAirSrc.buffer = sloshNoiseBuf;
      vacAirSrc.loop = true;
      var vacAirLPF = ctx.createBiquadFilter();
      vacAirLPF.type = 'lowpass';
      vacAirLPF.frequency.setValueAtTime(58, now);
      var vacAirGain = ctx.createGain();
      vacAirGain.gain.setValueAtTime(0.18, now);
      vacAirSrc.connect(vacAirLPF);
      vacAirLPF.connect(vacAirGain);
      vacAirGain.connect(apneaLPF);
      vacAirSrc.start(now);
    }
    apneaLPF.connect(apneaPressureGain);
    apneaPressureGain.connect(softClipper);
    apneaOscA.start(now);
    apneaOscB.start(now);

    graphReady = true;
  }

  function unlockAudio() {
    var st = SOMNUS.state;
    if (!ctx) {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        return false;
      }
      try {
        ctx = new AudioCtx();
      } catch (_err) {
        return false;
      }
    }

    if (!graphReady) {
      buildAudioGraph();
    }

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var resP = ctx.resume();
        if (resP && typeof resP.catch === 'function') {
          resP.catch(function () {});
        }
      } catch (_resumeErr) {
        // Ignore resume promise errors
      }
    }

    if (!st.audio.unlocked) {
      st.audio.unlocked = true;
      unlockElapsed = 0;
      glassTimer = 4.2;
      hasHeartbeatRef = false;
    }
    return true;
  }

  function setMuted(nextMuted) {
    var st = SOMNUS.state;
    var flag = !!nextMuted;
    st.audio.muted = flag;
    if (ctx && masterGain) {
      var now = ctx.currentTime;
      if (flag) {
        setTargetSafe(masterGain.gain, 0.0001, now, 0.11);
      } else {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          try {
            var resMuteP = ctx.resume();
            if (resMuteP && typeof resMuteP.catch === 'function') {
              resMuteP.catch(function () {});
            }
          } catch (_err) {
            // Ignore
          }
        }
        var env = MATH.smootherstep(0, UNLOCK_FADE_SEC, unlockElapsed);
        setTargetSafe(masterGain.gain, Math.max(0.0001, NOMINAL_MASTER_GAIN * env), now, 0.14);
      }
    }
    return st.audio.muted;
  }

  function toggleMute() {
    var st = SOMNUS.state;
    if (!st.audio.unlocked) {
      unlockAudio();
      st.audio.muted = false;
      return false;
    }
    return setMuted(!st.audio.muted);
  }

  function crossedPhase(prev, curr, threshold) {
    if (curr >= prev) {
      return prev < threshold && curr >= threshold;
    }
    return prev < threshold || curr >= threshold;
  }

  // LAYER 1: Amniotic double-thump phase-locked to heartbeatPulse (with Stage 6 +145ms split cardiac echo)
  function triggerHeartbeatThump(isDub, delaySec, panVal, gainScale, pitchMul) {
    if (!graphReady || !ctx || !hbBus || SOMNUS.state.audio.muted) {
      return;
    }
    var fa = SOMNUS.state.falseAwakening;
    if (fa && fa.active && fa.phase === 1) {
      return;
    }

    var now = ctx.currentTime + Math.max(0, delaySec || 0);
    var pMul = pitchMul > 0 ? pitchMul : 1.0;
    var gMul = gainScale > 0 ? gainScale : 1.0;
    var pitchScale = Math.pow(2, -vortexAudio * 3.0 / 12) * pMul;
    var startHz = (isDub ? 44.0 : 48.0) * pitchScale;
    var endHz = (isDub ? 26.0 : 28.0) * pitchScale;
    var peakGain = (isDub ? 0.42 : 0.62) * gMul;
    var dur = isDub ? 0.21 : 0.26;

    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, endHz), now + dur * 0.72);

    var subTri = ctx.createOscillator();
    subTri.type = 'triangle';
    subTri.frequency.setValueAtTime(startHz * 0.99, now);
    subTri.frequency.exponentialRampToValueAtTime(Math.max(18, endHz * 0.98), now + dur * 0.72);

    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setTargetAtTime(peakGain, now, 0.011);
    g.gain.setTargetAtTime(0.0001, now + (isDub ? 0.048 : 0.062), isDub ? 0.052 : 0.068);

    var triG = ctx.createGain();
    triG.gain.setValueAtTime(0.28, now);

    var outTarget = hbBus;
    var panNode = Math.abs(panVal || 0) > 0.01 ? createPannerIfSupported(ctx, panVal) : null;
    if (panNode) {
      panNode.connect(hbBus);
      outTarget = panNode;
    }

    osc.connect(g);
    subTri.connect(triG);
    triG.connect(g);
    g.connect(outTarget);

    // Muffled amniotic wall fluid thud
    if (burstNoiseBuf) {
      var nSrc = ctx.createBufferSource();
      nSrc.buffer = burstNoiseBuf;
      var nFilt = ctx.createBiquadFilter();
      nFilt.type = 'lowpass';
      nFilt.frequency.setValueAtTime(delaySec > 0 ? 74 : 84, now);
      var nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.setTargetAtTime((isDub ? 0.12 : 0.18) * gMul, now, 0.012);
      nGain.gain.setTargetAtTime(0.0001, now + 0.045, 0.045);

      nSrc.connect(nFilt);
      nFilt.connect(nGain);
      nGain.connect(outTarget);
      nSrc.start(now, Math.random() * 0.4, dur + 0.18);
    }

    osc.start(now);
    subTri.start(now);
    var stopAt = now + dur + 0.25;
    osc.stop(stopAt);
    subTri.stop(stopAt);

    if (!delaySec) {
      subPulseEnv = Math.max(subPulseEnv, isDub ? 0.68 : 1.0);
    }
  }

  // LAYER 4: Distant detuned Glass Harmonica crystal overtone (±9 cents)
  function spawnSingleGlassNote(freq, delaySec, panVal) {
    if (!graphReady || !ctx) {
      return;
    }
    var now = ctx.currentTime + Math.max(0, delaySec || 0);
    var dreamDetune = (Math.random() * 2 - 1) * 9.0; // ±9 cents dream drift
    var vortexDetune = -vortexAudio * 480.0;
    var totalDetune = dreamDetune + vortexDetune;

    var noteBus = ctx.createGain();
    noteBus.gain.setValueAtTime(0.0001, now);
    noteBus.gain.setTargetAtTime(0.042, now, 0.36);
    noteBus.gain.setTargetAtTime(0.0001, now + 0.72, 1.45);

    var osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc1.detune.setValueAtTime(totalDetune, now);

    var osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.0, now);
    osc2.detune.setValueAtTime(totalDetune + 2.5, now);
    var g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.16, now);

    var osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2.756, now);
    osc3.detune.setValueAtTime(totalDetune - 3.0, now);
    var g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.09, now);
    g3.gain.setTargetAtTime(0.0001, now + 0.35, 0.45);

    osc1.connect(noteBus);
    osc2.connect(g2);
    g2.connect(noteBus);
    osc3.connect(g3);
    g3.connect(noteBus);

    var panner = createPannerIfSupported(ctx, panVal);
    var outNode = panner || noteBus;
    if (panner) {
      noteBus.connect(panner);
    }

    if (glassBus) {
      outNode.connect(glassBus);
    } else {
      var dryG = ctx.createGain();
      dryG.gain.setValueAtTime(0.20, now);
      var wetG = ctx.createGain();
      wetG.gain.setValueAtTime(0.95, now);

      outNode.connect(dryG);
      dryG.connect(submergedBus);
      outNode.connect(wetG);
      wetG.connect(reverbSend);
    }

    var stopAt = now + 6.8;
    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
  }

  function triggerGlassHarmonica() {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted) {
      return;
    }
    var idx = Math.floor(Math.random() * GLASS_PATTERNS.length);
    if (idx === lastGlassIdx) {
      idx = (idx + 1) % GLASS_PATTERNS.length;
    }
    lastGlassIdx = idx;
    var pair = GLASS_PATTERNS[idx];
    var panA = (Math.random() * 2 - 1) * 0.65;
    spawnSingleGlassNote(pair[0], 0, panA);
    if (pair.length > 1 && Math.random() < 0.78) {
      spawnSingleGlassNote(pair[1], 0.28 + Math.random() * 0.34, -panA * 0.7);
    }
  }

  // LAYER 5A: Keyboard Aphasia short underwater /u/ throat-formant choked sigh
  function triggerAphasiaChoke() {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;
    var dur = 0.18;
    var pitchJitter = 0.92 + Math.random() * 0.16;

    var chokeIn = ctx.createGain();
    chokeIn.gain.setValueAtTime(0.0001, now);
    chokeIn.gain.setTargetAtTime(0.32, now, 0.014);
    chokeIn.gain.setTargetAtTime(0.0001, now + 0.055, 0.048);

    // Low drowned vocal glottal groan
    var glottal = ctx.createOscillator();
    glottal.type = 'triangle';
    glottal.frequency.setValueAtTime(142 * pitchJitter, now);
    glottal.frequency.exponentialRampToValueAtTime(74 * pitchJitter, now + dur);
    glottal.connect(chokeIn);
    glottal.start(now);
    glottal.stop(now + dur + 0.14);

    // Choked water-breath burst
    if (burstNoiseBuf) {
      var nSrc = ctx.createBufferSource();
      nSrc.buffer = burstNoiseBuf;
      var nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.45, now);
      nSrc.connect(nGain);
      nGain.connect(chokeIn);
      nSrc.start(now, Math.random() * 0.5, dur + 0.12);
    }

    // Dual /u/ throat formant resonators (300Hz & 870Hz) -> underwater choking LPF
    var f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(300, now);
    f1.Q.setValueAtTime(6.2, now);

    var f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(870, now);
    f2.Q.setValueAtTime(7.2, now);

    var f2Gain = ctx.createGain();
    f2Gain.gain.setValueAtTime(0.55, now);

    var subMuffle = ctx.createBiquadFilter();
    subMuffle.type = 'lowpass';
    subMuffle.frequency.setValueAtTime(920, now);
    subMuffle.frequency.exponentialRampToValueAtTime(280, now + dur);

    var outDry = ctx.createGain();
    outDry.gain.setValueAtTime(0.46, now);
    var outWet = ctx.createGain();
    outWet.gain.setValueAtTime(0.42, now);

    chokeIn.connect(f1);
    chokeIn.connect(f2);
    f1.connect(subMuffle);
    f2.connect(f2Gain);
    f2Gain.connect(subMuffle);
    subMuffle.connect(outDry);
    outDry.connect(submergedBus);
    subMuffle.connect(outWet);
    outWet.connect(reverbSend);
  }

  // LAYER 5B: Thrashing Film-Tear Flashback — Deep Suffocating Sub-Chest Compression Descent
  function triggerFilmTearSnap() {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;
    var sinkDur = 0.88;

    // 1. Heavy low-frequency chest-pressure sub sink (68Hz -> 24Hz & 54Hz -> 21Hz)
    var subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(68, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + sinkDur);

    var subTri = ctx.createOscillator();
    subTri.type = 'triangle';
    subTri.frequency.setValueAtTime(54, now);
    subTri.frequency.exponentialRampToValueAtTime(21, now + sinkDur);

    var subLPF = ctx.createBiquadFilter();
    subLPF.type = 'lowpass';
    subLPF.frequency.setValueAtTime(140, now);
    subLPF.frequency.exponentialRampToValueAtTime(55, now + sinkDur);

    var subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.setTargetAtTime(0.46, now, 0.045);
    subGain.gain.setTargetAtTime(0.0001, now + 0.16, 0.28);

    var triG = ctx.createGain();
    triG.gain.setValueAtTime(0.28, now);

    subOsc.connect(subLPF);
    subTri.connect(triG);
    triG.connect(subLPF);
    subLPF.connect(subGain);
    subGain.connect(impactBus);
    subOsc.start(now);
    subTri.start(now);
    subOsc.stop(now + sinkDur + 0.35);
    subTri.stop(now + sinkDur + 0.35);

    // 2. Muffled underwater pressure-exhale sweep (zero harsh high-frequency tear)
    if (burstNoiseBuf) {
      var nSrc = ctx.createBufferSource();
      nSrc.buffer = burstNoiseBuf;
      var nLPF = ctx.createBiquadFilter();
      nLPF.type = 'lowpass';
      nLPF.frequency.setValueAtTime(360, now);
      nLPF.frequency.exponentialRampToValueAtTime(95, now + sinkDur);
      nLPF.Q.setValueAtTime(1.1, now);

      var nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.setTargetAtTime(0.22, now, 0.052);
      nGain.gain.setTargetAtTime(0.0001, now + 0.14, 0.24);

      nSrc.connect(nLPF);
      nLPF.connect(nGain);
      nGain.connect(impactBus);
      nSrc.start(now, Math.random() * 0.4, sinkDur + 0.25);
    }
  }

  // LAYER 5C: False Awakening 4.5s Acoustic Nuke (0~0.9s Morning Vacuum -> 0.9s Abyssal Tidal Drop)
  function stopFaShimmerVoices(immediate) {
    if (!ctx || faActiveShimmerNodes.length === 0) {
      faActiveShimmerNodes = [];
      return;
    }
    var stopAt = ctx.currentTime + (immediate ? 0.12 : 0.35);
    for (var i = 0; i < faActiveShimmerNodes.length; i++) {
      try {
        faActiveShimmerNodes[i].stop(stopAt);
      } catch (_err) {
        // Ignore already stopped sources
      }
    }
    faActiveShimmerNodes = [];
  }

  function startFaMorningShimmer() {
    if (!graphReady || !ctx || !faShimmerBus) {
      return;
    }
    stopFaShimmerVoices(true);
    var now = ctx.currentTime;

    // 0.0s ~ 0.9s: Vacuum out all low end + hold breath
    setTargetSafe(worldHPF.frequency, 1680, now, 0.085);
    setTargetSafe(submergedBus.gain, 0.12, now, 0.09);
    setTargetSafe(faShimmerBus.gain, 0.16, now, 0.18);

    // Ethereal high-register major-9 morning sunlight shimmer
    for (var i = 0; i < FA_MORNING_FREQS.length; i++) {
      var osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(FA_MORNING_FREQS[i], now);
      osc.detune.setValueAtTime((i - 2) * 3.5, now);

      var g = ctx.createGain();
      g.gain.setValueAtTime(0.18 / FA_MORNING_FREQS.length, now);
      osc.connect(g);
      g.connect(faShimmerBus);
      osc.start(now);
      faActiveShimmerNodes.push(osc);
    }

    // Weightless high vacuum air-hold whisper
    if (breathNoiseBuf) {
      var airSrc = ctx.createBufferSource();
      airSrc.buffer = breathNoiseBuf;
      airSrc.loop = true;
      var airHPF = ctx.createBiquadFilter();
      airHPF.type = 'highpass';
      airHPF.frequency.setValueAtTime(2800, now);
      var airG = ctx.createGain();
      airG.gain.setValueAtTime(0.06, now);
      airSrc.connect(airHPF);
      airHPF.connect(airG);
      airG.connect(faShimmerBus);
      airSrc.start(now);
      faActiveShimmerNodes.push(airSrc);
    }
  }

  function triggerAbyssalDrop() {
    if (!graphReady || !ctx || !impactBus) {
      return;
    }
    var now = ctx.currentTime;

    // Instantly choke cruel morning shimmer
    setTargetSafe(faShimmerBus.gain, 0.0001, now, 0.018);
    stopFaShimmerVoices(true);

    // Slam world HPF open and crush entire spectrum violently underwater (LPF -> 205Hz)
    setTargetSafe(worldHPF.frequency, 18, now, 0.025);
    setTargetSafe(submergedBus.gain, 1.0, now, 0.045);
    setTargetSafe(worldLPF.frequency, 205, now, 0.032);

    if (SOMNUS.state.audio.muted) {
      return;
    }

    // Massive abyssal tidal sub-bass boom (94Hz -> 24Hz)
    var sub1 = ctx.createOscillator();
    sub1.type = 'sine';
    sub1.frequency.setValueAtTime(94, now);
    sub1.frequency.exponentialRampToValueAtTime(24, now + 1.45);

    var sub2 = ctx.createOscillator();
    sub2.type = 'triangle';
    sub2.frequency.setValueAtTime(68, now);
    sub2.frequency.exponentialRampToValueAtTime(22, now + 1.15);

    var subLPF = ctx.createBiquadFilter();
    subLPF.type = 'lowpass';
    subLPF.frequency.setValueAtTime(260, now);
    subLPF.frequency.exponentialRampToValueAtTime(85, now + 1.4);

    var subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.setTargetAtTime(0.76, now, 0.012);
    subG.gain.setTargetAtTime(0.0001, now + 0.32, 0.48);

    var sub2G = ctx.createGain();
    sub2G.gain.setValueAtTime(0.38, now);

    sub1.connect(subLPF);
    sub2.connect(sub2G);
    sub2G.connect(subLPF);
    subLPF.connect(subG);
    subG.connect(impactBus);

    sub1.start(now);
    sub2.start(now);
    sub1.stop(now + 2.4);
    sub2.stop(now + 2.4);

    // Abyssal crushing wave noise surge dragging downward
    if (burstNoiseBuf) {
      var surf = ctx.createBufferSource();
      surf.buffer = burstNoiseBuf;
      var surfLPF = ctx.createBiquadFilter();
      surfLPF.type = 'lowpass';
      surfLPF.frequency.setValueAtTime(1950, now);
      surfLPF.frequency.exponentialRampToValueAtTime(125, now + 1.45);
      surfLPF.Q.setValueAtTime(1.4, now);

      var surfG = ctx.createGain();
      surfG.gain.setValueAtTime(0.0001, now);
      surfG.gain.setTargetAtTime(0.46, now, 0.015);
      surfG.gain.setTargetAtTime(0.0001, now + 0.25, 0.42);

      surf.connect(surfLPF);
      surfLPF.connect(surfG);
      surfG.connect(impactBus);
      surf.start(now, 0, 1.6);
    }

    subPulseEnv = 1.0;
  }

  // LAYER 5D: Tab-return silent retreat sigh (low, sorrowful underwater swell)
  function triggerTabCaughtRecoil() {
    if (!graphReady || !ctx || !impactBus || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;

    var thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(52, now);
    thud.frequency.exponentialRampToValueAtTime(27, now + 0.72);

    var thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.0001, now);
    thudG.gain.setTargetAtTime(0.18, now, 0.045);
    thudG.gain.setTargetAtTime(0.0001, now + 0.18, 0.24);

    thud.connect(thudG);
    thudG.connect(impactBus);
    thud.start(now);
    thud.stop(now + 0.96);

    if (burstNoiseBuf) {
      var pull = ctx.createBufferSource();
      pull.buffer = burstNoiseBuf;
      var pullLP = ctx.createBiquadFilter();
      pullLP.type = 'lowpass';
      pullLP.frequency.setValueAtTime(340, now);
      pullLP.frequency.exponentialRampToValueAtTime(110, now + 0.65);
      pullLP.Q.setValueAtTime(1.2, now);

      var pullG = ctx.createGain();
      pullG.gain.setValueAtTime(0.0001, now);
      pullG.gain.setTargetAtTime(0.09, now, 0.055);
      pullG.gain.setTargetAtTime(0.0001, now + 0.16, 0.22);

      pull.connect(pullLP);
      pullLP.connect(pullG);
      pullG.connect(impactBus);
      pull.start(now, Math.random() * 0.4, 0.78);
    }
  }

  // LAYER 5F: Weeping Moon Liquid-Silver Tear — Distant Detuned Glass Harmonica Elegy
  function triggerMoonTearElegy() {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;
    var elegyFreqs = [698.46, 659.25]; // F5 -> E5 weeping half-step sigh
    for (var i = 0; i < elegyFreqs.length; i++) {
      var tStart = now + i * 0.42;
      var noteG = ctx.createGain();
      noteG.gain.setValueAtTime(0.0001, tStart);
      noteG.gain.setTargetAtTime(0.036, tStart, 0.24);
      noteG.gain.setTargetAtTime(0.0001, tStart + 0.75, 1.85);

      var osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(elegyFreqs[i], tStart);
      osc.detune.setValueAtTime(-16.0 - i * 4.0, tStart);
      osc.detune.linearRampToValueAtTime(-28.0 - i * 6.0, tStart + 3.2);

      var over = ctx.createOscillator();
      over.type = 'sine';
      over.frequency.setValueAtTime(elegyFreqs[i] * 2.0, tStart);
      over.detune.setValueAtTime(-20.0, tStart);
      var overG = ctx.createGain();
      overG.gain.setValueAtTime(0.14, tStart);

      osc.connect(noteG);
      over.connect(overG);
      overG.connect(noteG);

      var dryG = ctx.createGain();
      dryG.gain.setValueAtTime(0.12, tStart);
      var wetG = ctx.createGain();
      wetG.gain.setValueAtTime(0.95, tStart);
      noteG.connect(dryG);
      dryG.connect(submergedBus);
      noteG.connect(wetG);
      wetG.connect(reverbSend);

      osc.start(tStart);
      over.start(tStart);
      osc.stop(tStart + 5.8);
      over.stop(tStart + 5.8);
    }
  }

  // LAYER 5E: Stage 6 Seam Touch Climax — Centered Pure-5th Abyssal Glass Resonance Chord plunging beneath ice
  function triggerSeamTouchChord() {
    if (!graphReady || !ctx || !impactBus || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;

    // Smoothly dissolve minor-2nd charging voices into the centered pure-5th convergence
    if (seamVoiceL) {
      setTargetSafe(seamVoiceL.gain.gain, 0.0001, now, 0.035);
    }
    if (seamVoiceR) {
      setTargetSafe(seamVoiceR.gain.gain, 0.0001, now, 0.035);
    }

    var chordBus = ctx.createGain();
    chordBus.gain.setValueAtTime(0.0001, now);
    chordBus.gain.setTargetAtTime(0.24, now, 0.095);
    chordBus.gain.setTargetAtTime(0.16, now + 0.85, 0.42);
    chordBus.gain.setTargetAtTime(0.0001, now + 1.55, 0.48);

    // Sweeping plunge lowpass: crystalline bloom -> sudden submergence beneath ice
    var plungeLPF = ctx.createBiquadFilter();
    plungeLPF.type = 'lowpass';
    plungeLPF.frequency.setValueAtTime(3800, now);
    plungeLPF.frequency.setValueAtTime(3400, now + 0.82);
    plungeLPF.frequency.exponentialRampToValueAtTime(145, now + 2.45);
    plungeLPF.Q.setValueAtTime(1.25, now);

    var dryG = ctx.createGain();
    dryG.gain.setValueAtTime(0.46, now);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.95, now);

    chordBus.connect(plungeLPF);
    plungeLPF.connect(dryG);
    dryG.connect(softClipper);
    plungeLPF.connect(wetG);
    wetG.connect(reverbSend);

    var weights = [0.28, 0.26, 0.22, 0.16, 0.08];
    for (var i = 0; i < SEAM_CHORD_FREQS.length; i++) {
      var freq = SEAM_CHORD_FREQS[i];
      var osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((i - 2) * 1.8, now);
      // Plunge pitch downward slightly as the ice chord sinks
      osc.detune.setValueAtTime((i - 2) * 1.8, now + 0.90);
      osc.detune.linearRampToValueAtTime(-48.0 + (i - 2) * 2.5, now + 2.55);

      var voiceG = ctx.createGain();
      voiceG.gain.setValueAtTime(weights[i], now);
      osc.connect(voiceG);
      voiceG.connect(chordBus);
      osc.start(now);
      osc.stop(now + 3.4);
    }

    // Hollow sub-ice pressure resonance under the pure-5th glass bloom
    var subIce = ctx.createOscillator();
    subIce.type = 'sine';
    subIce.frequency.setValueAtTime(146.83, now); // D3 fifth root
    subIce.frequency.exponentialRampToValueAtTime(68.0, now + 2.35);
    var subG = ctx.createGain();
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.setTargetAtTime(0.24, now, 0.08);
    subG.gain.setTargetAtTime(0.0001, now + 0.95, 0.52);
    subIce.connect(subG);
    subG.connect(plungeLPF);
    subIce.start(now);
    subIce.stop(now + 3.1);
  }

  function computeVowelFormants(cycleSec, outArr) {
    var p = MATH.fract(cycleSec / CHOIR_CYCLE_SEC);
    var fromV;
    var toV;
    var u;

    if (p < 0.42) {
      fromV = VOWEL_U;
      toV = VOWEL_A;
      u = MATH.smootherstep(0.0, 0.42, p);
    } else if (p < 0.72) {
      fromV = VOWEL_A;
      toV = VOWEL_O;
      u = MATH.smootherstep(0.42, 0.72, p);
    } else {
      fromV = VOWEL_O;
      toV = VOWEL_U;
      u = MATH.smootherstep(0.72, 1.0, p);
    }

    outArr[0] = MATH.lerp(fromV[0], toV[0], u);
    outArr[1] = MATH.lerp(fromV[1], toV[1], u);
    outArr[2] = MATH.lerp(fromV[2], toV[2], u);
  }

  var formantScratch = [300, 870, 2240];

  function triggerSurfaceBreachGasp() {
    if (!ctx || !breathNoiseBuf || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = breathNoiseBuf;
    src.loop = false;

    var hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(220, now);

    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.34);
    bp.Q.setValueAtTime(1.6, now);

    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(submergedBus);

    src.start(now);
    src.stop(now + 0.62);
  }

  // ---------------------------------------------------------------------------
  // STAGE 9: Pure JS Karplus-Strong Underwater Strings, Relic Snap & Echo-Knock
  // (100% file:// compatible, zero external worklet scripts, full onended cleanup)
  // ---------------------------------------------------------------------------
  function safeDisconnectNode(node) {
    if (!node) {
      return;
    }
    try {
      node.disconnect();
    } catch (_err) {
      // Ignore already disconnected nodes
    }
  }

  function createWaterStringBuffer(audioCtx, freq, waterlog) {
    if (!audioCtx || typeof audioCtx.createBuffer !== 'function') {
      return null;
    }
    var sr = audioCtx.sampleRate || 44100;
    var wLog = MATH.clamp01(typeof waterlog === 'number' ? waterlog : 0);
    var baseHz = typeof freq === 'number' && isFinite(freq) && freq > 24 ? freq : 110.0;

    // Irreversible underwater detune down to -65 cents as string becomes waterlogged
    var detunedHz = baseHz * Math.pow(2, (-65.0 * wLog) / 1200.0);
    var len = Math.floor(sr * STRING_DURATION_SEC);
    var buf = audioCtx.createBuffer(2, len, sr);

    // Strong underwater low-pass damping coefficient (0.992 -> 0.975 with waterlog)
    var damp = MATH.lerp(0.992, 0.975, wLog);
    // Secondary one-pole submersion softening coefficient
    var lpWeight = MATH.lerp(0.54, 0.78, wLog);
    var droopSpan = MATH.lerp(0.008, 0.028, wLog); // Gentle wet pitch sag across 4.2s decay

    var basePeriod = Math.max(16, sr / Math.max(24, detunedHz));
    var maxPeriod = Math.ceil(basePeriod * (1.0 + droopSpan)) + 8;
    var attackSamples = Math.max(1, Math.floor(sr * 0.011));
    var tailStart = Math.floor(len * 0.86);
    var tailSpan = Math.max(1, len - tailStart);

    for (var ch = 0; ch < 2; ch++) {
      var out = buf.getChannelData(ch);
      var ring = new Float32Array(maxPeriod);
      var seed = (ch === 0 ? 0x5c2e91b3 : 0x7a41d865) ^ (Math.floor(baseHz * 100) + Math.floor(wLog * 997));
      var initLen = Math.min(maxPeriod - 2, Math.floor(basePeriod));

      // Underwater-muffled pluck burst excitation (softer and darker as waterlog rises)
      var excLp = 0;
      var excAlpha = MATH.lerp(0.36, 0.13, wLog);
      var meanSum = 0;
      for (var k = 0; k < initLen; k++) {
        seed ^= (seed << 13);
        seed ^= (seed >>> 17);
        seed ^= (seed << 5);
        var white = ((seed >>> 0) / 4294967296) * 2 - 1;
        excLp += excAlpha * (white - excLp);
        var pluckEnv = Math.sin((k / Math.max(1, initLen - 1)) * Math.PI);
        var bodyHarm = Math.sin((k / Math.max(1, initLen)) * Math.PI * 2) * (0.30 + 0.24 * wLog);
        var val = (excLp * 0.86 + bodyHarm) * (0.42 + 0.58 * pluckEnv);
        ring[k] = val;
        meanSum += val;
      }
      // Remove DC offset from excitation burst
      var dc = meanSum / Math.max(1, initLen);
      for (var z = 0; z < initLen; z++) {
        ring[z] -= dc;
      }

      var writeIdx = initLen % maxPeriod;
      var prevAvg = 0;
      var subLp = 0;
      var chPeriodBias = ch === 1 ? 1.0014 : 1.0;

      for (var i = 0; i < len; i++) {
        var progress = i / len;
        var curPeriod = basePeriod * chPeriodBias * (1.0 + droopSpan * progress * progress);
        var readPos = writeIdx - curPeriod;
        while (readPos < 0) {
          readPos += maxPeriod;
        }
        var idx0 = Math.floor(readPos) % maxPeriod;
        var idx1 = (idx0 + 1) % maxPeriod;
        var frac = readPos - Math.floor(readPos);
        var delayed = ring[idx0] * (1.0 - frac) + ring[idx1] * frac;

        // Karplus-Strong two-point low-pass + underwater damping loop
        var ks = (delayed * (1.0 - lpWeight * 0.5) + prevAvg * (lpWeight * 0.5)) * damp;
        prevAvg = delayed;

        // Extra soaked submersion high-cut smoothing
        subLp += (0.84 - 0.32 * wLog) * (ks - subLp);
        ring[writeIdx] = subLp;
        writeIdx += 1;
        if (writeIdx >= maxPeriod) {
          writeIdx = 0;
        }

        // Click-free soft underwater attack and tail closure
        var env = 1.0;
        if (i < attackSamples) {
          env = i / attackSamples;
        } else if (i >= tailStart) {
          var tu = (i - tailStart) / tailSpan;
          env = (1.0 - tu) * (1.0 - tu);
        }
        out[i] = MATH.clamp(subLp * env * 0.92, -0.95, 0.95);
      }
    }
    return buf;
  }

  function triggerWaterStringPluck(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return false;
    }
    if (activeStringVoices >= MAX_ACTIVE_STRINGS) {
      return false;
    }
    var fa = SOMNUS.state.falseAwakening;
    if (fa && fa.active && fa.phase === 1) {
      return false;
    }

    var idx = payload && typeof payload.index === 'number' ? payload.index : 0;
    var baseFreq = (payload && typeof payload.baseFreq === 'number')
      ? payload.baseFreq
      : (STRING_BASE_FREQS[idx % STRING_BASE_FREQS.length] || 110.0);
    var waterlog = payload && typeof payload.waterlog === 'number' ? MATH.clamp01(payload.waterlog) : 0;
    var intensity = payload && typeof payload.intensity === 'number' ? MATH.clamp01(payload.intensity) : 0.6;
    var bowing = !!(payload && payload.bowing);
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 1.15, -0.78, 0.78) : 0;

    var buf = createWaterStringBuffer(ctx, baseFreq, waterlog);
    if (!buf) {
      return false;
    }

    var now = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    // Slight vortex tape-drag pitch pull when sea is stirred
    var rateMul = Math.pow(2, (-vortexAudio * 180.0) / 1200.0);
    src.playbackRate.setValueAtTime(MATH.clamp(rateMul, 0.72, 1.05), now);

    var lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(MATH.lerp(2400, 680, waterlog), now);
    lpf.Q.setValueAtTime(0.75, now);

    var voiceGain = ctx.createGain();
    var peak = (bowing ? 0.14 : 0.20) * (0.45 + 0.55 * intensity) * MATH.lerp(1.0, 0.76, waterlog);
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.setTargetAtTime(peak, now, bowing ? 0.045 : 0.008);

    var panner = createPannerIfSupported(ctx, panPos);
    var dryG = ctx.createGain();
    dryG.gain.setValueAtTime(0.32, now);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.92, now);

    src.connect(lpf);
    lpf.connect(voiceGain);
    if (panner) {
      voiceGain.connect(panner);
      panner.connect(dryG);
      panner.connect(wetG);
    } else {
      voiceGain.connect(dryG);
      voiceGain.connect(wetG);
    }
    dryG.connect(submergedBus);
    wetG.connect(reverbSend);

    activeStringVoices += 1;
    src.onended = function () {
      activeStringVoices = Math.max(0, activeStringVoices - 1);
      safeDisconnectNode(src);
      safeDisconnectNode(lpf);
      safeDisconnectNode(voiceGain);
      safeDisconnectNode(panner);
      safeDisconnectNode(dryG);
      safeDisconnectNode(wetG);
    };

    src.start(now);
    return true;
  }

  function triggerRelicSlipAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var isSnap = !!(payload && payload.reason === 'snap');
    var meaningful = !payload || payload.meaningful !== false;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.9, -0.65, 0.65) : 0;

    // 1. Restrained underwater wet-string snap sigh (muffled, mournful pitch collapse)
    if (meaningful) {
      var sighOsc = ctx.createOscillator();
      sighOsc.type = 'triangle';
      sighOsc.frequency.setValueAtTime(isSnap ? 156 : 124, now);
      sighOsc.frequency.exponentialRampToValueAtTime(44, now + 0.52);

      var sighSub = ctx.createOscillator();
      sighSub.type = 'sine';
      sighSub.frequency.setValueAtTime(isSnap ? 78 : 66, now);
      sighSub.frequency.exponentialRampToValueAtTime(34, now + 0.58);

      var sighLPF = ctx.createBiquadFilter();
      sighLPF.type = 'lowpass';
      sighLPF.frequency.setValueAtTime(isSnap ? 420 : 300, now);
      sighLPF.frequency.exponentialRampToValueAtTime(98, now + 0.56);
      sighLPF.Q.setValueAtTime(1.4, now);

      var sighGain = ctx.createGain();
      sighGain.gain.setValueAtTime(0.0001, now);
      sighGain.gain.setTargetAtTime(isSnap ? 0.16 : 0.10, now, 0.012);
      sighGain.gain.setTargetAtTime(0.0001, now + 0.11, 0.18);

      var sighPan = createPannerIfSupported(ctx, panPos);
      var sighWet = ctx.createGain();
      sighWet.gain.setValueAtTime(0.68, now);

      sighOsc.connect(sighLPF);
      sighSub.connect(sighLPF);
      sighLPF.connect(sighGain);
      if (sighPan) {
        sighGain.connect(sighPan);
        sighPan.connect(submergedBus);
        sighPan.connect(sighWet);
      } else {
        sighGain.connect(submergedBus);
        sighGain.connect(sighWet);
      }
      sighWet.connect(reverbSend);

      sighOsc.onended = function () {
        safeDisconnectNode(sighOsc);
        safeDisconnectNode(sighSub);
        safeDisconnectNode(sighLPF);
        safeDisconnectNode(sighGain);
        safeDisconnectNode(sighPan);
        safeDisconnectNode(sighWet);
      };

      sighOsc.start(now);
      sighSub.start(now);
      sighOsc.stop(now + 0.78);
      sighSub.stop(now + 0.78);
    }

    // 2. Delicate rising cascade of soft high-frequency micro-bubbles
    var bubbleCount = isSnap ? 8 : (meaningful ? 6 : 3);
    for (var i = 0; i < bubbleCount; i++) {
      (function (idx) {
        var t0 = now + 0.04 + idx * 0.068 + Math.random() * 0.04;
        var dur = 0.046 + Math.random() * 0.025;
        var fStart = 420 + Math.random() * 380 + idx * 42;
        var fEnd = fStart * (1.58 + Math.random() * 0.35);

        var bOsc = ctx.createOscillator();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(fStart, t0);
        bOsc.frequency.exponentialRampToValueAtTime(Math.min(2400, fEnd), t0 + dur);

        var bLPF = ctx.createBiquadFilter();
        bLPF.type = 'lowpass';
        bLPF.frequency.setValueAtTime(1550, t0);

        var bGain = ctx.createGain();
        bGain.gain.setValueAtTime(0.0001, t0);
        bGain.gain.linearRampToValueAtTime(0.015 + Math.random() * 0.011, t0 + 0.008);
        bGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.015);

        var bWet = ctx.createGain();
        bWet.gain.setValueAtTime(0.55, t0);

        bOsc.connect(bLPF);
        bLPF.connect(bGain);
        bGain.connect(submergedBus);
        bGain.connect(bWet);
        bWet.connect(reverbSend);

        bOsc.onended = function () {
          safeDisconnectNode(bOsc);
          safeDisconnectNode(bLPF);
          safeDisconnectNode(bGain);
          safeDisconnectNode(bWet);
        };
        bOsc.start(t0);
        bOsc.stop(t0 + dur + 0.03);
      })(i);
    }
  }

  function triggerAbyssKnockAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.85, -0.65, 0.65) : 0;

    // Moist submerged wood/ice 110Hz short damped knock pulse
    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.11);

    var bodyTri = ctx.createOscillator();
    bodyTri.type = 'triangle';
    bodyTri.frequency.setValueAtTime(224, now);
    bodyTri.frequency.exponentialRampToValueAtTime(98, now + 0.065);
    var triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.24, now);

    var lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(760, now);
    lpf.Q.setValueAtTime(1.2, now);

    var env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    var panner = createPannerIfSupported(ctx, panPos);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.46, now);

    osc.connect(lpf);
    bodyTri.connect(triGain);
    triGain.connect(lpf);
    lpf.connect(env);
    if (panner) {
      env.connect(panner);
      panner.connect(submergedBus);
      panner.connect(wetG);
    } else {
      env.connect(submergedBus);
      env.connect(wetG);
    }
    wetG.connect(reverbSend);

    // Subtle moist surface click transient
    var nSrc = null;
    var nBPF = null;
    var nGain = null;
    if (burstNoiseBuf) {
      nSrc = ctx.createBufferSource();
      nSrc.buffer = burstNoiseBuf;
      nBPF = ctx.createBiquadFilter();
      nBPF.type = 'bandpass';
      nBPF.frequency.setValueAtTime(270, now);
      nBPF.Q.setValueAtTime(2.4, now);
      nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.11, now + 0.004);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
      nSrc.connect(nBPF);
      nBPF.connect(nGain);
      nGain.connect(panner || submergedBus);
      nSrc.start(now, Math.random() * 0.4, 0.055);
    }

    osc.onended = function () {
      safeDisconnectNode(osc);
      safeDisconnectNode(bodyTri);
      safeDisconnectNode(triGain);
      safeDisconnectNode(lpf);
      safeDisconnectNode(env);
      safeDisconnectNode(panner);
      safeDisconnectNode(wetG);
      safeDisconnectNode(nSrc);
      safeDisconnectNode(nBPF);
      safeDisconnectNode(nGain);
    };

    osc.start(now);
    bodyTri.start(now);
    osc.stop(now + 0.20);
    bodyTri.stop(now + 0.14);
  }

  function triggerAbyssEchoAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var isFourth = !!(payload && payload.isExtraFourth);
    var echoX = payload && typeof payload.x === 'number' ? payload.x : 0.5;
    var originX = payload && typeof payload.originX === 'number' ? payload.originX : 0.5;
    // Slight stereo pan shift away from user's tap so it feels answered from deeper afar
    var panRaw = (echoX - 0.5) * 1.15 + (echoX >= originX ? 0.14 : -0.14);
    var panPos = MATH.clamp(panRaw, -0.82, 0.82);

    var startHz = isFourth ? 82 : 98;
    var endHz = isFourth ? 41 : 49;
    var decaySec = isFourth ? 0.34 : 0.24;
    var gainScale = payload && typeof payload.gainScale === 'number' ? MATH.clamp01(payload.gainScale) : 1.0;
    var lpfCut = payload && typeof payload.lpfHz === 'number' ? MATH.clamp(payload.lpfHz, 95, 620) : (isFourth ? 310 : 380);
    var peakGain = (isFourth ? 0.14 : 0.22) * gainScale;
    if (peakGain <= 0.002) {
      return;
    }

    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + decaySec);

    var over = ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.setValueAtTime(startHz * 1.5, now);
    over.frequency.exponentialRampToValueAtTime(endHz * 1.4, now + decaySec * 0.7);
    var overG = ctx.createGain();
    overG.gain.setValueAtTime(0.18, now);

    // Heavy low-pass filter for hundreds-of-meters deep-sea muffled reply
    var deepLPF = ctx.createBiquadFilter();
    deepLPF.type = 'lowpass';
    deepLPF.frequency.setValueAtTime(lpfCut, now);
    deepLPF.Q.setValueAtTime(1.15, now);

    var env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + (isFourth ? 0.018 : 0.011));
    env.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    var panner = createPannerIfSupported(ctx, panPos);
    var dryG = ctx.createGain();
    dryG.gain.setValueAtTime(0.15, now);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.98, now);

    osc.connect(deepLPF);
    over.connect(overG);
    overG.connect(deepLPF);
    deepLPF.connect(env);
    if (panner) {
      env.connect(panner);
      panner.connect(dryG);
      panner.connect(wetG);
    } else {
      env.connect(dryG);
      env.connect(wetG);
    }
    dryG.connect(submergedBus);
    wetG.connect(reverbSend);

    osc.onended = function () {
      safeDisconnectNode(osc);
      safeDisconnectNode(over);
      safeDisconnectNode(overG);
      safeDisconnectNode(deepLPF);
      safeDisconnectNode(env);
      safeDisconnectNode(panner);
      safeDisconnectNode(dryG);
      safeDisconnectNode(wetG);
    };

    osc.start(now);
    over.start(now);
    osc.stop(now + decaySec + 0.06);
    over.stop(now + decaySec + 0.04);
  }

  function triggerDiscoveryJadeChime(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var idx = payload && typeof payload.index === 'number' ? Math.max(0, payload.index) : 0;
    // Quiet minor-9th pentatonic water-on-jade frequencies
    var notes = [880.0, 987.77, 1046.5, 1174.66, 1318.51, 1479.98, 1760.0];
    var freq = notes[idx % notes.length];

    // Primary water-droplet pitch inflection into resonant jade fundamental
    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.94, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.022);

    // Delicate 2.756x jade-bell inharmonic partial
    var over = ctx.createOscillator();
    over.type = 'sine';
    over.frequency.setValueAtTime(freq * 2.756, now);
    var overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.18, now);

    var env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.022, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

    var panner = createPannerIfSupported(ctx, -0.52);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.75, now);

    osc.connect(env);
    over.connect(overGain);
    overGain.connect(env);

    if (panner) {
      env.connect(panner);
      panner.connect(submergedBus);
      panner.connect(wetG);
    } else {
      env.connect(submergedBus);
      env.connect(wetG);
    }
    wetG.connect(reverbSend);

    osc.onended = function () {
      safeDisconnectNode(osc);
      safeDisconnectNode(over);
      safeDisconnectNode(overGain);
      safeDisconnectNode(env);
      safeDisconnectNode(panner);
      safeDisconnectNode(wetG);
    };

    osc.start(now);
    over.start(now);
    osc.stop(now + 1.65);
    over.stop(now + 1.15);
  }

  function triggerQuietFloorShatterAudio() {
    if (!graphReady || !ctx || !impactBus || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;
    if (quietChordBus) {
      setTargetSafe(quietChordBus.gain, 0.0001, now, 0.028);
    }

    // Fragile high-glass fracture shimmer + sudden heavy heartbeat slam
    var shatterFreqs = [1318.51, 1760.00, 2217.46];
    for (var i = 0; i < shatterFreqs.length; i++) {
      (function (idx, f) {
        var t0 = now + idx * 0.022;
        var osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        osc.frequency.exponentialRampToValueAtTime(f * 0.88, t0 + 0.65);

        var env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(0.045, t0 + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);

        var wet = ctx.createGain();
        wet.gain.setValueAtTime(0.75, t0);
        osc.connect(env);
        env.connect(impactBus);
        env.connect(wet);
        wet.connect(reverbSend);
        osc.onended = function () {
          safeDisconnectNode(osc);
          safeDisconnectNode(env);
          safeDisconnectNode(wet);
        };
        osc.start(t0);
        osc.stop(t0 + 0.80);
      })(i, shatterFreqs[i]);
    }
    triggerHeartbeatThump(false, 0.02, 0, 1.15, 0.92);
  }

  // ---------------------------------------------------------------------------
  // STAGE 12: Basinski 16.0s Disintegration Loop, Fossil Sigh & Wet-Plate Shutter
  // ---------------------------------------------------------------------------
  function recordTapeImprint(kind, payload) {
    if (!payload || payload.autonomous) {
      return;
    }
    var st = SOMNUS.state;
    var panPos = typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 1.15, -0.78, 0.78) : 0;
    if (tapeImprints.length >= MAX_TAPE_IMPRINTS) {
      tapeImprints.shift();
    }
    tapeImprints.push({
      kind: kind,
      offset: tapeHead,
      baseFreq: typeof payload.baseFreq === 'number' ? payload.baseFreq : 110.0,
      waterlog: typeof payload.waterlog === 'number' ? MATH.clamp01(payload.waterlog) : 0.25,
      intensity: typeof payload.intensity === 'number' ? MATH.clamp01(payload.intensity) : 0.65,
      pan: panPos,
      decayCount: 0,
      createdTime: st.time || 0
    });
  }

  function playDisintegratedImprint(imp) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var fa = SOMNUS.state.falseAwakening;
    if (fa && fa.active && fa.phase === 1) {
      return;
    }

    var dc = imp.decayCount;
    var detuneCents = -4.5 * dc;
    var pitchMul = Math.pow(2, detuneCents / 1200.0);
    var lpfCutoff = Math.max(150, 1450 * Math.pow(0.76, dc));
    var gainScale = Math.pow(0.81, dc);
    var dryLevel = Math.max(0.025, 0.22 * Math.pow(0.70, dc));
    var wetLevel = MATH.clamp(0.70 + dc * 0.042, 0.70, 0.98);
    var now = ctx.currentTime;

    if (imp.kind === 'string') {
      if (activeStringVoices >= MAX_ACTIVE_STRINGS) {
        return;
      }
      var effWaterlog = MATH.clamp01(imp.waterlog + dc * 0.08);
      var buf = createWaterStringBuffer(ctx, imp.baseFreq * pitchMul, effWaterlog);
      if (!buf) {
        return;
      }
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(MATH.clamp(pitchMul * Math.pow(2, (-vortexAudio * 140.0) / 1200.0), 0.68, 1.02), now);

      var lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(lpfCutoff, now);
      lpf.Q.setValueAtTime(0.72, now);

      var vGain = ctx.createGain();
      var peak = 0.14 * (0.45 + 0.55 * imp.intensity) * gainScale;
      vGain.gain.setValueAtTime(0.0001, now);
      vGain.gain.setTargetAtTime(Math.max(0.0005, peak), now, 0.032);

      var panner = createPannerIfSupported(ctx, imp.pan);
      var dryG = ctx.createGain();
      dryG.gain.setValueAtTime(dryLevel, now);
      var wetG = ctx.createGain();
      wetG.gain.setValueAtTime(wetLevel, now);

      src.connect(lpf);
      lpf.connect(vGain);
      if (panner) {
        vGain.connect(panner);
        panner.connect(dryG);
        panner.connect(wetG);
      } else {
        vGain.connect(dryG);
        vGain.connect(wetG);
      }
      dryG.connect(submergedBus);
      wetG.connect(reverbSend);

      activeStringVoices += 1;
      src.onended = function () {
        activeStringVoices = Math.max(0, activeStringVoices - 1);
        safeDisconnectNode(src);
        safeDisconnectNode(lpf);
        safeDisconnectNode(vGain);
        safeDisconnectNode(panner);
        safeDisconnectNode(dryG);
        safeDisconnectNode(wetG);
      };
      src.start(now);
    } else {
      // Distant disintegrating abyssal knock memory
      var startHz = 96 * pitchMul;
      var endHz = 46 * pitchMul;
      var decaySec = 0.24 + dc * 0.025;

      var kOsc = ctx.createOscillator();
      kOsc.type = 'sine';
      kOsc.frequency.setValueAtTime(startHz, now);
      kOsc.frequency.exponentialRampToValueAtTime(Math.max(24, endHz), now + decaySec);

      var kLPF = ctx.createBiquadFilter();
      kLPF.type = 'lowpass';
      kLPF.frequency.setValueAtTime(Math.min(420, lpfCutoff), now);
      kLPF.Q.setValueAtTime(1.05, now);

      var kEnv = ctx.createGain();
      kEnv.gain.setValueAtTime(0.0001, now);
      kEnv.gain.linearRampToValueAtTime(Math.max(0.001, 0.17 * gainScale), now + 0.016);
      kEnv.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

      var kPan = createPannerIfSupported(ctx, imp.pan);
      var kDry = ctx.createGain();
      kDry.gain.setValueAtTime(dryLevel, now);
      var kWet = ctx.createGain();
      kWet.gain.setValueAtTime(wetLevel, now);

      kOsc.connect(kLPF);
      kLPF.connect(kEnv);
      if (kPan) {
        kEnv.connect(kPan);
        kPan.connect(kDry);
        kPan.connect(kWet);
      } else {
        kEnv.connect(kDry);
        kEnv.connect(kWet);
      }
      kDry.connect(submergedBus);
      kWet.connect(reverbSend);

      kOsc.onended = function () {
        safeDisconnectNode(kOsc);
        safeDisconnectNode(kLPF);
        safeDisconnectNode(kEnv);
        safeDisconnectNode(kPan);
        safeDisconnectNode(kDry);
        safeDisconnectNode(kWet);
      };
      kOsc.start(now);
      kOsc.stop(now + decaySec + 0.06);
    }

    if (EVENTS.DISINTEGRATION_ECHO) {
      SOMNUS.emit(EVENTS.DISINTEGRATION_ECHO, {
        kind: imp.kind,
        decayCount: dc,
        detuneCents: detuneCents,
        time: SOMNUS.state.time
      });
    }
  }

  function updateDisintegrationLoop(st, dt) {
    if (disintWhisperCooldown > 0) {
      disintWhisperCooldown = Math.max(0, disintWhisperCooldown - dt);
    }
    var prevHead = tapeHead;
    tapeHead = (tapeHead + dt) % TAPE_LOOP_SEC;
    if (tapeImprints.length === 0) {
      return;
    }

    var nowT = st.time || 0;
    var openingActive = !!(st.opening && st.opening.active);
    var faActive = !!(st.falseAwakening && st.falseAwakening.active);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);

    for (var i = tapeImprints.length - 1; i >= 0; i--) {
      var imp = tapeImprints[i];
      if (nowT - imp.createdTime < 2.0) {
        continue;
      }
      if (!crossedPhase(prevHead, tapeHead, imp.offset)) {
        continue;
      }
      imp.decayCount += 1;
      if (imp.decayCount >= 9) {
        tapeImprints.splice(i, 1);
        continue;
      }
      if (imp.decayCount >= 4) {
        var dropProb = MATH.clamp((imp.decayCount - 3) * 0.18, 0.18, 0.85);
        if (Math.random() < dropProb) {
          continue;
        }
      }

      playDisintegratedImprint(imp);

      if (imp.decayCount >= 2 && disintWhisperCooldown <= 0 && !openingActive && !faActive && qfProg < 0.12) {
        disintWhisperCooldown = 18.0;
        var chars = DISINTEGRATION_WHISPERS[disintWhisperIdx % DISINTEGRATION_WHISPERS.length];
        disintWhisperIdx += 1;
        SOMNUS.emit(EVENTS.GLYPH_WHISPER, {
          source: 'disintegration-loop',
          chars: chars,
          x: MATH.clamp(0.5 + imp.pan * 0.28, 0.24, 0.76),
          y: 0.64,
          duration: 3.6
        });
      }
    }
  }

  function triggerFossilGlassSigh(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.9, -0.65, 0.65) : 0;
    var freqs = [587.33, 622.25, 659.25, 880.00];
    var pick = freqs[Math.floor((SOMNUS.state.time * 7.3) % freqs.length)];
    spawnSingleGlassNote(pick, 0, panPos);
  }

  // ---------------------------------------------------------------------------
  // STAGE 14: Clinical Warmth Cello 5th, Lantern Hiss, Rusty Bell & Wet Paper Tear
  // ---------------------------------------------------------------------------
  function triggerPalmWarmthCelloAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.7, -0.5, 0.5) : 0;

    // Distant warm cello open fifth (D2 73.42Hz + A2 110.0Hz) lasting ~2.2 seconds
    var oscD = ctx.createOscillator();
    oscD.type = 'sawtooth';
    oscD.frequency.setValueAtTime(73.42, now);

    var oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(110.0, now);

    var gainA = ctx.createGain();
    gainA.gain.setValueAtTime(0.58, now);

    var bodyPeak = ctx.createBiquadFilter();
    bodyPeak.type = 'peaking';
    bodyPeak.frequency.setValueAtTime(210, now);
    bodyPeak.Q.setValueAtTime(2.2, now);
    bodyPeak.gain.setValueAtTime(4.5, now);

    var warmLPF = ctx.createBiquadFilter();
    warmLPF.type = 'lowpass';
    warmLPF.frequency.setValueAtTime(340, now);
    warmLPF.Q.setValueAtTime(0.75, now);

    var env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.042, now + 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 2.25);

    var panner = createPannerIfSupported(ctx, panPos);
    var dryG = ctx.createGain();
    dryG.gain.setValueAtTime(0.18, now);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.92, now);

    oscD.connect(bodyPeak);
    oscA.connect(gainA);
    gainA.connect(bodyPeak);
    bodyPeak.connect(warmLPF);
    warmLPF.connect(env);
    if (panner) {
      env.connect(panner);
      panner.connect(dryG);
      panner.connect(wetG);
    } else {
      env.connect(dryG);
      env.connect(wetG);
    }
    dryG.connect(submergedBus);
    wetG.connect(reverbSend);

    oscD.onended = function () {
      safeDisconnectNode(oscD);
      safeDisconnectNode(oscA);
      safeDisconnectNode(gainA);
      safeDisconnectNode(bodyPeak);
      safeDisconnectNode(warmLPF);
      safeDisconnectNode(env);
      safeDisconnectNode(panner);
      safeDisconnectNode(dryG);
      safeDisconnectNode(wetG);
    };
    oscD.start(now);
    oscA.start(now);
    oscD.stop(now + 2.35);
    oscA.stop(now + 2.35);
  }

  function triggerLanternDrownHissAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.9, -0.65, 0.65) : 0;
    var panner = createPannerIfSupported(ctx, panPos);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.65, now);

    if (burstNoiseBuf) {
      var nSrc = ctx.createBufferSource();
      nSrc.buffer = burstNoiseBuf;
      var bpf = ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.setValueAtTime(2400, now);
      bpf.frequency.exponentialRampToValueAtTime(380, now + 0.42);
      bpf.Q.setValueAtTime(2.6, now);

      var env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.095, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

      nSrc.connect(bpf);
      bpf.connect(env);
      if (panner) {
        env.connect(panner);
        panner.connect(submergedBus);
        panner.connect(wetG);
      } else {
        env.connect(submergedBus);
        env.connect(wetG);
      }
      wetG.connect(reverbSend);

      nSrc.onended = function () {
        safeDisconnectNode(nSrc);
        safeDisconnectNode(bpf);
        safeDisconnectNode(env);
        safeDisconnectNode(panner);
        safeDisconnectNode(wetG);
      };
      nSrc.start(now, Math.random() * 0.4, 0.52);
    }

    // Sub-water extinguishment bubble pop triad
    for (var b = 0; b < 3; b++) {
      (function (idx) {
        var t0 = now + 0.04 + idx * 0.075;
        var osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(340 + idx * 90, t0);
        osc.frequency.exponentialRampToValueAtTime(640 + idx * 140, t0 + 0.055);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.022, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.065);
        osc.connect(g);
        g.connect(submergedBus);
        osc.onended = function () {
          safeDisconnectNode(osc);
          safeDisconnectNode(g);
        };
        osc.start(t0);
        osc.stop(t0 + 0.08);
      })(b);
    }
  }

  function triggerPendulumBellTollAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.85, -0.65, 0.65) : 0;
    var amp = payload && typeof payload.amp === 'number' ? MATH.clamp(payload.amp * 3.2, 0.15, 1.0) : 0.6;
    var partials = [96.0, 194.5, 282.0, 401.5];

    var lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(460, now);
    lpf.Q.setValueAtTime(1.1, now);

    var env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11 * amp, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    var panner = createPannerIfSupported(ctx, panPos);
    var wetG = ctx.createGain();
    wetG.gain.setValueAtTime(0.88, now);

    if (panner) {
      lpf.connect(env);
      env.connect(panner);
      panner.connect(submergedBus);
      panner.connect(wetG);
    } else {
      lpf.connect(env);
      env.connect(submergedBus);
      env.connect(wetG);
    }
    wetG.connect(reverbSend);

    var oscs = [];
    var gains = [];
    for (var i = 0; i < partials.length; i++) {
      var o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(partials[i], now);
      var g = ctx.createGain();
      g.gain.setValueAtTime(1.0 / (i + 1), now);
      o.connect(g);
      g.connect(lpf);
      o.start(now);
      o.stop(now + 1.12);
      oscs.push(o);
      gains.push(g);
    }

    oscs[0].onended = function () {
      for (var k = 0; k < oscs.length; k++) {
        safeDisconnectNode(oscs[k]);
        safeDisconnectNode(gains[k]);
      }
      safeDisconnectNode(lpf);
      safeDisconnectNode(env);
      safeDisconnectNode(panner);
      safeDisconnectNode(wetG);
    };
  }

  function triggerLetterTearAudio(payload) {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var panPos = payload && typeof payload.x === 'number' ? MATH.clamp((payload.x - 0.5) * 0.9, -0.65, 0.65) : 0;

    if (!burstNoiseBuf) {
      return;
    }
    for (var s = 0; s < 3; s++) {
      (function (idx) {
        var t0 = now + idx * 0.052;
        var nSrc = ctx.createBufferSource();
        nSrc.buffer = burstNoiseBuf;
        var bpf = ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.frequency.setValueAtTime(950 + idx * 380, t0);
        bpf.frequency.exponentialRampToValueAtTime(2300 + idx * 280, t0 + 0.14);
        bpf.Q.setValueAtTime(3.2, t0);

        var env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(0.048 - idx * 0.008, t0 + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);

        var panner = createPannerIfSupported(ctx, panPos);
        var wetG = ctx.createGain();
        wetG.gain.setValueAtTime(0.55, t0);

        nSrc.connect(bpf);
        bpf.connect(env);
        if (panner) {
          env.connect(panner);
          panner.connect(submergedBus);
          panner.connect(wetG);
        } else {
          env.connect(submergedBus);
          env.connect(wetG);
        }
        wetG.connect(reverbSend);

        nSrc.onended = function () {
          safeDisconnectNode(nSrc);
          safeDisconnectNode(bpf);
          safeDisconnectNode(env);
          safeDisconnectNode(panner);
          safeDisconnectNode(wetG);
        };
        nSrc.start(t0, Math.random() * 0.5, 0.24);
      })(s);
    }
  }

  function triggerWetPlateShutter() {
    if (!graphReady || !ctx || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;

    // 1. Deep mahogany large-format bellows frame closure pulse (92Hz -> 38Hz)
    var woodOsc = ctx.createOscillator();
    woodOsc.type = 'triangle';
    woodOsc.frequency.setValueAtTime(92, now);
    woodOsc.frequency.exponentialRampToValueAtTime(38, now + 0.095);

    var woodLPF = ctx.createBiquadFilter();
    woodLPF.type = 'lowpass';
    woodLPF.frequency.setValueAtTime(260, now);
    woodLPF.Q.setValueAtTime(1.1, now);

    var woodGain = ctx.createGain();
    woodGain.gain.setValueAtTime(0.0001, now);
    woodGain.gain.linearRampToValueAtTime(0.24, now + 0.007);
    woodGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    var woodWet = ctx.createGain();
    woodWet.gain.setValueAtTime(0.68, now);

    woodOsc.connect(woodLPF);
    woodLPF.connect(woodGain);
    woodGain.connect(submergedBus);
    woodGain.connect(woodWet);
    woodWet.connect(reverbSend);

    // 2. Soft metallic/cloth focal-plane curtain glide
    var curSrc = null;
    var curBPF = null;
    var curGain = null;
    if (burstNoiseBuf) {
      curSrc = ctx.createBufferSource();
      curSrc.buffer = burstNoiseBuf;
      curBPF = ctx.createBiquadFilter();
      curBPF.type = 'bandpass';
      curBPF.frequency.setValueAtTime(480, now);
      curBPF.frequency.exponentialRampToValueAtTime(190, now + 0.16);
      curBPF.Q.setValueAtTime(2.6, now);

      curGain = ctx.createGain();
      curGain.gain.setValueAtTime(0.0001, now);
      curGain.gain.linearRampToValueAtTime(0.065, now + 0.015);
      curGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

      curSrc.connect(curBPF);
      curBPF.connect(curGain);
      curGain.connect(submergedBus);
      curGain.connect(woodWet);
      curSrc.start(now, 0.12, 0.22);
    }

    // 3. Delayed darkslide latch settle (+0.24s)
    var latchT = now + 0.24;
    var latchOsc = ctx.createOscillator();
    latchOsc.type = 'sine';
    latchOsc.frequency.setValueAtTime(74, latchT);
    latchOsc.frequency.exponentialRampToValueAtTime(34, latchT + 0.085);
    var latchGain = ctx.createGain();
    latchGain.gain.setValueAtTime(0.0001, latchT);
    latchGain.gain.linearRampToValueAtTime(0.14, latchT + 0.006);
    latchGain.gain.exponentialRampToValueAtTime(0.0001, latchT + 0.11);
    latchOsc.connect(latchGain);
    latchGain.connect(submergedBus);
    latchGain.connect(woodWet);

    latchOsc.onended = function () {
      safeDisconnectNode(woodOsc);
      safeDisconnectNode(woodLPF);
      safeDisconnectNode(woodGain);
      safeDisconnectNode(woodWet);
      safeDisconnectNode(curSrc);
      safeDisconnectNode(curBPF);
      safeDisconnectNode(curGain);
      safeDisconnectNode(latchOsc);
      safeDisconnectNode(latchGain);
    };

    woodOsc.start(now);
    woodOsc.stop(now + 0.16);
    latchOsc.start(latchT);
    latchOsc.stop(latchT + 0.14);
  }

  // ---------------------------------------------------------------------------
  // STAGE 15: Apnea Vacuum Window (2.4s -42dB pullout + 36Hz pressure + solo beat + tide return)
  // ---------------------------------------------------------------------------
  function triggerApneaTideReturnSigh() {
    if (!graphReady || !ctx || !breathNoiseBuf || SOMNUS.state.audio.muted || !SOMNUS.state.audio.unlocked) {
      return;
    }
    var now = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = breathNoiseBuf;
    src.loop = false;

    var bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.setValueAtTime(150, now);
    bpf.frequency.exponentialRampToValueAtTime(340, now + 0.75);
    bpf.frequency.exponentialRampToValueAtTime(160, now + 2.05);
    bpf.Q.setValueAtTime(1.15, now);

    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setTargetAtTime(0.068, now, 0.34);
    g.gain.setTargetAtTime(0.0001, now + 0.95, 0.55);

    var wet = ctx.createGain();
    wet.gain.setValueAtTime(0.88, now);

    src.connect(bpf);
    bpf.connect(g);
    g.connect(submergedBus);
    g.connect(wet);
    wet.connect(reverbSend);

    src.onended = function () {
      safeDisconnectNode(src);
      safeDisconnectNode(bpf);
      safeDisconnectNode(g);
      safeDisconnectNode(wet);
    };
    src.start(now, 0, 2.35);
  }

  function triggerApneaVacuum(source) {
    var st = SOMNUS.state;
    if (!graphReady || !ctx || !st.audio.unlocked || st.audio.muted) {
      return false;
    }
    if (apneaActive || apneaCooldown > 0) {
      return false;
    }
    if ((st.opening && st.opening.active) || (st.falseAwakening && st.falseAwakening.active) || (st.quietFloorProgress || 0) > 0.35) {
      return false;
    }

    apneaActive = true;
    apneaElapsed = 0;
    apneaCooldown = APNEA_COOLDOWN_SEC;
    apneaSoloBeatFired = false;
    apneaReturnSighFired = false;

    var now = ctx.currentTime;
    if (apneaDryDuck) {
      setTargetSafe(apneaDryDuck.gain, APNEA_DUCK_GAIN, now, 0.16);
    }
    if (reverbReturn) {
      setTargetSafe(reverbReturn.gain, APNEA_REVERB_BASE * APNEA_DUCK_GAIN, now, 0.18);
    }
    if (apneaPressureGain) {
      setTargetSafe(apneaPressureGain.gain, 0.052, now, 0.20);
    }

    if (EVENTS.APNEA_VACUUM) {
      SOMNUS.emit(EVENTS.APNEA_VACUUM, {
        phase: 'enter',
        source: source || 'auto',
        duration: APNEA_VACUUM_SEC,
        time: st.time
      });
    }
    return true;
  }

  function updateApneaVacuum(st, dt, now) {
    if (apneaCooldown > 0) {
      apneaCooldown = Math.max(0, apneaCooldown - dt);
    }

    // Condition 2: griefEntropy > 0.65 at asthmatic breath-hold apex (breathPhase crossing 0.45)
    var bp = st.breathPhase || 0;
    if (!hasBreathPhaseRef) {
      prevBreathPhaseForApnea = bp;
      hasBreathPhaseRef = true;
    } else {
      if ((st.griefEntropy || 0) > 0.65 && crossedPhase(prevBreathPhaseForApnea, bp, 0.45)) {
        triggerApneaVacuum('grief-apnea');
      }
      prevBreathPhaseForApnea = bp;
    }

    if (!apneaActive) {
      st.audio.apneaVacuum = MATH.expDecay(st.audio.apneaVacuum || 0, 1.8, dt);
      return 1.0;
    }

    apneaElapsed += dt;
    if (apneaElapsed < APNEA_VACUUM_SEC) {
      var enterU = MATH.smootherstep(0.0, 0.60, apneaElapsed);
      st.audio.apneaVacuum = enterU;

      // Single lonely slowed heartbeat at 1.15s inside the vacuum
      if (!apneaSoloBeatFired && apneaElapsed >= 1.15) {
        apneaSoloBeatFired = true;
        triggerHeartbeatThump(false, 0, 0, 0.46, 0.88);
      }

      if (apneaDryDuck) {
        setTargetSafe(apneaDryDuck.gain, APNEA_DUCK_GAIN, now, 0.14);
      }
      if (reverbReturn) {
        setTargetSafe(reverbReturn.gain, APNEA_REVERB_BASE * APNEA_DUCK_GAIN, now, 0.16);
      }
      if (apneaPressureGain) {
        setTargetSafe(apneaPressureGain.gain, 0.052 * enterU, now, 0.12);
      }
      return MATH.lerp(1.0, APNEA_DUCK_GAIN, enterU);
    }

    // 2.4s elapsed -> dark-tide sigh return over 1.8s
    if (!apneaReturnSighFired) {
      apneaReturnSighFired = true;
      triggerApneaTideReturnSigh();
      if (EVENTS.APNEA_VACUUM) {
        SOMNUS.emit(EVENTS.APNEA_VACUUM, {
          phase: 'return',
          time: st.time
        });
      }
    }

    apneaActive = false;
    apneaElapsed = 0;
    if (apneaDryDuck) {
      setTargetSafe(apneaDryDuck.gain, 1.0, now, 0.55);
    }
    if (reverbReturn) {
      setTargetSafe(reverbReturn.gain, APNEA_REVERB_BASE, now, 0.58);
    }
    if (apneaPressureGain) {
      setTargetSafe(apneaPressureGain.gain, 0.0001, now, 0.36);
    }
    st.audio.apneaVacuum = 0;
    return 1.0;
  }

  // Stage 16: Subtle exhausted deep-water sigh when pressing Escape (pure native Web Audio)
  function triggerEscapeDeepSigh() {
    if (!graphReady || !ctx || !breathNoiseBuf || SOMNUS.state.audio.muted) {
      return;
    }
    var now = ctx.currentTime;
    var dur = 1.85;

    // 1. Soft submerged airy exhalation sweeping 390Hz -> 132Hz
    var breathSrc = ctx.createBufferSource();
    breathSrc.buffer = breathNoiseBuf;
    breathSrc.loop = true;

    var bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.setValueAtTime(390, now);
    bpf.frequency.exponentialRampToValueAtTime(132, now + dur * 0.88);
    bpf.Q.setValueAtTime(2.35, now);

    var lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(640, now);
    lpf.frequency.exponentialRampToValueAtTime(220, now + dur);

    var airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(0.052, now + 0.28);
    airGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    var wetSend = ctx.createGain();
    wetSend.gain.setValueAtTime(0.46, now);

    breathSrc.connect(bpf);
    bpf.connect(lpf);
    lpf.connect(airGain);
    airGain.connect(submergedBus);
    airGain.connect(wetSend);
    wetSend.connect(reverbSend);

    // 2. Barely audible weary chest-resonance sigh descending 118Hz -> 82Hz
    var chestOsc = ctx.createOscillator();
    chestOsc.type = 'sine';
    chestOsc.frequency.setValueAtTime(118, now);
    chestOsc.frequency.exponentialRampToValueAtTime(82, now + dur * 0.85);

    var chestLpf = ctx.createBiquadFilter();
    chestLpf.type = 'lowpass';
    chestLpf.frequency.setValueAtTime(260, now);

    var chestGain = ctx.createGain();
    chestGain.gain.setValueAtTime(0.0001, now);
    chestGain.gain.linearRampToValueAtTime(0.018, now + 0.24);
    chestGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.92);

    chestOsc.connect(chestLpf);
    chestLpf.connect(chestGain);
    chestGain.connect(submergedBus);
    chestGain.connect(wetSend);

    breathSrc.start(now, (now * 0.37) % 1.4);
    breathSrc.stop(now + dur + 0.08);
    chestOsc.start(now);
    chestOsc.stop(now + dur + 0.08);
  }

  function bindUnlockGestures() {
    if (gestureBound) {
      return;
    }
    gestureBound = true;

    SOMNUS.on(EVENTS.AUDIO_UNLOCK, function () {
      unlockAudio();
    });

    SOMNUS.on(EVENTS.APHASIA_KEY, function () {
      unlockAudio();
      triggerAphasiaChoke();
    });

    SOMNUS.on(EVENTS.FLASHBACK, function () {
      triggerFilmTearSnap();
    });

    SOMNUS.on(EVENTS.SEAM_TOUCH, function (payload) {
      if (payload && payload.phase === 'burst') {
        triggerSeamTouchChord();
      }
    });

    if (EVENTS.MOON_TEAR) {
      SOMNUS.on(EVENTS.MOON_TEAR, function (payload) {
        if (payload && payload.phase === 'splash') {
          triggerMoonTearElegy();
        }
      });
    }

    SOMNUS.on(EVENTS.TAB_CAUGHT, function () {
      if (ctx && SOMNUS.state.audio.unlocked && !SOMNUS.state.audio.muted && ctx.state === 'suspended') {
        try {
          var resTabP = ctx.resume();
          if (resTabP && typeof resTabP.catch === 'function') {
            resTabP.catch(function () {});
          }
        } catch (_err) {
          // Ignore
        }
      }
      triggerTabCaughtRecoil();
    });

    SOMNUS.on(EVENTS.SURFACE_BREACH, function () {
      triggerSurfaceBreachGasp();
    });

    if (EVENTS.STRING_PLUCK) {
      SOMNUS.on(EVENTS.STRING_PLUCK, function (payload) {
        triggerWaterStringPluck(payload);
        recordTapeImprint('string', payload);
      });
    }

    if (EVENTS.RELIC_SLIP) {
      SOMNUS.on(EVENTS.RELIC_SLIP, function (payload) {
        triggerRelicSlipAudio(payload);
      });
    }

    if (EVENTS.ABYSS_KNOCK) {
      SOMNUS.on(EVENTS.ABYSS_KNOCK, function (payload) {
        triggerAbyssKnockAudio(payload);
        if (!payload || !(payload.echoExhaustion >= 1.0)) {
          recordTapeImprint('knock', payload);
        }
      });
    }

    if (EVENTS.PALM_WARMTH_START) {
      SOMNUS.on(EVENTS.PALM_WARMTH_START, function (payload) {
        triggerPalmWarmthCelloAudio(payload);
      });
    }

    if (EVENTS.LANTERN_DROWNED) {
      SOMNUS.on(EVENTS.LANTERN_DROWNED, function (payload) {
        triggerLanternDrownHissAudio(payload);
      });
    }

    if (EVENTS.PENDULUM_TOLL) {
      SOMNUS.on(EVENTS.PENDULUM_TOLL, function (payload) {
        triggerPendulumBellTollAudio(payload);
      });
    }

    if (EVENTS.LETTER_TORN) {
      SOMNUS.on(EVENTS.LETTER_TORN, function (payload) {
        triggerLetterTearAudio(payload);
      });
    }

    if (EVENTS.FOSSIL_HOVER) {
      SOMNUS.on(EVENTS.FOSSIL_HOVER, function (payload) {
        triggerFossilGlassSigh(payload);
      });
    }

    if (EVENTS.ARCHIVE_SHUTTER) {
      SOMNUS.on(EVENTS.ARCHIVE_SHUTTER, function () {
        triggerWetPlateShutter();
      });
    }

    if (EVENTS.ESCAPE_SIGH) {
      SOMNUS.on(EVENTS.ESCAPE_SIGH, function () {
        unlockAudio();
        triggerEscapeDeepSigh();
      });
    }

    if (EVENTS.ECHO_EXHAUSTED) {
      SOMNUS.on(EVENTS.ECHO_EXHAUSTED, function () {
        triggerApneaVacuum('echo-exhausted');
      });
    }

    if (EVENTS.POETIC_EYE_SOLO) {
      SOMNUS.on(EVENTS.POETIC_EYE_SOLO, function () {
        triggerApneaVacuum('poetic-eye-solo');
      });
    }

    if (EVENTS.MEMORY_RESET) {
      SOMNUS.on(EVENTS.MEMORY_RESET, function () {
        tapeImprints.length = 0;
        tapeHead = 0;
        apneaActive = false;
        apneaElapsed = 0;
        apneaCooldown = 0;
        hasBreathPhaseRef = false;
      });
    }

    if (EVENTS.ABYSS_ECHO) {
      SOMNUS.on(EVENTS.ABYSS_ECHO, function (payload) {
        triggerAbyssEchoAudio(payload);
      });
    }

    if (EVENTS.DISCOVERY_UNLOCK) {
      SOMNUS.on(EVENTS.DISCOVERY_UNLOCK, function (payload) {
        triggerDiscoveryJadeChime(payload);
      });
    }

    if (EVENTS.QUIET_FLOOR) {
      SOMNUS.on(EVENTS.QUIET_FLOOR, function (payload) {
        if (payload && payload.phase === 'shatter') {
          triggerQuietFloorShatterAudio();
        }
      });
    }

    SOMNUS.on(EVENTS.VISIBILITY, function (payload) {
      if (payload && !payload.hidden && ctx && SOMNUS.state.audio.unlocked && !SOMNUS.state.audio.muted) {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          try {
            var resVisP = ctx.resume();
            if (resVisP && typeof resVisP.catch === 'function') {
              resVisP.catch(function () {});
            }
          } catch (_err) {
            // Ignore
          }
        }
      }
    });

    if (typeof global.addEventListener === 'function') {
      var passiveUnlock = function () {
        if (!SOMNUS.state.audio.unlocked) {
          unlockAudio();
        }
      };
      global.addEventListener('touchstart', passiveUnlock, { passive: true, once: true });
    }
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    bindUnlockGestures();
  }

  function update(dt) {
    if (!initialized) {
      init();
    }
    var safeDt = MATH.clamp(dt, 0, 0.05);
    if (safeDt <= 0) {
      return;
    }

    var st = SOMNUS.state;
    var aud = st.audio;

    // Smooth visual wire tension state (0 = flat/muted, 1 = active vibrating)
    var targetTension = (aud.unlocked && !aud.muted) ? 1.0 : 0.0;
    aud.wireTension = MATH.damp(aud.wireTension || 0, targetTension, 5.2, safeDt);

    subPulseEnv = MATH.expDecay(subPulseEnv, 5.5, safeDt);

    if (!graphReady || !ctx || !aud.unlocked) {
      aud.masterGain = 0;
      aud.subPulse = 0;
      aud.choirMix = 0;
      aud.tapeDetune = 0;
      return;
    }

    var now = ctx.currentTime;
    var apneaGainMul = updateApneaVacuum(st, safeDt, now);

    // 1. 4-second silky fade-in unlock envelope + smooth mute gate
    if (unlockElapsed < UNLOCK_FADE_SEC) {
      unlockElapsed = Math.min(UNLOCK_FADE_SEC, unlockElapsed + safeDt);
    }
    var fadeEnv = MATH.smootherstep(0, UNLOCK_FADE_SEC, unlockElapsed);
    var targetMaster = aud.muted ? 0.0001 : Math.max(0.0001, NOMINAL_MASTER_GAIN * fadeEnv);
    setTargetSafe(masterGain.gain, targetMaster, now, aud.muted ? 0.11 : 0.08);
    aud.masterGain = aud.muted ? 0 : (NOMINAL_MASTER_GAIN * fadeEnv);

    // 2. Vortex vinyl-drowning pitch & filter synesthesia
    var targetVortex = MATH.clamp01(st.vortex ? st.vortex.strength : 0);
    vortexAudio = MATH.damp(vortexAudio, targetVortex, 4.2, safeDt);
    var tapeDetuneCents = -vortexAudio * 550.0; // up to -5.5 semitones drowned pitch pull
    aud.tapeDetune = tapeDetuneCents;

    var madness = MATH.clamp01(st.madness || 0);
    var breath = MATH.clamp01(st.breathValue || 0);
    var dreamDepth = Math.max(0, st.dreamDepth || 0);
    var dollyPull = Math.max(0, st.dollyZoom || 0);
    var qfProg = MATH.clamp01(st.quietFloorProgress || 0);
    var op = st.opening;
    // Opening 0.0~2.5s: strictly 52 BPM heartbeat only; 2.5s~8.0s: fade in other atmospheric layers
    var opAtmoGate = (op && op.active)
      ? MATH.smootherstep(2.5, 8.0, op.elapsed || 0)
      : 1.0;

    // 3. False Awakening 4.5s acoustic nuke choreography
    var fa = st.falseAwakening;
    if (fa && fa.active) {
      if (!faWasActive) {
        faWasActive = true;
        faDropFired = false;
        startFaMorningShimmer();
      }
      if (!faDropFired && fa.elapsed >= 0.90) {
        faDropFired = true;
        triggerAbyssalDrop();
      }
      if (faDropFired && fa.elapsed >= 2.20) {
        // Slowly lift submerged LPF from 205Hz back toward deeper layer nominal
        var uRec = MATH.smootherstep(2.20, 4.50, fa.elapsed);
        var layerBaseLpf = MATH.clamp(6800 - dreamDepth * 950, 2600, 6800);
        var recLpf = 205 * Math.pow(layerBaseLpf / 205, uRec);
        setTargetSafe(worldLPF.frequency, recLpf, now, 0.14);
      }
    } else {
      if (faWasActive) {
        faWasActive = false;
        faDropFired = false;
        setTargetSafe(faShimmerBus.gain, 0.0001, now, 0.06);
        stopFaShimmerVoices(true);
      }
      setTargetSafe(worldHPF.frequency, 18, now, 0.14);
      setTargetSafe(submergedBus.gain, 1.0, now, 0.14);

      // Normal world LPF modulated by dream layer, eyelid closure, vortex & Stage 8 underwater ear muffling
      var baseLpf = MATH.clamp(6800 - dreamDepth * 850, 2600, 6800);
      var lidMuffle = MATH.lerp(0.42, 1.0, MATH.smoothstep(0.08, 0.65, st.eyelidOpen));
      var vortexLpf = baseLpf * lidMuffle * Math.pow(380 / Math.max(400, baseLpf), vortexAudio);
      var submersion = MATH.clamp01(st.submersionLevel || 0);
      var earSubmerged = MATH.smoothstep(0.45, 0.72, submersion);
      var underwaterTarget = MATH.lerp(320, 240, earSubmerged);
      var finalLpf = earSubmerged > 0.01
        ? MATH.lerp(vortexLpf, Math.min(vortexLpf, underwaterTarget), earSubmerged)
        : vortexLpf;
      setTargetSafe(worldLPF.frequency, MATH.clamp(finalLpf, 220, 8000), now, 0.09);

      // Amplify chest fetal heartbeat proximity when submerged past ears; fade softly away in Quiet Floor
      if (hbBus) {
        var hbQuietFade = 1.0 - MATH.smoothstep(0.20, 0.94, qfProg) * 0.92;
        setTargetSafe(hbBus.gain, (1.0 + earSubmerged * 0.52) * hbQuietFade, now, 0.16);
      }

      // Stage 11: Suspended D3 + A3 + E4 + F4 Quiet Floor Elegy Chord
      if (quietChordBus) {
        var qGain = qfProg > 0.02
          ? (0.0001 + 0.145 * MATH.smoothstep(0.05, 0.85, qfProg) * (0.86 + 0.14 * breath))
          : 0.0001;
        setTargetSafe(quietChordBus.gain, qGain, now, qfProg > 0.02 ? 0.35 : 0.08);
      }

      // Stage 8: Tactile wet-palm-on-cold-glass wipe whisper
      if (wipeGain && wipeBPF) {
        var wipeAct = MATH.clamp01(st.wipeActivity || 0);
        var ptrSpd = MATH.clamp(st.pointer ? (st.pointer.speed || 0) : 0, 0, 2.5);
        if (wipeAct > 0.05 && !(fa && fa.active)) {
          var wGain = Math.min(0.055, wipeAct * 0.048);
          var wFreq = MATH.clamp(380 + ptrSpd * 240 + wipeAct * 160, 340, 880);
          setTargetSafe(wipeGain.gain, wGain, now, 0.05);
          setTargetSafe(wipeBPF.frequency, wFreq, now, 0.06);
        } else {
          setTargetSafe(wipeGain.gain, 0.0001, now, 0.08);
        }
      }

      // Stage 9: Taut wet-rope low-frequency resonance while hauling a sinking memory relic
      if (relicCordGain && relicCordOsc && relicCordSubOsc && relicCordLPF && relicCordNoiseBPF) {
        var tac = st.tactile;
        var rawTension = (tac && tac.relicDragActive && !(fa && fa.active)) ? MATH.clamp01(tac.relicTension || 0) : 0;
        relicTensionSmoothed = MATH.damp(relicTensionSmoothed, rawTension, rawTension > relicTensionSmoothed ? 6.5 : 4.2, safeDt);
        if (relicTensionSmoothed > 0.008) {
          var cordGain = 0.0001 + Math.pow(relicTensionSmoothed, 1.15) * 0.056;
          var cordFreq = MATH.lerp(60, 108, relicTensionSmoothed);
          setTargetSafe(relicCordGain.gain, cordGain, now, 0.05);
          setTargetSafe(relicCordOsc.frequency, cordFreq, now, 0.06);
          setTargetSafe(relicCordSubOsc.frequency, cordFreq * 1.498, now, 0.06);
          setTargetSafe(relicCordLPF.frequency, MATH.lerp(180, 440, relicTensionSmoothed), now, 0.07);
          setTargetSafe(relicCordNoiseBPF.frequency, MATH.lerp(240, 560, relicTensionSmoothed), now, 0.07);
        } else {
          setTargetSafe(relicCordGain.gain, 0.0001, now, 0.08);
        }
      }
    }

    // 4. LAYER 1: Phase-locked amniotic fetal heartbeat + Stage 6 +145ms Split Cardiac Hallucination
    var schism = MATH.clamp01(st.schismIntensity || 0);
    var splitCard = MATH.smoothstep(0.65, 0.95, schism);
    var hp = st.heartbeatPhase || 0;
    if (!hasHeartbeatRef) {
      prevHeartbeatPhase = hp;
      hasHeartbeatRef = true;
    } else {
      if (crossedPhase(prevHeartbeatPhase, hp, 0.095)) {
        if (!apneaActive) {
          triggerHeartbeatThump(false, 0, -0.68 * splitCard, 1.0, 1.0);
          if (splitCard > 0.02) {
            triggerHeartbeatThump(false, 0.145, 0.76 * splitCard, 0.44 * splitCard, 0.92);
          }
        }
      }
      if (crossedPhase(prevHeartbeatPhase, hp, 0.255)) {
        if (!apneaActive) {
          triggerHeartbeatThump(true, 0, -0.68 * splitCard, 1.0, 1.0);
          if (splitCard > 0.02) {
            triggerHeartbeatThump(true, 0.145, 0.76 * splitCard, 0.40 * splitCard, 0.92);
          }
        }
      }
      prevHeartbeatPhase = hp;
    }
    aud.subPulse = MATH.clamp01(Math.max(subPulseEnv, st.heartbeatPulse * (aud.muted ? 0 : 0.75)));

    // 4b. Stage 6 True Stereo Temporal Split (Zero-Click Crossfade: L=NOW, R=-1.85s dark -6 cents)
    if (schismNormalDry && schismNormalWet && schismLeftGain && schismRightGain) {
      var splitEnv = MATH.smootherstep(0.0, 1.0, schism);
      setTargetSafe(schismNormalDry.gain, 0.24 * (1.0 - splitEnv), now, 0.18);
      setTargetSafe(schismNormalWet.gain, 0.92 * (1.0 - splitEnv * 0.80), now, 0.18);
      setTargetSafe(schismLeftGain.gain, Math.max(0.0001, 0.94 * splitEnv), now, 0.18);
      setTargetSafe(schismRightGain.gain, Math.max(0.0001, 0.90 * splitEnv), now, 0.18);
      if (schismWetSend) {
        setTargetSafe(schismWetSend.gain, Math.max(0.0001, 0.22 * splitEnv), now, 0.20);
      }
      var targetDelaySec = MATH.clamp(
        (st.pastSnapshot && st.pastSnapshot.delaySeconds > 0.15) ? st.pastSnapshot.delaySeconds : 1.85,
        0.20,
        2.20
      );
      if (schismDelayA && schismDelayB) {
        setTargetSafe(schismDelayA.delayTime, targetDelaySec, now, 0.35);
        setTargetSafe(schismDelayB.delayTime, targetDelaySec, now, 0.35);
      }
      if (schismRightLPF) {
        setTargetSafe(schismRightLPF.frequency, MATH.lerp(1850, 1180, splitEnv), now, 0.20);
      }
    }

    // 4c. Deep-sea lung-tide breath airflow (clearly reveals L=inhale vs R=1.85s-lagged exhale under schism)
    if (breathAirGain && breathAirBPF) {
      var inhale = MATH.clamp01(st.breathInhale || 0);
      var breathFlow = (0.18 + 0.82 * Math.sin(breath * Math.PI)) * (0.35 + 0.65 * schism);
      var airGain = (fa && fa.active) ? 0.0001 : Math.max(0.0001, 0.072 * breathFlow * opAtmoGate * (1.0 - qfProg * 0.85));
      setTargetSafe(breathAirGain.gain, airGain, now, 0.16);
      setTargetSafe(breathAirBPF.frequency, MATH.lerp(460, 1020, inhale), now, 0.22);
    }

    // 4d. Seam Touch Charging Binaural Minor-2nd -> Unison Vocal Formant Glide
    if (seamVoiceL && seamVoiceR) {
      var dop = st.doppelganger;
      var rawCharge = (dop && dop.touching && !(dop.touchBurst > 0.05)) ? MATH.clamp01(dop.touchCharge || 0) : 0;
      seamChargeSmoothed = MATH.damp(seamChargeSmoothed, rawCharge, rawCharge > seamChargeSmoothed ? 5.5 : 3.2, safeDt);
      var glideU = MATH.smootherstep(0.0, 1.0, seamChargeSmoothed);
      var freqL = MATH.lerp(SEAM_GLIDE_LEFT_START, SEAM_GLIDE_TARGET, glideU);
      var freqR = MATH.lerp(SEAM_GLIDE_RIGHT_START, SEAM_GLIDE_TARGET, glideU);
      var panSpan = MATH.lerp(0.78, 0.16, glideU);
      var chargeGain = seamChargeSmoothed > 0.005 ? (0.0001 + 0.095 * Math.pow(seamChargeSmoothed, 0.85)) : 0.0001;

      setTargetSafe(seamVoiceL.oscA.frequency, freqL, now, 0.06);
      setTargetSafe(seamVoiceL.oscB.frequency, freqL, now, 0.06);
      setTargetSafe(seamVoiceL.gain.gain, chargeGain, now, 0.08);
      if (seamVoiceL.pan) {
        setTargetSafe(seamVoiceL.pan.pan, -panSpan, now, 0.08);
      }

      setTargetSafe(seamVoiceR.oscA.frequency, freqR, now, 0.06);
      setTargetSafe(seamVoiceR.oscB.frequency, freqR, now, 0.06);
      setTargetSafe(seamVoiceR.gain.gain, chargeGain, now, 0.08);
      if (seamVoiceR.pan) {
        setTargetSafe(seamVoiceR.pan.pan, panSpan, now, 0.08);
      }
    }

    // 5. LAYER 2: 6-voice Velvet Shepard-Risset Infinite Descending Glissando
    var shepardRate = 0.0145 + 0.0075 * madness + 0.0032 * dreamDepth + 0.015 * vortexAudio;
    shepardCycle = (shepardCycle + safeDt * shepardRate) % 1.0;
    var shepardPitchMul = Math.pow(2, (tapeDetuneCents - dollyPull * 120.0) / 1200.0);
    setTargetSafe(shepardLPF.frequency, MATH.lerp(1420, 420, vortexAudio), now, 0.10);

    for (var s = 0; s < shepardVoices.length; s++) {
      var sv = shepardVoices[s];
      var u = 1.0 - MATH.fract(shepardCycle + s / 6.0);
      var freq = 36.708 * Math.pow(2, u * 6.0) * shepardPitchMul;
      var gauss = Math.exp(-0.5 * Math.pow((u - 0.48) / 0.165, 2));
      var edge = MATH.smoothstep(0.0, 0.065, u) * MATH.smoothstep(1.0, 0.935, u);
      var vGain = Math.max(0.00001, 0.16 * gauss * edge * (0.82 + 0.28 * madness) * opAtmoGate * (1.0 - qfProg * 0.94) * apneaGainMul);

      // On octave wrap (u jumped from ~0 to ~1), gain is mathematically zero -> instant pitch reset with 0 click
      if (u > sv.prevU + 0.5) {
        sv.gain.gain.setValueAtTime(0.00001, now);
        sv.osc.frequency.setValueAtTime(MATH.clamp(freq, 22, 4200), now);
      } else {
        setTargetSafe(sv.osc.frequency, MATH.clamp(freq, 22, 4200), now, 0.05);
        setTargetSafe(sv.gain.gain, vGain, now, 0.05);
      }
      sv.prevU = u;
    }

    // 6. LAYER 3: Vocal Formant Ghost Choir (18s /u/ -> /a/ -> /o/ morph + vortex drowning)
    choirCycle = (choirCycle + safeDt) % CHOIR_CYCLE_SEC;
    computeVowelFormants(choirCycle, formantScratch);

    var formantScale = 1.0 - 0.34 * vortexAudio - 0.06 * dollyPull;
    for (var f = 0; f < choirFormants.length; f++) {
      var targetF = MATH.clamp(formantScratch[f] * formantScale, 140, 3200);
      setTargetSafe(choirFormants[f].frequency, targetF, now, 0.14);
    }

    var choirPitchMul = Math.pow(2, tapeDetuneCents / 1200.0);
    for (var c = 0; c < choirVoices.length; c++) {
      var cv = choirVoices[c];
      var cf = Math.max(42, cv.baseFreq * choirPitchMul);
      setTargetSafe(cv.saw.frequency, cf, now, 0.11);
      setTargetSafe(cv.tri.frequency, cf, now, 0.11);
    }

    var choirLevel = (0.18 + 0.13 * breath + 0.08 * madness + 0.06 * (st.inversion ? st.inversion.progress : 0)) * opAtmoGate * (1.0 - qfProg * 0.88);
    setTargetSafe(choirOutBus.gain, Math.max(0.0001, choirLevel), now, 0.16);
    if (choirBreathGain) {
      setTargetSafe(choirBreathGain.gain, (0.026 + 0.036 * breath) * opAtmoGate, now, 0.16);
    }
    aud.choirMix = MATH.clamp01(choirLevel * 2.2);

    // 7. LAYER 4: Distant detuned Glass Harmonica chime every 8~15s (silenced in opening 0~2.5s, Quiet Floor & Apnea Vacuum)
    if (!aud.muted && !(fa && fa.active) && !apneaActive && opAtmoGate > 0.5 && qfProg < 0.15) {
      glassTimer -= safeDt;
      if (glassTimer <= 0) {
        glassTimer = 8.0 + Math.random() * 7.0;
        triggerGlassHarmonica();
      }
    }

    // 8. STAGE 12: Basinski 16.0s Disintegration Loop & Heavy-Liquid Window Tank Slosh
    updateDisintegrationLoop(st, safeDt);

    if (sloshGain && sloshLPF) {
      var sloshVel = st.tankSloshVel || 0;
      var absSlosh = Math.abs(sloshVel);
      if (absSlosh > 0.08 && !aud.muted && !(fa && fa.active)) {
        var sGain = MATH.clamp((absSlosh - 0.08) * 0.15, 0.0001, 0.17);
        var sCut = MATH.clamp(115 + absSlosh * 145, 115, 360);
        setTargetSafe(sloshGain.gain, sGain, now, 0.06);
        setTargetSafe(sloshLPF.frequency, sCut, now, 0.07);
        if (sloshPanner) {
          var sPan = MATH.clamp((st.tankTilt || 0) * 0.80 + sloshVel * 0.24, -0.88, 0.88);
          setTargetSafe(sloshPanner.pan, sPan, now, 0.07);
        }
      } else {
        setTargetSafe(sloshGain.gain, 0.0001, now, 0.12);
      }
    }
  }

  function getWaveformData(outArray) {
    var target = outArray || internalWaveBuf;
    var len = target.length;
    if (!analyser || !SOMNUS.state.audio.unlocked || SOMNUS.state.audio.muted) {
      for (var i = 0; i < len; i++) {
        target[i] = 128;
      }
      return target;
    }
    try {
      analyser.getByteTimeDomainData(target);
    } catch (_err) {
      for (var j = 0; j < len; j++) {
        target[j] = 128;
      }
    }
    return target;
  }

  SOMNUS.audioEngine = {
    isStub: false,
    stage: 16,
    init: init,
    update: update,
    render: function () {},
    unlock: unlockAudio,
    toggleMute: toggleMute,
    setMuted: setMuted,
    getWaveformData: getWaveformData,
    createWaterStringBuffer: createWaterStringBuffer,
    triggerWaterStringPluck: triggerWaterStringPluck,
    triggerRelicSlipAudio: triggerRelicSlipAudio,
    triggerAbyssKnockAudio: triggerAbyssKnockAudio,
    triggerAbyssEchoAudio: triggerAbyssEchoAudio,
    triggerAphasiaChoke: triggerAphasiaChoke,
    triggerFilmTearSnap: triggerFilmTearSnap,
    triggerGlassHarmonica: triggerGlassHarmonica,
    triggerSeamTouchChord: triggerSeamTouchChord,
    triggerWetPlateShutter: triggerWetPlateShutter,
    triggerPalmWarmthCelloAudio: triggerPalmWarmthCelloAudio,
    triggerLanternDrownHissAudio: triggerLanternDrownHissAudio,
    triggerPendulumBellTollAudio: triggerPendulumBellTollAudio,
    triggerLetterTearAudio: triggerLetterTearAudio,
    triggerApneaVacuum: triggerApneaVacuum,
    triggerEscapeDeepSigh: triggerEscapeDeepSigh,
    getTapeImprintCount: function () {
      return tapeImprints.length;
    },
    getStatus: function () {
      var st = SOMNUS.state;
      return {
        unlocked: st.audio.unlocked,
        muted: st.audio.muted,
        contextState: ctx ? ctx.state : 'uninitialized',
        masterGain: st.audio.masterGain,
        heartbeatBpm: st.heartbeatBpm,
        tapeDetune: st.audio.tapeDetune,
        choirMix: st.audio.choirMix,
        schismSplit: st.schismIntensity || 0,
        reverbSec: REVERB_DURATION_SEC,
        choirCycleSec: CHOIR_CYCLE_SEC,
        shepardVoices: shepardVoices.length,
        formantCount: choirFormants.length
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
