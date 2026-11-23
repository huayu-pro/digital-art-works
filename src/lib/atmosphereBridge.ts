import type { LocaleCode } from '@/i18n/types';
import {
  accessibilityAndPerf,
  type QualityProfile,
  type QualityTier,
} from '@/lib/accessibilityAndPerf';
import { resolveChronosProfile, type ChronosProfile } from '@/lib/chronosResonance';
import { clamp, smoothstep } from '@/lib/math';
import {
  INITIAL_TENSION,
  type GazePhenomenologyPhase,
} from '@/store/useMindscapeStore';

export const OSCILLOSCOPE_BUFFER_SIZE = 120;

export interface OscilloscopeRingBuffer {
  tension: Float32Array;
  entropy: Float32Array;
  jerk: Float32Array;
  head: number;
  count: number;
}

/**
 * 临界双稳态聚焦因子：严格聚焦在 tension ∈ [0.34, 0.52] 区间，
 * 并在核心临界带 0.42~0.44 达到峰值 1.0；偏转至深渊 (0.05) 或炽烈 (0.95) 时平滑归零。
 */
export function computeLiminalFactor(tension: number): number {
  const t = clamp(tension, 0, 1);
  return smoothstep(0.34, 0.42, t) * (1 - smoothstep(0.44, 0.52, t));
}

export interface AtmospherePerfMetrics {
  fps: number;
  avgFrameMs: number;
  minFps: number;
  dpr: number;
  renderScale: number;
  width: number;
  height: number;
  webglVersion: 'webgl2' | 'webgl1' | 'fallback';
  particleCount: number;
  activeParticles: number;
  sampleCount: number;
  tension: number;
  liminalFactor: number;
  interActCalm: number;
  scrollVelocity: number;
  breathOffset: number;
  abyssResidue: number;
  bloomResidue: number;
  qualityTier: QualityTier;
  fbmOctaves: '3-3-4' | '2-2-3' | '2-1-2';
  reducedMotion: boolean;
  microTremorEnabled: boolean;
  liquidFilterEnabled: boolean;
  liquidEnergy: number;
  visitorEntropy: number;
  stillnessDuration: number;
  gazePhase: GazePhenomenologyPhase;
  noumenalFactor: number;
  rdMode: 'webgl2-fbo' | 'webgl1-fbo' | 'single-pass-fallback';
  rdResolution: number;
  monolithActive: boolean;
  monolithSteps: number;
  breathAirflow: number;
  breathMist: number;
  silenceDurationSec: number;
  isDeepSilence: boolean;
}

export interface AtmosphereBridgeState {
  /** 实时精确阻尼张力（含临界活体微呼吸偏移，每帧写入，免受 React 渲染节流影响） */
  tension: number;
  /** 当前全局语言代码（供 WebGL/Canvas 引擎无重渲染同步读取） */
  locale: LocaleCode;
  /** 临界态双稳态干涉权重 [0..1]（聚焦 tension ∈ [0.34, 0.52]） */
  liminalFactor: number;
  /** 当前正弦临界微呼吸实时偏移量 [-0.018, 0.018] */
  breathOffset: number;
  /** 临界呼吸包络系数 [0..1]（交互时平滑归零，静置临界区平滑渐入） */
  breathEnvelope: number;
  /** Preloader 是否已开始揭幕（第 0 秒封锁期间保持严格 0.42） */
  preloaderRevealed: boolean;

  /**
   * 哲学母题一：选择的代价与不可逆经历痕迹（Hysteresis & Residual Weight）
   * - abyssResidue [0..1]：潜入沉渊极区后留下的冷铁银盐张力余痕，以 ~45s 半衰期缓慢平复并保留 >=0.12 不可逆基底
   * - bloomResidue [0..1]：破茧或跃入炽烈极区后留下的暖金余烬与星尘余温，以 ~45s 半衰期缓慢平复并保留 >=0.14 不可逆基底
   */
  abyssResidue: number;
  bloomResidue: number;
  /** 永久经历极值锁存（确认走过的两极状态永不彻底抹零） */
  abyssPermanence: number;
  bloomPermanence: number;

  /** 平滑后的归一化指针坐标 [0..1]（屏幕坐标系，原点左上角） */
  mouseX: number;
  mouseY: number;
  /** 原始目标归一化指针坐标 */
  targetMouseX: number;
  targetMouseY: number;
  /** 平滑衰减后的指针速度矢量与标量速率 */
  velX: number;
  velY: number;
  speed: number;
  /** 最近一次真实 pointermove 触发的高精度时间戳（performance.now()） */
  lastPointerMoveMs: number;

  /**
   * 先锋跃迁一：访客心绪熵值引擎（三阶运动学测度 + 静止时长积分）
   * - kinematicAccX / kinematicAccY: 二阶加速度分量
   * - kinematicCurvatureRate: 归一化轨迹曲率变化率 [0..1]
   * - kinematicJerk: 归一化三阶加加速度 Jerk [0..1]
   * - visitorEntropy: 指数平滑后的访客心绪熵 [0.0 沉静凝视 ~ 1.0 焦躁游走]
   * - stillnessDuration: 指针与滚轮完全静止累计秒数
   * - gazePhase: 'agitated' (>0.65) | 'neutral' | 'still-gaze' (stillness > 2.2s & entropy < 0.15)
   * - entropyOverrideUntilMs: 测试或外部命令注入锁定期（performance.now()）
   */
  kinematicAccX: number;
  kinematicAccY: number;
  kinematicCurvatureRate: number;
  kinematicJerk: number;
  visitorEntropy: number;
  stillnessDuration: number;
  gazePhase: GazePhenomenologyPhase;
  entropyOverrideUntilMs: number;

  /**
   * 先锋跃迁二：康德式“本体剖面视界”（Noumenal Blueprint X-Ray Mode）
   * - noumenalView: 剖面模式目标开关
   * - noumenalFactor: [0.0 -> 1.0] 0.45s 自左向右光学扫描过渡进度
   * - oscilloscope: 120 帧零分配环形示波器缓冲（供剖面层 60fps 绘制）
   */
  noumenalView: boolean;
  noumenalFactor: number;
  oscilloscope: OscilloscopeRingBuffer;

  /** LiquidTypography 当前活跃水墨/光浪扰动最大归一化强度 [0..1] 及焦点横坐标 */
  liquidEnergy: number;
  liquidFocusX: number;

  /** 归一化带符号实时滚速 [-1..1]（正值向下，负值向上） */
  scrollVelocity: number;
  /** Lenis 写入的瞬时目标滚速 */
  targetScrollVelocity: number;
  /** 当前幕次 (0~3)、幕内进度 [0..1] 与全站总进度 [0..1] */
  actIndex: number;
  actLocalProgress: number;
  overallProgress: number;
  /** 幕间留白过渡走廊的静默收敛强度 [0..1]（经平滑阻尼） */
  interActCalm: number;
  targetInterActCalm: number;

  /** 两阶段长按蓄力进度 (0.0 -> 1.0, 对应 0 ~ 0.35s) */
  holdCharge: number;
  /** 当前按压点归一化屏幕坐标 */
  holdOriginX: number;
  holdOriginY: number;

  /**
   * 先锋跃迁四：具身呼吸与房间静默感知状态（零重渲染写入，60fps 供 WebGL 与暗房切片消费）
   */
  breathAirflow: number;
  breathMist: number;
  breathInhaleCharge: number;
  breathOriginX: number;
  breathOriginY: number;
  silenceDurationSec: number;
  isDeepSilence: boolean;

  /** 破茧光影涟漪冲击波状态（shockwaveAge < 0 表示未激活） */
  shockwaveAge: number;
  shockwaveOriginX: number;
  shockwaveOriginY: number;
  shockwaveStrength: number;

  /** 蓄力期极细微低频震颤偏移（像素） */
  tremorX: number;
  tremorY: number;

  /** 设计一：暗房显影液冷暖色温慢游走相位（随留白区光标慢移积分推进） */
  developerPhase: number;
  /** 设计二：昼夜/现实时间微潮汐（Chronos Resonance）实时感知参数 */
  chronos: ChronosProfile;

  /** 性能与无障碍降级状态（同步自 accessibilityAndPerf） */
  qualityTier: QualityTier;
  fbmQuality: number;
  particleRatio: number;
  reducedMotion: boolean;
  microTremorEnabled: boolean;
  liquidFilterEnabled: boolean;

  /** WebGL 着色器运行帧率遥测（同步暴露至 window.__QIWU_PERF__ 供核验） */
  perf: AtmospherePerfMetrics;
}

declare global {
  interface Window {
    __QIWU_PERF__?: AtmospherePerfMetrics;
    __QIWU_SET_QUALITY__?: (tier: QualityTier | null) => void;
    __QIWU_SET_KINEMATICS__?: (
      entropy: number,
      stillnessDuration?: number,
      holdLockMs?: number,
    ) => void;
  }
}

const initialLiminalFactor = computeLiminalFactor(INITIAL_TENSION);
const initialProfile = accessibilityAndPerf.getProfile();

const liquidSources = new Map<string, { energy: number; focusX: number }>();

const initialTensionBuffer = new Float32Array(OSCILLOSCOPE_BUFFER_SIZE);
initialTensionBuffer.fill(INITIAL_TENSION);
const initialEntropyBuffer = new Float32Array(OSCILLOSCOPE_BUFFER_SIZE);
initialEntropyBuffer.fill(0.08);
const initialJerkBuffer = new Float32Array(OSCILLOSCOPE_BUFFER_SIZE);
initialJerkBuffer.fill(0);

export const atmosphereBridge: AtmosphereBridgeState = {
  tension: INITIAL_TENSION,
  locale: 'zh-Hans',
  liminalFactor: initialLiminalFactor,
  breathOffset: 0,
  breathEnvelope: 0,
  preloaderRevealed: false,

  abyssResidue: 0,
  bloomResidue: 0,
  abyssPermanence: 0,
  bloomPermanence: 0,

  mouseX: 0.5,
  mouseY: 0.46,
  targetMouseX: 0.5,
  targetMouseY: 0.46,
  velX: 0,
  velY: 0,
  speed: 0,
  lastPointerMoveMs: 0,

  kinematicAccX: 0,
  kinematicAccY: 0,
  kinematicCurvatureRate: 0,
  kinematicJerk: 0,
  visitorEntropy: 0.08,
  stillnessDuration: 0,
  gazePhase: 'neutral',
  entropyOverrideUntilMs: 0,

  noumenalView: false,
  noumenalFactor: 0,
  oscilloscope: {
    tension: initialTensionBuffer,
    entropy: initialEntropyBuffer,
    jerk: initialJerkBuffer,
    head: 0,
    count: OSCILLOSCOPE_BUFFER_SIZE,
  },

  liquidEnergy: 0,
  liquidFocusX: 0.5,

  scrollVelocity: 0,
  targetScrollVelocity: 0,
  actIndex: 0,
  actLocalProgress: 0,
  overallProgress: 0,
  interActCalm: 0,
  targetInterActCalm: 0,

  holdCharge: 0,
  holdOriginX: 0.5,
  holdOriginY: 0.5,

  breathAirflow: 0,
  breathMist: 0,
  breathInhaleCharge: 0,
  breathOriginX: 0.5,
  breathOriginY: 0.48,
  silenceDurationSec: 0,
  isDeepSilence: false,

  shockwaveAge: -1,
  shockwaveOriginX: 0.5,
  shockwaveOriginY: 0.5,
  shockwaveStrength: 0,

  tremorX: 0,
  tremorY: 0,

  developerPhase: 0,
  chronos: resolveChronosProfile(),

  qualityTier: initialProfile.tier,
  fbmQuality: initialProfile.fbmQuality,
  particleRatio: initialProfile.particleRatio,
  reducedMotion: initialProfile.reducedMotion,
  microTremorEnabled: initialProfile.allowMicroTremor,
  liquidFilterEnabled: initialProfile.allowLiquidFilter,

  perf: {
    fps: 60,
    avgFrameMs: 16.67,
    minFps: 60,
    dpr: 1,
    renderScale: 1,
    width: 0,
    height: 0,
    webglVersion: 'fallback',
    particleCount: 0,
    activeParticles: 0,
    sampleCount: 0,
    tension: INITIAL_TENSION,
    liminalFactor: Number(initialLiminalFactor.toFixed(3)),
    interActCalm: 0,
    scrollVelocity: 0,
    breathOffset: 0,
    abyssResidue: 0,
    bloomResidue: 0,
    qualityTier: initialProfile.tier,
    fbmOctaves: initialProfile.fbmOctavesLabel,
    reducedMotion: initialProfile.reducedMotion,
    microTremorEnabled: initialProfile.allowMicroTremor,
    liquidFilterEnabled: initialProfile.allowLiquidFilter,
    liquidEnergy: 0,
    visitorEntropy: 0.08,
    stillnessDuration: 0,
    gazePhase: 'neutral',
    noumenalFactor: 0,
    rdMode: 'single-pass-fallback',
    rdResolution: 0,
    monolithActive: false,
    monolithSteps: 0,
    breathAirflow: 0,
    breathMist: 0,
    silenceDurationSec: 0,
    isDeepSilence: false,
  },
};

export function recordOscilloscopeSample(
  tension: number,
  entropy: number,
  jerk: number,
): void {
  const osc = atmosphereBridge.oscilloscope;
  const idx = osc.head;
  osc.tension[idx] = tension;
  osc.entropy[idx] = entropy;
  osc.jerk[idx] = jerk;
  osc.head = (idx + 1) % OSCILLOSCOPE_BUFFER_SIZE;
  if (osc.count < OSCILLOSCOPE_BUFFER_SIZE) {
    osc.count += 1;
  }
}

function syncQualityProfile(profile: QualityProfile): void {
  atmosphereBridge.qualityTier = profile.tier;
  atmosphereBridge.fbmQuality = profile.fbmQuality;
  atmosphereBridge.particleRatio = profile.particleRatio;
  atmosphereBridge.reducedMotion = profile.reducedMotion;
  atmosphereBridge.microTremorEnabled = profile.allowMicroTremor;
  atmosphereBridge.liquidFilterEnabled = profile.allowLiquidFilter;

  atmosphereBridge.perf.qualityTier = profile.tier;
  atmosphereBridge.perf.fbmOctaves = profile.fbmOctavesLabel;
  atmosphereBridge.perf.reducedMotion = profile.reducedMotion;
  atmosphereBridge.perf.microTremorEnabled = profile.allowMicroTremor;
  atmosphereBridge.perf.liquidFilterEnabled = profile.allowLiquidFilter;
}

accessibilityAndPerf.subscribe(syncQualityProfile);

if (typeof window !== 'undefined') {
  window.__QIWU_SET_QUALITY__ = (tier: QualityTier | null) => {
    accessibilityAndPerf.setForcedTier(tier);
    publishPerfSnapshot();
  };
}

function recomputeLiquidAggregate(): void {
  let maxEnergy = 0;
  let focusX = atmosphereBridge.mouseX;
  liquidSources.forEach((entry) => {
    if (entry.energy > maxEnergy) {
      maxEnergy = entry.energy;
      focusX = entry.focusX;
    }
  });
  atmosphereBridge.liquidEnergy = maxEnergy;
  atmosphereBridge.liquidFocusX = focusX;
}

export function reportLiquidActivity(id: string, intensity: number, normX?: number): void {
  const clamped = clamp(intensity, 0, 1);
  if (clamped < 0.004) {
    if (liquidSources.delete(id)) {
      recomputeLiquidAggregate();
    }
    return;
  }
  liquidSources.set(id, {
    energy: clamped,
    focusX: clamp(normX ?? atmosphereBridge.mouseX, 0, 1),
  });
  recomputeLiquidAggregate();
}

export function clearLiquidActivity(id: string): void {
  if (liquidSources.delete(id)) {
    recomputeLiquidAggregate();
  }
}

export function triggerAtmosphereShockwave(
  normX: number,
  normY: number,
  strength = 1.0,
): void {
  atmosphereBridge.shockwaveAge = 0;
  atmosphereBridge.shockwaveOriginX = normX;
  atmosphereBridge.shockwaveOriginY = normY;
  atmosphereBridge.shockwaveStrength = strength;
  // 破茧冲击波同时激发不可逆炽烈经历痕迹
  atmosphereBridge.bloomPermanence = Math.max(atmosphereBridge.bloomPermanence, 0.16);
  atmosphereBridge.bloomResidue = Math.max(atmosphereBridge.bloomResidue, 0.88);
}

export function publishPerfSnapshot(): void {
  atmosphereBridge.perf.tension = Number(atmosphereBridge.tension.toFixed(4));
  atmosphereBridge.perf.liminalFactor = Number(atmosphereBridge.liminalFactor.toFixed(3));
  atmosphereBridge.perf.interActCalm = Number(atmosphereBridge.interActCalm.toFixed(3));
  atmosphereBridge.perf.scrollVelocity = Number(atmosphereBridge.scrollVelocity.toFixed(3));
  atmosphereBridge.perf.breathOffset = Number(atmosphereBridge.breathOffset.toFixed(4));
  atmosphereBridge.perf.abyssResidue = Number(atmosphereBridge.abyssResidue.toFixed(3));
  atmosphereBridge.perf.bloomResidue = Number(atmosphereBridge.bloomResidue.toFixed(3));
  atmosphereBridge.perf.liquidEnergy = Number(atmosphereBridge.liquidEnergy.toFixed(3));
  atmosphereBridge.perf.visitorEntropy = Number(atmosphereBridge.visitorEntropy.toFixed(3));
  atmosphereBridge.perf.stillnessDuration = Number(
    atmosphereBridge.stillnessDuration.toFixed(2),
  );
  atmosphereBridge.perf.gazePhase = atmosphereBridge.gazePhase;
  atmosphereBridge.perf.noumenalFactor = Number(atmosphereBridge.noumenalFactor.toFixed(3));
  atmosphereBridge.perf.breathAirflow = Number(atmosphereBridge.breathAirflow.toFixed(3));
  atmosphereBridge.perf.breathMist = Number(atmosphereBridge.breathMist.toFixed(3));
  atmosphereBridge.perf.silenceDurationSec = Number(atmosphereBridge.silenceDurationSec.toFixed(2));
  atmosphereBridge.perf.isDeepSilence = atmosphereBridge.isDeepSilence;
  if (typeof window !== 'undefined') {
    window.__QIWU_PERF__ = { ...atmosphereBridge.perf };
  }
}
