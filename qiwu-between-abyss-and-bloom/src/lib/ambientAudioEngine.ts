import { clamp, lerp, smoothstep } from '@/lib/math';

export type CollisionChimePole = 'abyss' | 'bloom' | 'cross';
export type InkBreathVariant = 'cloud-light' | 'wutong-bird' | 'growth-rings';

export interface KarplusPluckOptions {
  pitchNorm?: number;
  pole?: CollisionChimePole;
  mass?: number;
  normalizedX?: number;
  intensity?: number;
  detuneCents?: number;
  delayOffsetSec?: number;
}

export interface AmbientAudioDebugState {
  contextCreated: boolean;
  contextState: AudioContextState | 'uninitialized';
  enabled: boolean;
  tension: number;
  activeChimes: number;
  totalChimesPlayed: number;
  abyssChimesPlayed: number;
  bloomChimesPlayed: number;
  crossChimesPlayed: number;
  totalBreachesPlayed: number;
  silkAirLevel: number;
  silkHarmonicLevel: number;
  silkZeroElapsedMs: number;
  inkBreathLevel: number;
  inkBreathPulses: number;
  lastInkVariant: InkBreathVariant | null;
  karplusBankReady: boolean;
  totalPlucksPlayed: number;
  paperGrainLevel: number;
  noumenalMode: boolean;
  noumenalPulsesPlayed: number;
  caesuraActive: boolean;
  totalCaesurasPlayed: number;
}

declare global {
  interface Window {
    __QIWU_AUDIO__?: AmbientAudioDebugState;
  }
}

/** 沉郁低频颂钵音阶（A2–F3 沉实铜钵温润低频） */
const ABYSS_BOWL_SCALE = [110.0, 130.81, 146.83, 164.81, 174.61] as const;

/** 清亮高频泛音音阶（D5–D6 东方五声通透星尘泛音） */
const BLOOM_HARMONIC_SCALE = [
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0, // A5
  987.77, // B5
  1174.66, // D6
] as const;

/** 轻语与年轮微音共用的东方五声音阶（D4–F#5） */
const EASTERN_PENTATONIC_SCALE = [
  293.66, // D4 (宫)
  329.63, // E4 (商)
  369.99, // F#4 (角)
  440.0, // A4 (徵)
  493.88, // B4 (羽)
  587.33, // D5
  659.25, // E5
  739.99, // F#5
] as const;

/** Karplus-Strong 物理建模弦鸣泛音库音高（中国五声音阶 + 坂本龙一式预置钢琴开放泛音） */
const KARPLUS_SCALE_FREQS = [
  146.83, // 0: D3 (古琴散音低弦)
  220.0, // 1: A3
  293.66, // 2: D4
  329.63, // 3: E4
  369.99, // 4: F#4
  440.0, // 5: A4
  493.88, // 6: B4
  587.33, // 7: D5 (水滴泛音)
  659.25, // 8: E5
  739.99, // 9: F#5
] as const;

const BREACH_CHORD_FREQS = [146.83, 220.0, 293.66, 329.63, 369.99, 493.88] as const;
const ALVA_NOTO_FREQS = [3840, 4800, 6400, 7680] as const;

/** 鼠标静止后丝绸气流 / 泛音颤动彻底归零的硬时间上限（毫秒） */
const SILK_ZERO_HARD_LIMIT_MS = 760;

/** 指数包络硬底值（严禁传入 <= 0 导致 Web Audio RangeError 或爆音） */
const GAIN_FLOOR = 0.0001;

/**
 * 指数渐进安全封装（Anti-Click Exponential Ramp）：
 * 先锚定当前运行值，再做指数级斜坡，彻底杜绝任何阶跃咔嗒声
 */
function safeExponentialRamp(
  param: AudioParam,
  target: number,
  endTime: number,
  now: number,
  floor = GAIN_FLOOR,
): void {
  const safeVal = Math.max(target, floor);
  const current = Math.max(param.value, floor);
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.exponentialRampToValueAtTime(safeVal, Math.max(endTime, now + 0.004));
}

/**
 * 融合坂本龙一自然器乐质感与 Alva Noto 精密微观电子脉冲的四层生成式声音雕塑引擎
 * （Pure Web Audio API，零外部音频文件）
 * - Layer 0: 双耳呼吸 Drone（从幽深 D 小调平滑过渡至温暖东方五声）
 * - Layer 1: Karplus-Strong 物理建模泛音弦鸣（离屏延迟反馈滤波，介于古琴泛音、预置钢琴与水滴拨弦之间）
 * - Layer 2: Lenis 滚速耦合手工棉纸摩擦颗粒声（Scroll-Coupled Cotton Paper Grain，停滚瞬时归零）
 * - Layer 3: Alva Noto 精密微脉冲（仅在“本体剖面视界”激活：高频正弦微点击 + Sub-bass 扫描脉冲）
 * - Layer 4: 绝对休止符（The Dramatic Caesura：蓄力破茧前夕 0.15s 或极区跃迁时 0.45s 陡峭抽真空后再涌入宏阔和弦）
 */
export class SculpturalAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private isHidden = false;
  private currentTension = 0.42;
  private noumenalMode = false;

  private masterGain: GainNode | null = null;
  private caesuraDuckGain: GainNode | null = null;
  private sculpturalSumGain: GainNode | null = null;
  private droneBusGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private delayBusIn: GainNode | null = null;
  private delayWetGain: GainNode | null = null;

  // 双耳与五声部和声振荡器群
  private subRightOsc: OscillatorNode | null = null;
  private voiceGains: {
    sub: GainNode;
    fifth: GainNode;
    minorShadow: GainNode;
    pentSecond: GainNode;
    pentMajorThird: GainNode;
    pentSixth: GainNode;
    pentOctave: GainNode;
  } | null = null;

  // Layer 1: Karplus-Strong 物理建模离屏缓冲库
  private karplusBank: AudioBuffer[] = [];

  // Layer 2: 手工棉纸摩擦颗粒声节点
  private paperGrainNodes: {
    bandpass: BiquadFilterNode;
    lowpass: BiquadFilterNode;
    gain: GainNode;
  } | null = null;

  // 跨模态通道 A：低通丝绸气流 + 水墨泛音颤动总线
  private silkNodes: {
    airFilter: BiquadFilterNode;
    airGain: GainNode;
    harmOscA: OscillatorNode;
    harmOscB: OscillatorNode;
    harmFilter: BiquadFilterNode;
    harmGain: GainNode;
    tremoloLfo: OscillatorNode;
    panner: StereoPannerNode | null;
  } | null = null;

  // 跨模态通道 B：幕间手绘单线 SVG 生长频率滑音呼吸声部
  private inkBreathNodes: {
    mainOsc: OscillatorNode;
    overOsc: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
    panner: StereoPannerNode | null;
  } | null = null;

  // 统一托管全部常驻源节点、总线节点与定时句柄，确保 dispose() 零残留清理
  private persistentSources: Array<OscillatorNode | AudioBufferSourceNode> = [];
  private persistentNodes: AudioNode[] = [];
  private activeTimers = new Set<number>();
  private suspendTimer: number | null = null;

  // 跨模态实时包络与遥测
  private silkAirEnv = 0;
  private silkHarmEnv = 0;
  private silkLastActiveMs = 0;
  private silkZeroElapsedMs = 0;

  private paperGrainEnv = 0;
  private prevScrollVelMag = 0;
  private lastScrollSampleMs = 0;

  private inkBreathEnv = 0;
  private inkBreathPulses = 0;
  private lastInkPulseCountMs = 0;
  private lastInkVariant: InkBreathVariant | null = null;

  // Layer 3: Alva Noto 微脉冲时钟
  private lastNoumenalPulseMs = 0;
  private noumenalStepCount = 0;
  private noumenalPulsesPlayed = 0;

  // Layer 4: 绝对休止符状态
  private caesuraActiveUntilSec = 0;
  private lastCaesuraPerfMs = 0;
  private totalCaesurasPlayed = 0;

  private lastChimePerfMs = 0;
  private lastPluckPerfMs = 0;
  private lastBreachPerfMs = 0;
  private lastTickPerfMs = 0;
  private lastDialStepPerfMs = 0;
  private lastDebugPublishMs = 0;
  private highOvertonePanner: StereoPannerNode | null = null;
  private activeChimes = 0;
  private totalChimesPlayed = 0;
  private totalPlucksPlayed = 0;
  private abyssChimesPlayed = 0;
  private bloomChimesPlayed = 0;
  private crossChimesPlayed = 0;
  private totalBreachesPlayed = 0;

  constructor() {
    this.publishDebug(true);
  }

  private scheduleTimer(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      this.activeTimers.delete(id);
      fn();
    }, ms);
    this.activeTimers.add(id);
    return id;
  }

  private clearAllTimers(): void {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.activeTimers.forEach((id) => window.clearTimeout(id));
    this.activeTimers.clear();
  }

  private publishDebug(force = false): void {
    if (typeof window === 'undefined') return;
    const now = performance.now();
    if (!force && now - this.lastDebugPublishMs < 90) return;
    this.lastDebugPublishMs = now;

    const caesuraActive =
      this.ctx !== null && this.ctx.currentTime < this.caesuraActiveUntilSec;

    window.__QIWU_AUDIO__ = {
      contextCreated: this.ctx !== null,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      enabled: this.enabled,
      tension: Number(this.currentTension.toFixed(3)),
      activeChimes: this.activeChimes,
      totalChimesPlayed: this.totalChimesPlayed,
      abyssChimesPlayed: this.abyssChimesPlayed,
      bloomChimesPlayed: this.bloomChimesPlayed,
      crossChimesPlayed: this.crossChimesPlayed,
      totalBreachesPlayed: this.totalBreachesPlayed,
      silkAirLevel: Number(this.silkAirEnv.toFixed(4)),
      silkHarmonicLevel: Number(this.silkHarmEnv.toFixed(4)),
      silkZeroElapsedMs: Math.round(this.silkZeroElapsedMs),
      inkBreathLevel: Number(this.inkBreathEnv.toFixed(4)),
      inkBreathPulses: this.inkBreathPulses,
      lastInkVariant: this.lastInkVariant,
      karplusBankReady: this.karplusBank.length === KARPLUS_SCALE_FREQS.length,
      totalPlucksPlayed: this.totalPlucksPlayed,
      paperGrainLevel: Number(this.paperGrainEnv.toFixed(4)),
      noumenalMode: this.noumenalMode,
      noumenalPulsesPlayed: this.noumenalPulsesPlayed,
      caesuraActive,
      totalCaesurasPlayed: this.totalCaesurasPlayed,
    };
  }

  /**
   * 程序化生成 2.5s 无缝循环绒感粉红噪声缓冲（丝绸气流用）
   */
  private createSilkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const durationSec = 2.5;
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let seed = 20260421;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 4294967296) * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
    }

    const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.048), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const cross = 0.5 - 0.5 * Math.cos(Math.PI * w);
      data[i] = data[i] * cross + data[length - fadeSamples + i] * (1 - cross);
    }

    return buffer;
  }

  /**
   * 程序化生成 3.0s 手工棉质版画纸（Cotton Rag Paper）纤维摩擦噪波缓冲
   * - 融合布朗低频纸芯阻力与细微粉红纤维沙砾质感，绝无刺耳高频白噪
   */
  private createCottonPaperBuffer(ctx: AudioContext): AudioBuffer {
    const durationSec = 3.0;
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let seed = 19520829;
    let brown = 0;
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;

    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 4294967296) * 2 - 1;
      brown = (brown + 0.032 * white) / 1.032;

      p0 = 0.996 * p0 + white * 0.08;
      p1 = 0.945 * p1 + white * 0.24;
      p2 = 0.62 * p2 + white * 0.42;

      // 纤维间微弱沙沙颗粒调制
      const grainMod = 0.68 + 0.32 * Math.sin(i * 0.017 + brown * 8.0);
      data[i] = (brown * 1.35 + (p0 + p1 + p2) * 0.12) * grainMod;
    }

    const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.06), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const cross = 0.5 - 0.5 * Math.cos(Math.PI * w);
      data[i] = data[i] * cross + data[length - fadeSamples + i] * (1 - cross);
    }

    return buffer;
  }

  /**
   * 离屏物理建模合成 Karplus-Strong 泛音弦鸣库（10 音五声阶 + 微音程木质余韵）
   * - 音色介于古琴泛音、坂本龙一预置钢琴（Prepared Piano）与水滴拨弦之间
   */
  private synthesizeKarplusStrongBank(ctx: AudioContext): AudioBuffer[] {
    const sr = ctx.sampleRate;
    const bank: AudioBuffer[] = [];

    for (let nIdx = 0; nIdx < KARPLUS_SCALE_FREQS.length; nIdx++) {
      const freq = KARPLUS_SCALE_FREQS[nIdx];
      const pitchNorm = nIdx / (KARPLUS_SCALE_FREQS.length - 1);
      const durationSec = freq < 260 ? 2.35 : 1.75;
      const length = Math.max(256, Math.floor(sr * durationSec));
      const buffer = ctx.createBuffer(1, length, sr);
      const out = buffer.getChannelData(0);

      const exactPeriod = sr / freq;
      const D = Math.max(2, Math.floor(exactPeriod));
      const frac = exactPeriod - D;

      // 1. 激发脉冲：柔化粉红琴槌微噪 + 半正弦水滴瞬态（避免尖锐金属锯齿声）
      let seed = (20260801 + nIdx * 7919) >>> 0;
      let excLp = 0;
      for (let i = 0; i <= D + 1 && i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = (seed / 4294967296) * 2 - 1;
        excLp = excLp * 0.62 + white * 0.38;
        const mallet = Math.sin((Math.PI * i) / Math.max(D, 1));
        const overtoneDrop = 0.25 * Math.sin((Math.PI * 2 * i) / Math.max(D, 1));
        out[i] = (excLp * 0.56 + (mallet + overtoneDrop) * 0.44) * mallet;
      }

      // 2. 分数延迟线反馈滤波环路（一阶木质阻尼滤波 + 极缓慢高频吸收）
      const damp = lerp(0.46, 0.24, pitchNorm);
      const feedback = lerp(0.9968, 0.9942, pitchNorm);
      let prevSample = 0;

      for (let i = D + 1; i < length; i++) {
        const s0 = out[i - D];
        const s1 = out[i - D - 1];
        const delayed = s0 * (1 - frac) + s1 * frac;
        const filtered = (1 - damp) * delayed + damp * prevSample;
        prevSample = delayed;
        out[i] = filtered * feedback;
      }

      // 3. 轻度 DC 消除 + 古琴/钢琴木质共鸣箱温暖滤波 + 头尾抗爆音余弦窗
      let dcPrevIn = 0;
      let dcPrevOut = 0;
      let bodyLp = 0;
      let peak = 0.0001;
      for (let i = 0; i < length; i++) {
        const x = out[i];
        const dcFree = x - dcPrevIn + 0.995 * dcPrevOut;
        dcPrevIn = x;
        dcPrevOut = dcFree;
        // 温润高频包络衰减（保留拨弦瞬间泛音，尾韵渐趋纯正）
        const envPos = i / length;
        const warmthCoeff = lerp(0.18, 0.52, Math.min(envPos * 2.4, 1));
        bodyLp = bodyLp + warmthCoeff * (dcFree - bodyLp);
        const mixed = lerp(dcFree, bodyLp, 0.52);
        out[i] = mixed;
        const abs = Math.abs(mixed);
        if (abs > peak) peak = abs;
      }

      const normScale = 0.76 / peak;
      const fadeIn = Math.min(Math.floor(sr * 0.006), Math.floor(length / 8));
      const fadeOut = Math.min(Math.floor(sr * 0.09), Math.floor(length / 3));

      for (let i = 0; i < length; i++) {
        let w = 1;
        if (i < fadeIn) {
          w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn);
        } else if (i > length - fadeOut) {
          const tailPos = (length - i) / fadeOut;
          w = 0.5 - 0.5 * Math.cos(Math.PI * tailPos);
        }
        out[i] = out[i] * normScale * w;
      }

      bank.push(buffer);
    }

    return bank;
  }

  /**
   * 仅在用户手势回调内调用：惰性创建 Web Audio 节点图
   */
  private initGraph(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const trackNode = <T extends AudioNode>(node: T): T => {
      this.persistentNodes.push(node);
      return node;
    };
    const trackSource = <T extends OscillatorNode | AudioBufferSourceNode>(src: T): T => {
      this.persistentSources.push(src);
      this.persistentNodes.push(src);
      return src;
    };

    // 1. 主安全限幅防爆音保护（DynamicsCompressorNode）+ 主增益 + 绝对休止符真空鸭嘴总线
    const compressor = trackNode(ctx.createDynamicsCompressor());
    compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    compressor.knee.setValueAtTime(22, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.24, ctx.currentTime);
    compressor.connect(ctx.destination);

    const masterGain = trackNode(ctx.createGain());
    masterGain.gain.setValueAtTime(GAIN_FLOOR, ctx.currentTime);
    masterGain.connect(compressor);
    this.masterGain = masterGain;

    const caesuraDuckGain = trackNode(ctx.createGain());
    caesuraDuckGain.gain.setValueAtTime(1.0, ctx.currentTime);
    caesuraDuckGain.connect(masterGain);
    this.caesuraDuckGain = caesuraDuckGain;

    const sculpturalSumGain = trackNode(ctx.createGain());
    sculpturalSumGain.gain.setValueAtTime(1.0, ctx.currentTime);
    sculpturalSumGain.connect(caesuraDuckGain);
    this.sculpturalSumGain = sculpturalSumGain;

    // 2. 美术馆空灵立体声柔缓回声总线（零外部 IR 依赖）
    const delayBusIn = trackNode(ctx.createGain());
    delayBusIn.gain.setValueAtTime(1.0, ctx.currentTime);
    this.delayBusIn = delayBusIn;

    const delayL = trackNode(ctx.createDelay(1.2));
    delayL.delayTime.setValueAtTime(0.31, ctx.currentTime);
    const delayR = trackNode(ctx.createDelay(1.2));
    delayR.delayTime.setValueAtTime(0.47, ctx.currentTime);

    const fbFilterL = trackNode(ctx.createBiquadFilter());
    fbFilterL.type = 'lowpass';
    fbFilterL.frequency.setValueAtTime(1250, ctx.currentTime);

    const fbFilterR = trackNode(ctx.createBiquadFilter());
    fbFilterR.type = 'lowpass';
    fbFilterR.frequency.setValueAtTime(1150, ctx.currentTime);

    const fbGainL = trackNode(ctx.createGain());
    fbGainL.gain.setValueAtTime(0.28, ctx.currentTime);
    const fbGainR = trackNode(ctx.createGain());
    fbGainR.gain.setValueAtTime(0.26, ctx.currentTime);

    const panL = trackNode(this.createPanner(ctx, -0.52));
    const panR = trackNode(this.createPanner(ctx, 0.52));

    const delayWetGain = trackNode(ctx.createGain());
    delayWetGain.gain.setValueAtTime(0.28, ctx.currentTime);
    this.delayWetGain = delayWetGain;

    delayBusIn.connect(delayL);
    delayBusIn.connect(delayR);

    delayL.connect(fbFilterL);
    fbFilterL.connect(fbGainL);
    fbGainL.connect(delayR);
    fbFilterL.connect(panL);
    panL.connect(delayWetGain);

    delayR.connect(fbFilterR);
    fbFilterR.connect(fbGainR);
    fbGainR.connect(delayL);
    fbFilterR.connect(panR);
    panR.connect(delayWetGain);

    delayWetGain.connect(sculpturalSumGain);

    // 3. 底层双耳呼吸低频正弦滤波 Drone（坂本龙一式自然泛音温床）
    const droneFilter = trackNode(ctx.createBiquadFilter());
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(480, ctx.currentTime);
    droneFilter.Q.setValueAtTime(0.85, ctx.currentTime);
    this.droneFilter = droneFilter;

    const droneBusGain = trackNode(ctx.createGain());
    droneBusGain.gain.setValueAtTime(0.68, ctx.currentTime);
    this.droneBusGain = droneBusGain;

    const droneSend = trackNode(ctx.createGain());
    droneSend.gain.setValueAtTime(0.22, ctx.currentTime);

    droneFilter.connect(droneBusGain);
    droneBusGain.connect(sculpturalSumGain);
    droneBusGain.connect(droneSend);
    droneSend.connect(delayBusIn);

    // 极缓慢呼吸 LFO（~8.5 秒完整吐纳周期）
    const breathLfo = trackSource(ctx.createOscillator());
    breathLfo.type = 'sine';
    breathLfo.frequency.setValueAtTime(0.118, ctx.currentTime);

    const breathFilterDepth = trackNode(ctx.createGain());
    breathFilterDepth.gain.setValueAtTime(48, ctx.currentTime);
    breathLfo.connect(breathFilterDepth);
    breathFilterDepth.connect(droneFilter.frequency);

    const breathAmpDepth = trackNode(ctx.createGain());
    breathAmpDepth.gain.setValueAtTime(0.055, ctx.currentTime);
    breathLfo.connect(breathAmpDepth);
    breathAmpDepth.connect(droneBusGain.gain);
    breathLfo.start();

    const makeVoice = (
      freq: number,
      type: OscillatorType,
      pan: number,
      initialGain: number,
    ): { osc: OscillatorNode; gain: GainNode } => {
      const osc = trackSource(ctx.createOscillator());
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);

      const g = trackNode(ctx.createGain());
      g.gain.setValueAtTime(initialGain, ctx.currentTime);

      const panner = trackNode(this.createPanner(ctx, pan));
      osc.connect(g);
      g.connect(panner);
      panner.connect(droneFilter);
      osc.start();
      return { osc, gain: g };
    };

    const subGain = trackNode(ctx.createGain());
    subGain.gain.setValueAtTime(0.32, ctx.currentTime);
    subGain.connect(droneFilter);

    const subLeftOsc = trackSource(ctx.createOscillator());
    subLeftOsc.type = 'sine';
    subLeftOsc.frequency.setValueAtTime(73.42, ctx.currentTime);
    const subLeftPan = trackNode(this.createPanner(ctx, -0.36));
    subLeftOsc.connect(subLeftPan);
    subLeftPan.connect(subGain);
    subLeftOsc.start();

    const subRightOsc = trackSource(ctx.createOscillator());
    subRightOsc.type = 'sine';
    subRightOsc.frequency.setValueAtTime(75.2, ctx.currentTime);
    const subRightPan = trackNode(this.createPanner(ctx, 0.36));
    subRightOsc.connect(subRightPan);
    subRightPan.connect(subGain);
    subRightOsc.start();
    this.subRightOsc = subRightOsc;

    const fifth = makeVoice(110.0, 'sine', 0, 0.22);
    const minorShadow = makeVoice(174.61, 'sine', -0.22, 0.04);
    const pentSecond = makeVoice(164.81, 'sine', 0.24, 0.08);

    const highOvertonePannerNode = trackNode(this.createPanner(ctx, 0));
    this.highOvertonePanner =
      'pan' in highOvertonePannerNode ? (highOvertonePannerNode as StereoPannerNode) : null;
    highOvertonePannerNode.connect(droneFilter);

    const makeSpatialHighVoice = (
      freq: number,
      type: OscillatorType,
      initialGain: number,
    ): { osc: OscillatorNode; gain: GainNode } => {
      const osc = trackSource(ctx.createOscillator());
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      const g = trackNode(ctx.createGain());
      g.gain.setValueAtTime(initialGain, ctx.currentTime);
      osc.connect(g);
      g.connect(highOvertonePannerNode);
      osc.start();
      return { osc, gain: g };
    };

    const pentMajorThird = makeSpatialHighVoice(185.0, 'sine', 0.02);
    const pentSixth = makeSpatialHighVoice(246.94, 'sine', 0.01);
    const pentOctave = makeSpatialHighVoice(293.66, 'triangle', 0.005);

    this.voiceGains = {
      sub: subGain,
      fifth: fifth.gain,
      minorShadow: minorShadow.gain,
      pentSecond: pentSecond.gain,
      pentMajorThird: pentMajorThird.gain,
      pentSixth: pentSixth.gain,
      pentOctave: pentOctave.gain,
    };

    // 4. 离屏预合成 Karplus-Strong 物理建模泛音弦鸣库
    this.karplusBank = this.synthesizeKarplusStrongBank(ctx);

    // 5. Layer 2: 滚速耦合手工棉纸摩擦颗粒声总线（静态严格归零）
    const paperSrc = trackSource(ctx.createBufferSource());
    paperSrc.buffer = this.createCottonPaperBuffer(ctx);
    paperSrc.loop = true;

    const paperHighpass = trackNode(ctx.createBiquadFilter());
    paperHighpass.type = 'highpass';
    paperHighpass.frequency.setValueAtTime(240, ctx.currentTime);

    const paperBandpass = trackNode(ctx.createBiquadFilter());
    paperBandpass.type = 'bandpass';
    paperBandpass.frequency.setValueAtTime(520, ctx.currentTime);
    paperBandpass.Q.setValueAtTime(1.75, ctx.currentTime);

    const paperLowpass = trackNode(ctx.createBiquadFilter());
    paperLowpass.type = 'lowpass';
    paperLowpass.frequency.setValueAtTime(2200, ctx.currentTime);

    const paperGain = trackNode(ctx.createGain());
    paperGain.gain.setValueAtTime(GAIN_FLOOR, ctx.currentTime);

    const paperDelaySend = trackNode(ctx.createGain());
    paperDelaySend.gain.setValueAtTime(0.14, ctx.currentTime);

    paperSrc.connect(paperHighpass);
    paperHighpass.connect(paperBandpass);
    paperBandpass.connect(paperLowpass);
    paperLowpass.connect(paperGain);
    paperGain.connect(sculpturalSumGain);
    paperGain.connect(paperDelaySend);
    paperDelaySend.connect(delayBusIn);
    paperSrc.start();

    this.paperGrainNodes = {
      bandpass: paperBandpass,
      lowpass: paperLowpass,
      gain: paperGain,
    };

    // 6. 跨模态通道 A：低通滤波丝绸气流 + 水墨泛音颤动（静态零泄漏）
    const silkPannerNode = this.createPanner(ctx, 0);
    trackNode(silkPannerNode);
    const silkPanner =
      'pan' in silkPannerNode ? (silkPannerNode as StereoPannerNode) : null;
    const silkDelaySend = trackNode(ctx.createGain());
    silkDelaySend.gain.setValueAtTime(0.38, ctx.currentTime);
    silkPannerNode.connect(sculpturalSumGain);
    silkPannerNode.connect(silkDelaySend);
    silkDelaySend.connect(delayBusIn);

    const silkNoiseSrc = trackSource(ctx.createBufferSource());
    silkNoiseSrc.buffer = this.createSilkNoiseBuffer(ctx);
    silkNoiseSrc.loop = true;

    const silkAirFilter = trackNode(ctx.createBiquadFilter());
    silkAirFilter.type = 'lowpass';
    silkAirFilter.frequency.setValueAtTime(480, ctx.currentTime);
    silkAirFilter.Q.setValueAtTime(1.4, ctx.currentTime);

    const silkAirGain = trackNode(ctx.createGain());
    silkAirGain.gain.setValueAtTime(GAIN_FLOOR, ctx.currentTime);

    silkNoiseSrc.connect(silkAirFilter);
    silkAirFilter.connect(silkAirGain);
    silkAirGain.connect(silkPannerNode);
    silkNoiseSrc.start();

    const harmOscA = trackSource(ctx.createOscillator());
    harmOscA.type = 'sine';
    harmOscA.frequency.setValueAtTime(587.33, ctx.currentTime);
    const harmOscAGain = trackNode(ctx.createGain());
    harmOscAGain.gain.setValueAtTime(0.62, ctx.currentTime);

    const harmOscB = trackSource(ctx.createOscillator());
    harmOscB.type = 'sine';
    harmOscB.frequency.setValueAtTime(880.0, ctx.currentTime);
    const harmOscBGain = trackNode(ctx.createGain());
    harmOscBGain.gain.setValueAtTime(0.38, ctx.currentTime);

    const harmTremoloStage = trackNode(ctx.createGain());
    harmTremoloStage.gain.setValueAtTime(0.84, ctx.currentTime);

    const tremoloLfo = trackSource(ctx.createOscillator());
    tremoloLfo.type = 'sine';
    tremoloLfo.frequency.setValueAtTime(5.6, ctx.currentTime);
    const tremoloDepth = trackNode(ctx.createGain());
    tremoloDepth.gain.setValueAtTime(0.22, ctx.currentTime);
    tremoloLfo.connect(tremoloDepth);
    tremoloDepth.connect(harmTremoloStage.gain);

    const harmFilter = trackNode(ctx.createBiquadFilter());
    harmFilter.type = 'lowpass';
    harmFilter.frequency.setValueAtTime(1280, ctx.currentTime);
    harmFilter.Q.setValueAtTime(0.85, ctx.currentTime);

    const harmGain = trackNode(ctx.createGain());
    harmGain.gain.setValueAtTime(GAIN_FLOOR, ctx.currentTime);

    harmOscA.connect(harmOscAGain);
    harmOscB.connect(harmOscBGain);
    harmOscAGain.connect(harmTremoloStage);
    harmOscBGain.connect(harmTremoloStage);
    harmTremoloStage.connect(harmFilter);
    harmFilter.connect(harmGain);
    harmGain.connect(silkPannerNode);

    harmOscA.start();
    harmOscB.start();
    tremoloLfo.start();

    this.silkNodes = {
      airFilter: silkAirFilter,
      airGain: silkAirGain,
      harmOscA,
      harmOscB,
      harmFilter,
      harmGain,
      tremoloLfo,
      panner: silkPanner,
    };

    // 7. 跨模态通道 B：幕间手绘单线 SVG 随 ScrollTrigger 生长的极微弱频率滑音呼吸
    const inkMainOsc = trackSource(ctx.createOscillator());
    inkMainOsc.type = 'sine';
    inkMainOsc.frequency.setValueAtTime(293.66, ctx.currentTime);

    const inkOverOsc = trackSource(ctx.createOscillator());
    inkOverOsc.type = 'triangle';
    inkOverOsc.frequency.setValueAtTime(440.0, ctx.currentTime);
    const inkOverGain = trackNode(ctx.createGain());
    inkOverGain.gain.setValueAtTime(0.22, ctx.currentTime);

    const inkFilter = trackNode(ctx.createBiquadFilter());
    inkFilter.type = 'lowpass';
    inkFilter.frequency.setValueAtTime(760, ctx.currentTime);
    inkFilter.Q.setValueAtTime(1.1, ctx.currentTime);

    const inkGain = trackNode(ctx.createGain());
    inkGain.gain.setValueAtTime(GAIN_FLOOR, ctx.currentTime);

    const inkPannerNode = this.createPanner(ctx, 0);
    trackNode(inkPannerNode);
    const inkPanner =
      'pan' in inkPannerNode ? (inkPannerNode as StereoPannerNode) : null;
    const inkDelaySend = trackNode(ctx.createGain());
    inkDelaySend.gain.setValueAtTime(0.48, ctx.currentTime);

    inkMainOsc.connect(inkFilter);
    inkOverOsc.connect(inkOverGain);
    inkOverGain.connect(inkFilter);
    inkFilter.connect(inkGain);
    inkGain.connect(inkPannerNode);
    inkPannerNode.connect(sculpturalSumGain);
    inkPannerNode.connect(inkDelaySend);
    inkDelaySend.connect(delayBusIn);

    inkMainOsc.start();
    inkOverOsc.start();

    this.inkBreathNodes = {
      mainOsc: inkMainOsc,
      overOsc: inkOverOsc,
      filter: inkFilter,
      gain: inkGain,
      panner: inkPanner,
    };

    this.applyTensionToGraph(this.currentTension, true);
    this.publishDebug(true);
    return true;
  }

  private createPanner(ctx: AudioContext, pan: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(clamp(pan, -1, 1), ctx.currentTime);
      return p;
    }
    const fallback = ctx.createGain();
    fallback.gain.setValueAtTime(1, ctx.currentTime);
    return fallback;
  }

  /**
   * 由 [ SOUND · AWAKE ] 点击同步触发：解锁并指数淡入生成式声景
   */
  public enable(initialTension?: number): boolean {
    if (typeof initialTension === 'number') {
      this.currentTension = clamp(initialTension, 0, 1);
    }

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    const ok = this.initGraph();
    if (!ok || !this.ctx || !this.masterGain) {
      return false;
    }

    this.enabled = true;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => this.publishDebug(true));
    }

    const now = this.ctx.currentTime;
    const targetGain = this.isHidden ? GAIN_FLOOR : 0.21;
    safeExponentialRamp(this.masterGain.gain, targetGain, now + 0.55, now);

    if (this.caesuraDuckGain) {
      safeExponentialRamp(this.caesuraDuckGain.gain, 1.0, now + 0.18, now);
    }

    this.applyTensionToGraph(this.currentTension, false);
    this.publishDebug(true);
    return true;
  }

  /**
   * 由 [ SOUND · SILENT ] 点击触发：无咔嗒声指数淡出后挂起 AudioContext
   */
  public disable(): void {
    this.enabled = false;
    this.silkAirEnv = 0;
    this.silkHarmEnv = 0;
    this.inkBreathEnv = 0;
    this.paperGrainEnv = 0;

    if (!this.ctx || !this.masterGain) {
      this.publishDebug(true);
      return;
    }

    const now = this.ctx.currentTime;
    safeExponentialRamp(this.masterGain.gain, GAIN_FLOOR, now + 0.22, now);

    if (this.paperGrainNodes) {
      safeExponentialRamp(this.paperGrainNodes.gain.gain, GAIN_FLOOR, now + 0.08, now);
    }
    if (this.silkNodes) {
      safeExponentialRamp(this.silkNodes.airGain.gain, GAIN_FLOOR, now + 0.08, now);
      safeExponentialRamp(this.silkNodes.harmGain.gain, GAIN_FLOOR, now + 0.08, now);
    }
    if (this.inkBreathNodes) {
      safeExponentialRamp(this.inkBreathNodes.gain.gain, GAIN_FLOOR, now + 0.08, now);
    }

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
    }
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      if (!this.enabled && this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().then(() => this.publishDebug(true));
      }
    }, 340);

    this.publishDebug(true);
  }

  /**
   * 组件卸载完整清理：停止全部常驻振子与噪声源、清空定时器并关闭 AudioContext，零内存与节点泄漏
   */
  public dispose(): void {
    this.enabled = false;
    this.clearAllTimers();
    this.silkAirEnv = 0;
    this.silkHarmEnv = 0;
    this.inkBreathEnv = 0;
    this.paperGrainEnv = 0;
    this.activeChimes = 0;
    this.karplusBank = [];

    for (let i = 0; i < this.persistentSources.length; i++) {
      try {
        this.persistentSources[i].stop();
      } catch {
        // 源节点已停止时静默忽略
      }
    }
    this.persistentSources = [];

    for (let i = 0; i < this.persistentNodes.length; i++) {
      try {
        this.persistentNodes[i].disconnect();
      } catch {
        // 节点已断开时静默忽略
      }
    }
    this.persistentNodes = [];

    const ctxToClose = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.caesuraDuckGain = null;
    this.sculpturalSumGain = null;
    this.droneBusGain = null;
    this.droneFilter = null;
    this.delayBusIn = null;
    this.delayWetGain = null;
    this.subRightOsc = null;
    this.voiceGains = null;
    this.highOvertonePanner = null;
    this.paperGrainNodes = null;
    this.silkNodes = null;
    this.inkBreathNodes = null;

    if (ctxToClose && ctxToClose.state !== 'closed') {
      void ctxToClose.close().catch(() => undefined);
    }

    this.publishDebug(true);
  }

  public setPageHidden(hidden: boolean): void {
    this.isHidden = hidden;
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    safeExponentialRamp(this.masterGain.gain, hidden ? GAIN_FLOOR : 0.21, now + 0.24, now);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Layer 3 切换：“本体剖面视界”激活时，温暖和声经低通滤波退居幕后，开启 Alva Noto 精密微脉冲
   */
  public setNoumenalMode(active: boolean): void {
    const changed = this.noumenalMode !== active;
    this.noumenalMode = active;
    if (active) {
      this.lastNoumenalPulseMs = 0;
    }

    if (changed && this.enabled && !this.isHidden && this.ctx && this.ctx.state === 'running') {
      this.applyTensionToGraph(this.currentTension, false);
      if (active) {
        this.spawnNoumenalScanSweep(this.ctx);
      }
    }

    this.publishDebug(true);
  }

  private spawnNoumenalScanSweep(ctx: AudioContext): void {
    if (!this.sculpturalSumGain) return;
    const now = ctx.currentTime;

    // 匹配 0.45s 自左向右光学扫描线的精准极简正弦数据扫频
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2200, now);
    osc.frequency.exponentialRampToValueAtTime(5200, now + 0.42);

    const g = ctx.createGain();
    g.gain.setValueAtTime(GAIN_FLOOR, now);
    g.gain.exponentialRampToValueAtTime(0.011, now + 0.04);
    g.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + 0.44);

    const panner = this.createPanner(ctx, -0.75);
    if ('pan' in panner) {
      (panner as StereoPannerNode).pan.linearRampToValueAtTime(0.75, now + 0.44);
    }

    osc.connect(g);
    g.connect(panner);
    panner.connect(this.sculpturalSumGain);

    osc.start(now);
    osc.stop(now + 0.46);
    osc.onended = () => {
      g.disconnect();
      panner.disconnect();
    };
  }

  /**
   * Layer 3 实时调度：在本体剖面视界中触发微秒级高频正弦点击与极低频 Sub-bass 正弦扫描脉冲
   */
  public stepNoumenalMicroPulses(
    _dtSec: number,
    tension: number,
    visitorEntropy: number,
    kinematicJerk: number,
  ): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.noumenalMode ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const perfNow = performance.now();
    const intervalMs = lerp(280, 125, clamp(tension * 0.5 + visitorEntropy * 0.5, 0, 1));
    if (this.lastNoumenalPulseMs > 0 && perfNow - this.lastNoumenalPulseMs < intervalMs) {
      return;
    }
    this.lastNoumenalPulseMs = perfNow;
    this.noumenalStepCount += 1;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const stepIdx = this.noumenalStepCount;

    // 1. 极精微高频微点击脉冲（3.8kHz ~ 7.6kHz，3.6ms 高斯窗）
    const hiFreq = ALVA_NOTO_FREQS[(stepIdx + Math.floor(tension * 4)) % ALVA_NOTO_FREQS.length];
    const panSide = stepIdx % 2 === 0 ? -0.58 : 0.58;
    this.spawnMicroClick(ctx, now, hiFreq, panSide, 0.016);

    // 2. 每 4 拍或三阶 Jerk 突变时触发极低频 Sub-bass Sine Click（68Hz -> 38Hz，44ms）
    if (stepIdx % 4 === 0 || kinematicJerk > 0.28) {
      this.spawnSubBassClick(ctx, now, kinematicJerk > 0.28 ? 0.046 : 0.036);
    }

    this.noumenalPulsesPlayed += 1;
    this.publishDebug(false);
  }

  private spawnMicroClick(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    pan: number,
    peakGain: number,
  ): void {
    if (!this.sculpturalSumGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    const g = ctx.createGain();
    g.gain.setValueAtTime(GAIN_FLOOR, startTime);
    g.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.0009);
    g.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + 0.0042);

    const panner = this.createPanner(ctx, pan);
    osc.connect(g);
    g.connect(panner);
    panner.connect(this.sculpturalSumGain);

    osc.start(startTime);
    osc.stop(startTime + 0.006);
    osc.onended = () => {
      g.disconnect();
      panner.disconnect();
    };
  }

  private spawnSubBassClick(ctx: AudioContext, startTime: number, peakGain: number): void {
    if (!this.sculpturalSumGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, startTime);
    osc.frequency.exponentialRampToValueAtTime(38, startTime + 0.042);

    const g = ctx.createGain();
    g.gain.setValueAtTime(GAIN_FLOOR, startTime);
    g.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.003);
    g.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + 0.048);

    osc.connect(g);
    g.connect(this.sculpturalSumGain);

    osc.start(startTime);
    osc.stop(startTime + 0.055);
    osc.onended = () => {
      g.disconnect();
    };
  }

  /**
   * Layer 4: 绝对休止符（The Dramatic Caesura）
   * 在长按破茧临界前夕最后 0.15s 或深渊向炽烈瞬态跃迁刹那，执行 0.45s 陡峭静音抽真空，随后让宏阔和弦如潮水涌入
   */
  public triggerDramaticCaesura(reason: 'pre-breach' | 'pole-leap'): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.caesuraDuckGain ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const perfNow = performance.now();
    if (perfNow - this.lastCaesuraPerfMs < 1700) {
      return;
    }
    this.lastCaesuraPerfMs = perfNow;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const param = this.caesuraDuckGain.gain;

    // 0.045s 陡峭抽真空至静音底噪 -> 屏住 0.40s 绝对真空 -> 0.45s~0.78s 宏阔释怀涌入
    param.cancelScheduledValues(now);
    param.setValueAtTime(Math.max(param.value, GAIN_FLOOR), now);
    param.exponentialRampToValueAtTime(GAIN_FLOOR, now + 0.045);
    param.setValueAtTime(GAIN_FLOOR, now + 0.43);
    param.exponentialRampToValueAtTime(1.0, now + 0.78);

    this.caesuraActiveUntilSec = now + 0.45;
    this.totalCaesurasPlayed += 1;

    if (reason === 'pole-leap') {
      // 从深渊瞬间跃迁至炽烈时，于 0.45s 真空末梢引爆温暖五声和弦
      this.scheduleTimer(() => {
        this.playThresholdBreachSweep(true);
      }, 420);
    }

    this.publishDebug(true);
  }

  /**
   * Layer 1: 触发 Karplus-Strong 物理建模泛音弦鸣（介于古琴泛音、预置钢琴与水滴拨弦之间）
   */
  public playKarplusPluck(options: KarplusPluckOptions = {}): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn ||
      this.karplusBank.length === 0 ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const perfNow = performance.now();
    if (perfNow - this.lastPluckPerfMs < 42 || this.activeChimes >= 8) {
      return;
    }
    this.lastPluckPerfMs = perfNow;

    const ctx = this.ctx;
    const startTime = ctx.currentTime + Math.max(0, options.delayOffsetSec ?? 0);
    const intensity = clamp(options.intensity ?? 0.62, 0.18, 1.0);
    const mass = options.mass ?? 3.0;
    const pole = options.pole;

    let bufIdx: number;
    if (typeof options.pitchNorm === 'number') {
      bufIdx = Math.min(
        this.karplusBank.length - 1,
        Math.max(0, Math.floor(clamp(options.pitchNorm, 0, 0.999) * this.karplusBank.length)),
      );
    } else if (pole === 'abyss' || mass > 4.6) {
      bufIdx = Math.floor(Math.random() * 4); // D3–E4 沉稳木质低弦
    } else if (pole === 'bloom' || mass < 2.2) {
      bufIdx = 5 + Math.floor(Math.random() * 5); // A4–F#5 晶莹高音泛音
    } else {
      bufIdx = 2 + Math.floor(Math.random() * 6); // D4–E5 温润中音域
    }

    const buffer = this.karplusBank[bufIdx];
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    // 微音程有机微偏（Sakamoto 预置钢琴式自然温度）
    const organicCents =
      options.detuneCents ?? (this.totalPlucksPlayed % 3 === 0 ? 5.5 : -4.2);
    src.detune.setValueAtTime(organicCents, startTime);

    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    const baseCutoff = pole === 'abyss' ? 1280 : pole === 'bloom' ? 3600 : 2450;
    toneFilter.frequency.setValueAtTime(
      lerp(baseCutoff * 0.72, baseCutoff * 1.15, intensity),
      startTime,
    );
    toneFilter.Q.setValueAtTime(0.68, startTime);

    const envGain = ctx.createGain();
    const peakGain = lerp(0.032, 0.088, intensity) * (this.noumenalMode ? 0.52 : 1.0);
    const decaySec = Math.min(buffer.duration - 0.04, lerp(1.05, 1.95, intensity));

    envGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    envGain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.008);
    envGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec);

    const panValue = (clamp(options.normalizedX ?? 0.5, 0, 1) - 0.5) * 1.32;
    const panner = this.createPanner(ctx, panValue);
    const delaySend = ctx.createGain();
    delaySend.gain.setValueAtTime(pole === 'bloom' ? 0.46 : 0.34, startTime);

    src.connect(toneFilter);
    toneFilter.connect(envGain);
    envGain.connect(panner);
    panner.connect(this.sculpturalSumGain);
    panner.connect(delaySend);
    delaySend.connect(this.delayBusIn);

    this.activeChimes += 1;
    this.totalPlucksPlayed += 1;

    src.start(startTime);
    src.stop(startTime + decaySec + 0.05);
    src.onended = () => {
      this.activeChimes = Math.max(0, this.activeChimes - 1);
      toneFilter.disconnect();
      envGain.disconnect();
      panner.disconnect();
      delaySend.disconnect();
      this.publishDebug(false);
    };

    this.publishDebug(false);
  }

  /**
   * 每帧将全局 tension (0~1)、滚速 scrollVelocity 与幕间过渡静默 interActCalm
   * 平滑映射至双耳基频、低通滤波、手工棉纸摩擦颗粒声与和声色彩
   */
  public updateTension(
    rawTension: number,
    holdCharge = 0,
    scrollVelocity = 0,
    interActCalm = 0,
    actIndex = 0,
  ): void {
    const t = clamp(rawTension, 0, 1);
    this.currentTension = t;
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;

    const clampedScroll = clamp(scrollVelocity, -1, 1);
    this.applyTensionToGraph(
      t,
      false,
      holdCharge,
      clampedScroll,
      clamp(interActCalm, 0, 1),
      actIndex,
    );
    this.updatePaperGrain(clampedScroll, t);
  }

  /**
   * Layer 2 实时驱动：Lenis 滚动加速度与速率耦合手工棉纸摩擦颗粒声，停滚瞬间归零
   */
  private updatePaperGrain(scrollVelocity: number, tension: number): void {
    if (!this.ctx || !this.paperGrainNodes || this.isHidden) return;
    const nowMs = performance.now();
    const dt =
      this.lastScrollSampleMs > 0
        ? clamp((nowMs - this.lastScrollSampleMs) / 1000, 0.004, 0.05)
        : 0.016;
    this.lastScrollSampleMs = nowMs;

    const velMag = Math.abs(scrollVelocity);
    const accel = Math.abs(velMag - this.prevScrollVelMag) / dt;
    this.prevScrollVelMag = velMag;

    const drive = clamp(velMag * 0.78 + Math.min(accel * 0.085, 0.36), 0, 1);
    const now = this.ctx.currentTime;
    const prevEnv = this.paperGrainEnv;

    if (drive > 0.014) {
      const attack = 1 - Math.exp(-18.0 * dt);
      this.paperGrainEnv += (drive - this.paperGrainEnv) * attack;

      const centerFreq = lerp(420, 1340, this.paperGrainEnv) + tension * 160;
      const targetGain =
        GAIN_FLOOR +
        Math.pow(this.paperGrainEnv, 1.15) * (this.noumenalMode ? 0.022 : 0.044);

      this.paperGrainNodes.bandpass.frequency.setTargetAtTime(centerFreq, now, 0.045);
      this.paperGrainNodes.lowpass.frequency.setTargetAtTime(
        lerp(1450, 2650, this.paperGrainEnv),
        now,
        0.05,
      );
      this.paperGrainNodes.gain.gain.setTargetAtTime(targetGain, now, 0.032);
      if (prevEnv === 0 && this.paperGrainEnv > 0.005) {
        this.publishDebug(true);
      }
    } else {
      // 滚动停止则瞬间平顺收束归零，绝不残留沙沙底噪
      if (this.paperGrainEnv > 0) {
        this.paperGrainEnv *= Math.exp(-26.0 * dt);
        if (this.paperGrainEnv < 0.005) {
          this.paperGrainEnv = 0;
          this.publishDebug(true);
        }
      }
      this.paperGrainNodes.gain.gain.setTargetAtTime(GAIN_FLOOR, now, 0.022);
    }
  }

  /**
   * 跨模态速度与水墨扰动耦合（丝绸气流 + 幕间手绘单线呼吸）
   */
  public updateMotionAndLiquid(
    pointerSpeed: number,
    liquidEnergy: number,
    focusX: number,
    dtSec: number,
    lastPointerMoveMs = 0,
    holdCharge = 0,
    holdOriginX = 0.5,
  ): void {
    if (!this.enabled || this.isHidden || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const dt = clamp(dtSec, 0.004, 0.05);
    const now = this.ctx.currentTime;
    const perfNow = performance.now();

    if (this.highOvertonePanner) {
      const activeX = holdCharge > 0.02 ? holdOriginX : focusX;
      const spatialPan = clamp((clamp(activeX, 0, 1) - 0.5) * 1.15, -0.68, 0.68);
      this.highOvertonePanner.pan.setTargetAtTime(spatialPan, now, 0.14);
    }

    if (this.silkNodes) {
      const velExcite = smoothstep(0.18, 2.0, pointerSpeed);
      const liqExcite = smoothstep(0.025, 0.7, liquidEnergy);
      const chargeExcite = clamp(holdCharge, 0, 1);

      if (lastPointerMoveMs > this.silkLastActiveMs || chargeExcite > 0.02) {
        this.silkLastActiveMs = Math.max(
          this.silkLastActiveMs,
          lastPointerMoveMs,
          chargeExcite > 0.02 ? perfNow : 0,
        );
        this.silkZeroElapsedMs = 0;
      }

      const silentMs =
        this.silkLastActiveMs > 0 ? Math.max(0, perfNow - this.silkLastActiveMs) : 9999;
      const pointerMoving =
        chargeExcite > 0.02 || (silentMs < 95 && (pointerSpeed > 0.12 || liquidEnergy > 0.03));

      const motionWindow = pointerMoving
        ? 1
        : clamp(1 - (silentMs - 70) / 610, 0, 1);

      const targetAir =
        clamp(
          velExcite * 0.52 + liqExcite * 0.85 + velExcite * liqExcite * 0.42 + chargeExcite * 0.78,
          0,
          1,
        ) * motionWindow;
      const targetHarm =
        clamp(
          liqExcite * 0.94 +
            velExcite * 0.26 * smoothstep(0.35, 1.8, pointerSpeed) +
            chargeExcite * 0.88,
          0,
          1,
        ) * motionWindow;

      const wasActive = this.silkAirEnv > 0.003 || this.silkHarmEnv > 0.003;
      const isExcited = pointerMoving && (targetAir > 0.02 || targetHarm > 0.02);

      if (isExcited) {
        const attack = 1 - Math.exp(-16.0 * dt);
        this.silkAirEnv += (targetAir - this.silkAirEnv) * attack;
        this.silkHarmEnv += (targetHarm - this.silkHarmEnv) * attack;
      } else {
        if (silentMs >= SILK_ZERO_HARD_LIMIT_MS - 40 || motionWindow <= 0.001) {
          this.silkAirEnv = 0;
          this.silkHarmEnv = 0;
          if (wasActive) {
            this.silkZeroElapsedMs = Math.min(Math.round(silentMs), SILK_ZERO_HARD_LIMIT_MS);
          }
        } else {
          const release = Math.exp(-8.4 * dt);
          this.silkAirEnv = Math.min(this.silkAirEnv * release, targetAir);
          this.silkHarmEnv = Math.min(this.silkHarmEnv * release, targetHarm);
          if (this.silkAirEnv < 0.003) this.silkAirEnv = 0;
          if (this.silkHarmEnv < 0.003) this.silkHarmEnv = 0;
          if (wasActive && this.silkAirEnv === 0 && this.silkHarmEnv === 0) {
            this.silkZeroElapsedMs = Math.min(Math.round(silentMs), SILK_ZERO_HARD_LIMIT_MS);
          }
        }
      }

      const noumenalAtten = this.noumenalMode ? 0.32 : 1.0;
      const airGainTarget =
        this.silkAirEnv > 0 ? GAIN_FLOOR + this.silkAirEnv * 0.026 * noumenalAtten : GAIN_FLOOR;
      const harmGainTarget =
        this.silkHarmEnv > 0 ? GAIN_FLOOR + this.silkHarmEnv * 0.0145 * noumenalAtten : GAIN_FLOOR;
      const gainTc = isExcited ? 0.045 : 0.085;

      this.silkNodes.airGain.gain.setTargetAtTime(airGainTarget, now, gainTc);
      this.silkNodes.harmGain.gain.setTargetAtTime(harmGainTarget, now, gainTc);

      const airCutoff = lerp(
        340,
        1260,
        clamp(this.silkAirEnv * 0.65 + this.currentTension * 0.45, 0, 1),
      );
      this.silkNodes.airFilter.frequency.setTargetAtTime(airCutoff, now, 0.09);

      const harmCutoff = lerp(880, 1480, this.currentTension);
      this.silkNodes.harmFilter.frequency.setTargetAtTime(harmCutoff, now, 0.12);

      const chargePitchGlide = chargeExcite > 0.02 ? lerp(220.0, 440.0, chargeExcite) : 587.33;
      this.silkNodes.harmOscA.frequency.setTargetAtTime(chargePitchGlide, now, 0.08);
      const secondHarmFreq =
        chargeExcite > 0.02
          ? lerp(329.63, 659.25, chargeExcite)
          : this.currentTension > 0.56
            ? 987.77
            : 880.0;
      this.silkNodes.harmOscB.frequency.setTargetAtTime(secondHarmFreq, now, 0.16);

      const tremoloRate = lerp(4.8, 7.6, clamp(this.silkHarmEnv + chargeExcite * 0.35, 0, 1));
      this.silkNodes.tremoloLfo.frequency.setTargetAtTime(tremoloRate, now, 0.12);

      if (this.silkNodes.panner) {
        const panX = chargeExcite > 0.02 ? holdOriginX : focusX;
        this.silkNodes.panner.pan.setTargetAtTime((clamp(panX, 0, 1) - 0.5) * 0.82, now, 0.09);
      }

      if (wasActive && this.silkAirEnv === 0 && this.silkHarmEnv === 0) {
        this.publishDebug(true);
      }
    }

    if (this.inkBreathNodes && this.inkBreathEnv > 0) {
      this.inkBreathEnv *= Math.exp(-8.6 * dt);
      if (this.inkBreathEnv < 0.003) {
        this.inkBreathEnv = 0;
      }
      const inkGainTarget =
        this.inkBreathEnv > 0 ? GAIN_FLOOR + this.inkBreathEnv * 0.0135 : GAIN_FLOOR;
      this.inkBreathNodes.gain.gain.setTargetAtTime(inkGainTarget, now, 0.08);
    }

    this.publishDebug(false);
  }

  public pulseInkGrowthBreath(
    variant: InkBreathVariant,
    progress: number,
    deltaProgress: number,
  ): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.inkBreathNodes ||
      this.ctx.state !== 'running'
    ) {
      return;
    }

    const absDelta = Math.abs(deltaProgress);
    if (absDelta < 0.0007) return;

    const p = clamp(progress, 0, 1);
    const dir = deltaProgress >= 0 ? 1 : -1;
    const now = this.ctx.currentTime;

    let baseFreq: number;
    let overRatio: number;
    let pan: number;

    if (variant === 'cloud-light') {
      baseFreq = lerp(293.66, 440.0, p);
      overRatio = 1.5;
      pan = lerp(-0.22, 0.08, p);
    } else if (variant === 'wutong-bird') {
      baseFreq = p < 0.5 ? lerp(329.63, 493.88, p * 2) : lerp(493.88, 587.33, (p - 0.5) * 2);
      overRatio = 1.5;
      pan = lerp(-0.18, 0.28, p);
    } else {
      baseFreq = lerp(220.0, 369.99, p);
      overRatio = 2.0;
      pan = Math.sin(p * Math.PI * 2) * 0.16;
    }

    const glideFreq = Math.max(140, baseFreq + dir * 4.2);
    const impulse = clamp(absDelta * 22, 0.22, 1.0);
    this.inkBreathEnv = Math.max(this.inkBreathEnv, impulse);
    this.lastInkVariant = variant;

    this.inkBreathNodes.mainOsc.frequency.setTargetAtTime(glideFreq, now, 0.14);
    this.inkBreathNodes.overOsc.frequency.setTargetAtTime(glideFreq * overRatio, now, 0.14);
    this.inkBreathNodes.filter.frequency.setTargetAtTime(
      lerp(560, 1080, clamp(p * 0.7 + this.currentTension * 0.3, 0, 1)),
      now,
      0.14,
    );
    this.inkBreathNodes.gain.gain.setTargetAtTime(
      GAIN_FLOOR + this.inkBreathEnv * 0.0135,
      now,
      0.075,
    );
    if (this.inkBreathNodes.panner) {
      this.inkBreathNodes.panner.pan.setTargetAtTime(pan, now, 0.16);
    }

    const perfNow = performance.now();
    if (perfNow - this.lastInkPulseCountMs >= 160) {
      this.lastInkPulseCountMs = perfNow;
      this.inkBreathPulses += 1;
      this.publishDebug(true);
    }
  }

  private applyTensionToGraph(
    t: number,
    immediate: boolean,
    holdCharge = 0,
    scrollVelocity = 0,
    interActCalm = 0,
    actIndex = 0,
  ): void {
    if (!this.ctx || !this.voiceGains || !this.droneFilter || !this.subRightOsc) return;
    const now = this.ctx.currentTime;
    const tc = immediate ? 0.01 : 0.22;

    const scrollMag = Math.min(Math.abs(scrollVelocity), 1);

    const binauralOffset =
      lerp(1.4, 3.2, t) * lerp(1, 0.88, interActCalm) + scrollVelocity * 0.16;
    this.subRightOsc.frequency.setTargetAtTime(73.42 + binauralOffset, now, tc);

    const baseCutoff =
      t < 0.42
        ? lerp(215, 490, t / 0.42)
        : lerp(490, 1160, (t - 0.42) / 0.58);
    const corridorAtten = lerp(1, 0.84, interActCalm);
    const scrollAirBoost = scrollMag * 72 * (1 - interActCalm * 0.55);
    const actWarmthShift = actIndex === 3 ? 28 : actIndex === 1 ? -18 : 0;

    let cutoff = Math.max(
      170,
      (baseCutoff + scrollAirBoost + actWarmthShift) * (1 - holdCharge * 0.22) * corridorAtten,
    );

    // Alva Noto 剖面视界：温暖泛音经低通压暗至 175Hz 退居幕后
    if (this.noumenalMode) {
      cutoff = Math.min(cutoff * 0.28, 178);
    }

    this.droneFilter.frequency.setTargetAtTime(cutoff, now, tc);
    this.droneFilter.Q.setTargetAtTime(
      this.noumenalMode
        ? 0.72
        : lerp(0.85, 1.35, t) + holdCharge * 1.4 - interActCalm * 0.18,
      now,
      tc,
    );

    if (this.droneBusGain) {
      this.droneBusGain.gain.setTargetAtTime(this.noumenalMode ? 0.24 : 0.68, now, tc);
    }

    const abyssWeight = 1 - smoothstep(0.18, 0.52, t);
    const liminalSecond = smoothstep(0.18, 0.5, t) * lerp(0.11, 0.14, t);
    const bloomThird = smoothstep(0.42, 0.88, t);
    const bloomSixth = smoothstep(0.55, 0.96, t);
    const bloomOct = smoothstep(0.64, 1.0, t);

    this.voiceGains.sub.gain.setTargetAtTime(lerp(0.35, 0.26, t), now, tc);
    this.voiceGains.fifth.gain.setTargetAtTime(lerp(0.24, 0.19, t), now, tc);
    this.voiceGains.minorShadow.gain.setTargetAtTime(abyssWeight * 0.145, now, tc);
    this.voiceGains.pentSecond.gain.setTargetAtTime(liminalSecond, now, tc);
    this.voiceGains.pentMajorThird.gain.setTargetAtTime(bloomThird * 0.135, now, tc);
    this.voiceGains.pentSixth.gain.setTargetAtTime(bloomSixth * 0.088, now, tc);
    this.voiceGains.pentOctave.gain.setTargetAtTime(
      bloomOct * 0.042 * lerp(1, 0.72, interActCalm),
      now,
      tc,
    );

    if (this.delayWetGain) {
      const wet = this.noumenalMode
        ? 0.11
        : clamp(lerp(0.18, 0.36, t) + interActCalm * 0.065 + scrollMag * 0.02, 0.14, 0.46);
      this.delayWetGain.gain.setTargetAtTime(wet, now, tc);
    }
  }

  private spawnAbyssBowlVoice(
    ctx: AudioContext,
    startTime: number,
    intensity: number,
    panValue: number,
  ): void {
    if (!this.sculpturalSumGain || !this.delayBusIn) return;
    const freq = ABYSS_BOWL_SCALE[Math.floor(Math.random() * ABYSS_BOWL_SCALE.length)];
    const peakGain = lerp(0.022, 0.052, intensity);
    const decaySec = lerp(1.45, 2.25, intensity);

    const bowlFilter = ctx.createBiquadFilter();
    bowlFilter.type = 'lowpass';
    bowlFilter.frequency.setValueAtTime(lerp(420, 680, this.currentTension), startTime);
    bowlFilter.Q.setValueAtTime(1.25, startTime);

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    envGain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.026);
    envGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec);

    const mainOsc = ctx.createOscillator();
    mainOsc.type = 'sine';
    mainOsc.frequency.setValueAtTime(freq * 1.012, startTime);
    mainOsc.frequency.exponentialRampToValueAtTime(freq, startTime + 0.045);

    const beatOsc = ctx.createOscillator();
    beatOsc.type = 'sine';
    beatOsc.frequency.setValueAtTime(freq + 1.8, startTime);
    const beatGain = ctx.createGain();
    beatGain.gain.setValueAtTime(0.38, startTime);

    const partialOsc = ctx.createOscillator();
    partialOsc.type = 'sine';
    partialOsc.frequency.setValueAtTime(freq * 2.71, startTime);
    const partialGain = ctx.createGain();
    partialGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    partialGain.gain.exponentialRampToValueAtTime(Math.max(peakGain * 0.2, 0.002), startTime + 0.02);
    partialGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec * 0.42);

    const panner = this.createPanner(ctx, panValue);
    const sendDelay = ctx.createGain();
    sendDelay.gain.setValueAtTime(0.36, startTime);

    mainOsc.connect(envGain);
    beatOsc.connect(beatGain);
    beatGain.connect(envGain);
    envGain.connect(bowlFilter);
    partialOsc.connect(partialGain);
    partialGain.connect(bowlFilter);

    bowlFilter.connect(panner);
    panner.connect(this.sculpturalSumGain);
    panner.connect(sendDelay);
    sendDelay.connect(this.delayBusIn);

    this.activeChimes += 1;
    const stopAt = startTime + decaySec + 0.08;
    mainOsc.start(startTime);
    beatOsc.start(startTime);
    partialOsc.start(startTime);
    mainOsc.stop(stopAt);
    beatOsc.stop(stopAt);
    partialOsc.stop(stopAt);

    mainOsc.onended = () => {
      this.activeChimes = Math.max(0, this.activeChimes - 1);
      envGain.disconnect();
      beatGain.disconnect();
      partialGain.disconnect();
      bowlFilter.disconnect();
      panner.disconnect();
      sendDelay.disconnect();
      this.publishDebug(false);
    };
  }

  private spawnBloomOvertoneVoice(
    ctx: AudioContext,
    startTime: number,
    intensity: number,
    panValue: number,
  ): void {
    if (!this.sculpturalSumGain || !this.delayBusIn) return;
    const freq = BLOOM_HARMONIC_SCALE[Math.floor(Math.random() * BLOOM_HARMONIC_SCALE.length)];
    const peakGain = lerp(0.014, 0.032, intensity);
    const decaySec = lerp(0.75, 1.35, intensity);

    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.setValueAtTime(3200, startTime);
    airFilter.Q.setValueAtTime(0.7, startTime);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    mainGain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.01);
    mainGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec);

    const mainOsc = ctx.createOscillator();
    mainOsc.type = 'sine';
    mainOsc.frequency.setValueAtTime(freq * 0.985, startTime);
    mainOsc.frequency.exponentialRampToValueAtTime(freq, startTime + 0.024);

    const octOsc = ctx.createOscillator();
    octOsc.type = 'sine';
    octOsc.frequency.setValueAtTime(freq * 2.0, startTime);
    const octGain = ctx.createGain();
    octGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    octGain.gain.exponentialRampToValueAtTime(Math.max(peakGain * 0.16, 0.001), startTime + 0.01);
    octGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec * 0.52);

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'triangle';
    shimmerOsc.frequency.setValueAtTime(freq * 3.0, startTime);
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(GAIN_FLOOR, startTime);
    shimmerGain.gain.exponentialRampToValueAtTime(Math.max(peakGain * 0.06, 0.0008), startTime + 0.012);
    shimmerGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, startTime + decaySec * 0.34);

    const panner = this.createPanner(ctx, panValue);
    const sendDelay = ctx.createGain();
    sendDelay.gain.setValueAtTime(0.58, startTime);

    mainOsc.connect(mainGain);
    mainGain.connect(airFilter);
    octOsc.connect(octGain);
    octGain.connect(airFilter);
    shimmerOsc.connect(shimmerGain);
    shimmerGain.connect(airFilter);

    airFilter.connect(panner);
    panner.connect(this.sculpturalSumGain);
    panner.connect(sendDelay);
    sendDelay.connect(this.delayBusIn);

    this.activeChimes += 1;
    const stopAt = startTime + decaySec + 0.06;
    mainOsc.start(startTime);
    octOsc.start(startTime);
    shimmerOsc.start(startTime);
    mainOsc.stop(stopAt);
    octOsc.stop(stopAt);
    shimmerOsc.stop(stopAt);

    mainOsc.onended = () => {
      this.activeChimes = Math.max(0, this.activeChimes - 1);
      mainGain.disconnect();
      octGain.disconnect();
      shimmerGain.disconnect();
      airFilter.disconnect();
      panner.disconnect();
      sendDelay.disconnect();
      this.publishDebug(false);
    };
  }

  /**
   * 物理概念刚体中高速碰撞：融入 Karplus-Strong 物理建模泛音弦鸣与双极共鸣对话
   */
  public playCollisionChime(
    intensity: number,
    pole: CollisionChimePole,
    normalizedX = 0.5,
    mass = 3.0,
  ): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const perfNow = performance.now();
    if (perfNow - this.lastChimePerfMs < 135 || this.activeChimes >= 7) {
      return;
    }
    this.lastChimePerfMs = perfNow;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clampedIntensity = clamp(intensity, 0.18, 1);
    const panValue = (clamp(normalizedX, 0, 1) - 0.5) * 0.9;

    // 同步叠加 Karplus-Strong 物理拨弦与自然器乐共鸣
    this.playKarplusPluck({
      pole,
      mass,
      normalizedX,
      intensity: clampedIntensity,
    });

    if (pole === 'abyss') {
      this.spawnAbyssBowlVoice(ctx, now, clampedIntensity * 0.82, panValue);
      this.abyssChimesPlayed += 1;
    } else if (pole === 'bloom') {
      this.spawnBloomOvertoneVoice(ctx, now, clampedIntensity * 0.78, panValue);
      this.bloomChimesPlayed += 1;
    } else {
      this.spawnAbyssBowlVoice(
        ctx,
        now,
        clampedIntensity * 0.72,
        clamp(panValue - 0.16, -0.95, 0.95),
      );
      this.playKarplusPluck({
        pole: 'bloom',
        mass: 1.5,
        normalizedX: clamp(normalizedX + 0.14, 0, 1),
        intensity: clampedIntensity * 0.76,
        delayOffsetSec: 0.032,
      });
      this.crossChimesPlayed += 1;
    }

    this.totalChimesPlayed += 1;
    this.publishDebug(true);
  }

  /**
   * 长按破茧跨过 0.35s 临界点（或从绝对休止符真空涌出）：温暖宏阔的五声和弦潮涌 + 弦鸣起音
   */
  public playThresholdBreachSweep(skipVacuumWait = false): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const perfNow = performance.now();
    if (perfNow - this.lastBreachPerfMs < 1400) return;
    this.lastBreachPerfMs = perfNow;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    // 若正处于 0.45s 绝对休止符真空中，和弦起点对齐真空释放刹那如潮水涌入
    const swellStart = skipVacuumWait
      ? now
      : Math.max(now, this.caesuraActiveUntilSec - 0.04);

    const sweepFilter = ctx.createBiquadFilter();
    sweepFilter.type = 'lowpass';
    sweepFilter.Q.setValueAtTime(1.25, swellStart);
    sweepFilter.frequency.setValueAtTime(220, swellStart);
    sweepFilter.frequency.exponentialRampToValueAtTime(1920, swellStart + 1.05);
    sweepFilter.frequency.exponentialRampToValueAtTime(640, swellStart + 3.2);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(GAIN_FLOOR, swellStart);
    bus.gain.exponentialRampToValueAtTime(0.125, swellStart + 0.52);
    bus.gain.exponentialRampToValueAtTime(GAIN_FLOOR, swellStart + 3.5);

    const delaySend = ctx.createGain();
    delaySend.gain.setValueAtTime(0.56, swellStart);

    sweepFilter.connect(bus);
    bus.connect(this.sculpturalSumGain);
    bus.connect(delaySend);
    delaySend.connect(this.delayBusIn);

    BREACH_CHORD_FREQS.forEach((freq, idx) => {
      const start = swellStart + idx * 0.072;
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const noteGain = ctx.createGain();
      const noteWeight = idx === 0 ? 0.3 : idx < 3 ? 0.21 : 0.15;
      noteGain.gain.setValueAtTime(GAIN_FLOOR, start);
      noteGain.gain.exponentialRampToValueAtTime(noteWeight, start + 0.42);
      noteGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, start + 2.8);

      const panner = this.createPanner(ctx, (idx - 2.5) * 0.22);
      osc.connect(noteGain);
      noteGain.connect(panner);
      panner.connect(sweepFilter);

      osc.start(start);
      osc.stop(start + 2.95);
      osc.onended = () => {
        noteGain.disconnect();
        panner.disconnect();
      };
    });

    // 真空释放瞬间叠入两枚低/高对称 Karplus-Strong 五度共鸣弦鸣
    const pluckDelay = Math.max(0, swellStart - now);
    this.playKarplusPluck({
      pitchNorm: 0.12,
      normalizedX: 0.34,
      intensity: 0.85,
      delayOffsetSec: pluckDelay + 0.04,
    });
    this.playKarplusPluck({
      pitchNorm: 0.78,
      normalizedX: 0.68,
      intensity: 0.72,
      delayOffsetSec: pluckDelay + 0.18,
    });

    this.totalBreachesPlayed += 1;
    this.publishDebug(true);

    const cleanupDelayMs = Math.round((swellStart - now + 3.7) * 1000);
    this.scheduleTimer(() => {
      sweepFilter.disconnect();
      bus.disconnect();
      delaySend.disconnect();
    }, cleanupDelayMs);
  }

  /**
   * 轻微泛音耳语（可选叠加极轻 Karplus-Strong 弦鸣余韵）
   */
  public playSubtleWhisper(
    normalizedPitch = 0.5,
    normalizedX = 0.5,
    withPluck = false,
  ): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    if (withPluck) {
      this.playKarplusPluck({
        pitchNorm: normalizedPitch,
        normalizedX,
        intensity: 0.52,
      });
      return;
    }

    const perfNow = performance.now();
    if (perfNow - this.lastTickPerfMs < 210) return;
    this.lastTickPerfMs = perfNow;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const idx = Math.min(
      EASTERN_PENTATONIC_SCALE.length - 1,
      Math.max(0, Math.floor(clamp(normalizedPitch, 0, 0.999) * EASTERN_PENTATONIC_SCALE.length)),
    );
    const freq = EASTERN_PENTATONIC_SCALE[idx];

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(GAIN_FLOOR, now);
    g.gain.exponentialRampToValueAtTime(0.012, now + 0.025);
    g.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + 0.55);

    const panner = this.createPanner(ctx, (clamp(normalizedX, 0, 1) - 0.5) * 1.15);
    osc.connect(g);
    g.connect(panner);
    panner.connect(this.sculpturalSumGain);
    panner.connect(this.delayBusIn);

    osc.start(now);
    osc.stop(now + 0.6);
    osc.onended = () => {
      g.disconnect();
      panner.disconnect();
    };
  }

  public playDialDampingStep(tension: number, deltaTension = 0.02): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const perfNow = performance.now();
    if (perfNow - this.lastDialStepPerfMs < 58) return;
    this.lastDialStepPerfMs = perfNow;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const t = clamp(tension, 0, 1);
    const velBoost = clamp(Math.abs(deltaTension) * 14, 0.4, 1.0);

    const scaleIdx = Math.min(
      EASTERN_PENTATONIC_SCALE.length - 1,
      Math.max(0, Math.floor(t * EASTERN_PENTATONIC_SCALE.length)),
    );
    const stepFreq = EASTERN_PENTATONIC_SCALE[scaleIdx] * 0.5;

    const mainOsc = ctx.createOscillator();
    mainOsc.type = 'triangle';
    mainOsc.frequency.setValueAtTime(stepFreq * 0.98, now);
    mainOsc.frequency.exponentialRampToValueAtTime(stepFreq, now + 0.032);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(stepFreq * 0.5, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(lerp(260, 780, t), now);
    filter.Q.setValueAtTime(2.2, now);

    const env = ctx.createGain();
    const peak = 0.011 * velBoost;
    env.gain.setValueAtTime(GAIN_FLOOR, now);
    env.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0015), now + 0.014);
    env.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + 0.24);

    const panner = this.createPanner(ctx, 0.42);

    mainOsc.connect(filter);
    subOsc.connect(filter);
    filter.connect(env);
    env.connect(panner);
    panner.connect(this.sculpturalSumGain);
    panner.connect(this.delayBusIn);

    mainOsc.start(now);
    subOsc.start(now);
    mainOsc.stop(now + 0.26);
    subOsc.stop(now + 0.26);
    mainOsc.onended = () => {
      filter.disconnect();
      env.disconnect();
      panner.disconnect();
    };
  }

  public playImprintChime(): void {
    if (
      !this.enabled ||
      this.isHidden ||
      !this.ctx ||
      !this.sculpturalSumGain ||
      !this.delayBusIn
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    this.playKarplusPluck({
      pitchNorm: 0.56,
      normalizedX: 0.62,
      intensity: 0.68,
    });
    this.playKarplusPluck({
      pitchNorm: 0.78,
      normalizedX: 0.78,
      intensity: 0.55,
      delayOffsetSec: 0.11,
    });
  }
}

export const ambientAudioEngine = new SculpturalAudioEngine();
