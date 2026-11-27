import { create } from 'zustand';
import { clamp, roundTwo } from '@/lib/math';

export type MindscapeMode = 'ABYSS' | 'LIMINAL' | 'BLOOM';
export type ActIndex = 0 | 1 | 2 | 3;
export type HoldPhase = 'idle' | 'charging' | 'ignited';
export type InterActCorridor = 'none' | '1-2' | '2-3' | '3-4';
export type ResiduePole = 'NONE' | 'ABYSS' | 'BLOOM' | 'DUAL';
export type GazePhenomenologyPhase = 'agitated' | 'neutral' | 'still-gaze';
export type BreathMode = 'dormant' | 'prompting' | 'mic-active' | 'space-active';
export type BreathPhase = 'idle' | 'inhaling' | 'exhaling' | 'silence';
export type BreathErrorKey = 'noMicApi' | 'noAudioCtx' | 'permissionDenied';

export interface ActProgressState {
  /** 当前核心归属幕次（1~4，与 0-indexed activeAct 保持严格同步） */
  actNumber: 1 | 2 | 3 | 4;
  /** 当前幕次内部滚动推进进度 [0.0 ~ 1.0] */
  localProgress: number;
  /** 全站总卷轴进度 [0.0 ~ 1.0] */
  overallProgress: number;
  /** 是否正处于两幕之间的留白过渡走廊（InkPathAnchor 区域） */
  inTransition: boolean;
  /** 当前所处幕间过渡区标识 */
  corridor: InterActCorridor;
  /** 幕间静默收敛进度 [0.0 ~ 1.0]：幕内容中心为 0，幕间留白锚点中心平滑升至 1 */
  transitionProgress: number;
}

export const INITIAL_ACT_PROGRESS: ActProgressState = {
  actNumber: 1,
  localProgress: 0,
  overallProgress: 0,
  inTransition: false,
  corridor: 'none',
  transitionProgress: 0,
};

/** 活跃交互源引用计数表，避免多路交互并发结束时过早清除 isUserInteracting */
const activeInteractionSources = new Set<string>();

export const TENSION_PRESETS = {
  ABYSS: 0.05,
  LIMINAL: 0.42,
  BLOOM: 0.96,
} as const;

export const INITIAL_TENSION = TENSION_PRESETS.LIMINAL;

export interface ModeMeta {
  mode: MindscapeMode;
  modeLabel: string;
  shortTag: string;
  zhLabel: string;
}

/**
 * 依据全局张力 tension 与经历痕迹精确映射心境区间：
 * - 0.00–0.28: ABYSS // 沉渊与秩序
 * - 0.29–0.65: LIMINAL // 临界黄昏（若经历过两极跋涉，则映射出不可逆余响铭文）
 * - 0.66–1.00: BLOOM // 炽烈与失重
 */
export function resolveModeMeta(
  tension: number,
  residuePole: ResiduePole = 'NONE',
): ModeMeta {
  const displayValue = roundTwo(clamp(tension, 0, 1));
  if (displayValue <= 0.28) {
    return {
      mode: 'ABYSS',
      modeLabel: 'ABYSS // 沉渊与秩序',
      shortTag: 'ABYSS',
      zhLabel: '沉渊与秩序',
    };
  }
  if (displayValue <= 0.65) {
    const liminalSuffix =
      residuePole === 'DUAL'
        ? 'LIMINAL // 两极余痕 · HYSTERESIS'
        : residuePole === 'BLOOM'
          ? 'LIMINAL // 余烬未散 · AFTERGLOW'
          : residuePole === 'ABYSS'
            ? 'LIMINAL // 沉渊余响 · UNDERTONE'
            : 'LIMINAL // 临界黄昏';
    return {
      mode: 'LIMINAL',
      modeLabel: liminalSuffix,
      shortTag: 'LIMINAL',
      zhLabel: '临界黄昏',
    };
  }
  return {
    mode: 'BLOOM',
    modeLabel: 'BLOOM // 炽烈与失重',
    shortTag: 'BLOOM',
    zhLabel: '炽烈与失重',
  };
}

export function resolveGazePhase(
  visitorEntropy: number,
  stillnessDuration: number,
): GazePhenomenologyPhase {
  if (visitorEntropy > 0.65) return 'agitated';
  if (stillnessDuration > 2.2 && visitorEntropy < 0.15) return 'still-gaze';
  return 'neutral';
}

export interface RoamImprint {
  /** 本次漫游落印递增序号（1, 2, ...） */
  sequence: number;
  /** 抽取的灵感/栖梧哲思碎片 ID */
  fragmentId: string;
  /** 落印当刻的全局张力值 */
  capturedTension: number;
  /** 落印当刻的心境模式 */
  capturedMode: MindscapeMode;
  /** 桌面视口右侧画布边缘垂直轨位（百分比 38% ~ 60%，避开顶/底 HUD） */
  edgeYPercent: number;
  /** 落印时间微标（HH:MM） */
  stampTime: string;
}

export interface SetTensionOptions {
  /** 为 true 时跳过平滑阻尼直接落点；默认为 false（经阻尼引擎丝滑过渡） */
  immediate?: boolean;
}

export interface MindscapeState {
  /** 当前平滑阻尼后的实时张力值 (0.0 ~ 1.0)，初始精确锁定 0.42 */
  tension: number;
  /** 目标张力值 (0.0 ~ 1.0)，阻尼引擎每帧将 tension 柔顺牵引至此值 */
  targetTension: number;
  /** 派生心境枚举 */
  mode: MindscapeMode;
  /** 派生心境完整展示标签 */
  modeLabel: string;
  /** 派生心境简写标签，供右上角 HUD 使用 */
  modeShortTag: string;
  /** 两阶段长按呼吸状态：idle 静息 / charging 0~0.35s 屏息蓄力 / ignited 破茧释放 */
  holdPhase: HoldPhase;
  /** 兼容标识：是否已进入破茧释放态 (holdPhase === 'ignited') */
  isHolding: boolean;
  /** 访客是否通过日晷驻留了当前张力态（驻留后松手不再自动回落至 0.42） */
  isTensionLocked: boolean;
  /** 破茧松手后是否处于优雅阻尼缓落至 0.42 的回潮期 */
  isDriftingToLiminal: boolean;
  /** 访客是否已踏入过深渊 (<=0.20) 或炽烈 (>=0.80) 极区——承载“选择的不可逆痕迹” */
  hasTraversedExtremes: boolean;
  /** 当前存留的不可逆经历极性 */
  residuePole: ResiduePole;
  /** 全局声景开关（默认关闭） */
  soundEnabled: boolean;
  /** 当前位于视口焦点的幕次索引 (0~3) */
  activeAct: ActIndex;
  /** 临界态活体微呼吸开关（默认开启，tension ∈ [0.38, 0.46] 且无主动交互时生效） */
  breathingEnabled: boolean;
  /** 用户是否正在主动交互（长按破茧、拖拽日晷、拖拽物理刚体或时间标尺） */
  isUserInteracting: boolean;
  /** 归一化带符号平滑滚速 [-1.0 ~ 1.0]，供着色器、排印与声景同步消费 */
  scrollVelocity: number;
  /** 当前第 1~4 幕及幕间过渡走廊进度，供着色器、排印与声景同步消费 */
  actProgress: ActProgressState;
  /** 结尾“栖梧印记”留下的本次漫游画布边缘微光星点与哲思回响 */
  roamImprint: RoamImprint | null;

  /**
   * 先锋跃迁一：访客心绪熵值引擎（行为现象学感知，纯内存滑动窗口计算，零隐私存储）
   * - visitorEntropy: [0.0 极度沉静/凝视 ~ 1.0 焦躁/急促游走]
   * - stillnessDuration: 指针与滚轮完全静止的累计秒数
   * - gazePhase: 'agitated' (>0.65) | 'neutral' | 'still-gaze' (stillness > 2.2s & entropy < 0.15)
   */
  visitorEntropy: number;
  stillnessDuration: number;
  gazePhase: GazePhenomenologyPhase;

  /**
   * 先锋跃迁二：康德式“本体剖面视界”（建筑 X 光模式 / Noumenal Blueprint Mode）
   */
  isNoumenalView: boolean;

  /**
   * 先锋跃迁四：具身呼吸与房间静默感知（Strictly Local & Zero-Upload）
   */
  breathMode: BreathMode;
  breathPhase: BreathPhase;
  isDeepSilence: boolean;
  breathError: BreathErrorKey | null;

  // 核心控制动作
  setTension: (value: number, options?: SetTensionOptions) => void;
  nudgeTension: (delta: number) => void;
  /** 供阻尼引擎调用：推进当前帧显示值与经历痕迹状态 */
  stepTension: (nextDampedValue: number, nextResiduePole?: ResiduePole) => void;

  // 一键三极跃迁预设
  sinkToAbyss: () => void;
  returnToLiminal: () => void;
  bloomToFreedom: () => void;

  // 辅助交互状态
  setHoldPhase: (phase: HoldPhase) => void;
  setIsHolding: (holding: boolean) => void;
  toggleTensionLock: () => void;
  setTensionLocked: (locked: boolean) => void;
  startDriftToLiminal: () => void;
  cancelDriftToLiminal: () => void;
  toggleSound: () => void;
  setSoundEnabled: (enabled: boolean) => void;
  setActiveAct: (act: ActIndex) => void;

  // 临界活体呼吸与滚动/幕间进度控制
  setBreathingEnabled: (enabled: boolean) => void;
  toggleBreathing: () => void;
  setUserInteracting: (interacting: boolean) => void;
  beginUserInteraction: (sourceKey: string) => void;
  endUserInteraction: (sourceKey: string) => void;
  setScrollVelocity: (velocity: number) => void;
  setActProgress: (progress: ActProgressState) => void;
  syncScrollTelemetry: (payload: {
    scrollVelocity: number;
    actProgress: ActProgressState;
    activeAct?: ActIndex;
  }) => void;

  // 结尾“栖梧印记”漫游微光星点动作
  leaveRoamImprint: (imprint: RoamImprint) => void;
  clearRoamImprint: () => void;

  // 现象学心绪熵与本体剖面视界控制动作
  syncVisitorKinematics: (payload: {
    visitorEntropy: number;
    stillnessDuration: number;
    gazePhase?: GazePhenomenologyPhase;
  }) => void;
  setVisitorEntropy: (entropy: number, stillnessDuration?: number) => void;
  toggleNoumenalView: () => void;
  setNoumenalView: (active: boolean) => void;

  // 具身呼吸与静默礼赞状态控制动作
  setBreathMode: (mode: BreathMode, error?: BreathErrorKey | null) => void;
  setBreathPhase: (phase: BreathPhase) => void;
  setDeepSilence: (silent: boolean) => void;
}

function mergeResiduePole(prev: ResiduePole, incoming: 'ABYSS' | 'BLOOM'): ResiduePole {
  if (prev === 'NONE' || prev === incoming) return incoming;
  return 'DUAL';
}

const initialMeta = resolveModeMeta(INITIAL_TENSION, 'NONE');

export const useMindscapeStore = create<MindscapeState>((set) => ({
  tension: INITIAL_TENSION,
  targetTension: INITIAL_TENSION,
  mode: initialMeta.mode,
  modeLabel: initialMeta.modeLabel,
  modeShortTag: initialMeta.shortTag,
  holdPhase: 'idle',
  isHolding: false,
  isTensionLocked: false,
  isDriftingToLiminal: false,
  hasTraversedExtremes: false,
  residuePole: 'NONE',
  soundEnabled: false,
  activeAct: 0,
  breathingEnabled: true,
  isUserInteracting: false,
  scrollVelocity: 0,
  actProgress: INITIAL_ACT_PROGRESS,
  roamImprint: null,
  visitorEntropy: 0.08,
  stillnessDuration: 0,
  gazePhase: 'neutral',
  isNoumenalView: false,
  breathMode: 'dormant',
  breathPhase: 'idle',
  isDeepSilence: false,
  breathError: null,

  setTension: (value, options) => {
    const next = clamp(value, 0, 1);
    if (options?.immediate) {
      set((state) => {
        let nextPole = state.residuePole;
        if (next <= 0.2) nextPole = mergeResiduePole(nextPole, 'ABYSS');
        else if (next >= 0.8) nextPole = mergeResiduePole(nextPole, 'BLOOM');
        const meta = resolveModeMeta(next, nextPole);
        return {
          tension: next,
          targetTension: next,
          isDriftingToLiminal: false,
          hasTraversedExtremes: nextPole !== 'NONE',
          residuePole: nextPole,
          mode: meta.mode,
          modeLabel: meta.modeLabel,
          modeShortTag: meta.shortTag,
        };
      });
      return;
    }
    set({ targetTension: next, isDriftingToLiminal: false });
  },

  nudgeTension: (delta) =>
    set((state) => ({
      targetTension: clamp(state.targetTension + delta, 0, 1),
      isDriftingToLiminal: false,
    })),

  stepTension: (nextDampedValue, nextResiduePole) => {
    const clamped = clamp(nextDampedValue, 0, 1);
    set((state) => {
      let pole = nextResiduePole ?? state.residuePole;
      if (clamped <= 0.2) pole = mergeResiduePole(pole, 'ABYSS');
      else if (clamped >= 0.8) pole = mergeResiduePole(pole, 'BLOOM');
      const meta = resolveModeMeta(clamped, pole);
      return {
        tension: clamped,
        hasTraversedExtremes: pole !== 'NONE',
        residuePole: pole,
        mode: meta.mode,
        modeLabel: meta.modeLabel,
        modeShortTag: meta.shortTag,
      };
    });
  },

  sinkToAbyss: () =>
    set({ targetTension: TENSION_PRESETS.ABYSS, isDriftingToLiminal: false }),
  returnToLiminal: () =>
    set({ targetTension: TENSION_PRESETS.LIMINAL, isDriftingToLiminal: false }),
  bloomToFreedom: () =>
    set({ targetTension: TENSION_PRESETS.BLOOM, isDriftingToLiminal: false }),

  setHoldPhase: (phase) =>
    set((state) => {
      const nextPole =
        phase === 'ignited' ? mergeResiduePole(state.residuePole, 'BLOOM') : state.residuePole;
      return {
        holdPhase: phase,
        isHolding: phase === 'ignited',
        hasTraversedExtremes: nextPole !== 'NONE',
        residuePole: nextPole,
        isDriftingToLiminal: phase === 'ignited' ? false : state.isDriftingToLiminal,
        targetTension:
          phase === 'ignited'
            ? Math.max(state.targetTension, TENSION_PRESETS.BLOOM)
            : state.targetTension,
      };
    }),

  setIsHolding: (holding) =>
    set((state) => ({
      holdPhase: holding ? 'ignited' : 'idle',
      isHolding: holding,
      isDriftingToLiminal: holding ? false : state.isDriftingToLiminal,
    })),

  toggleTensionLock: () =>
    set((state) => {
      const nextLocked = !state.isTensionLocked;
      return {
        isTensionLocked: nextLocked,
        isDriftingToLiminal: nextLocked ? false : state.isDriftingToLiminal,
        targetTension:
          nextLocked && state.isDriftingToLiminal ? state.tension : state.targetTension,
      };
    }),

  setTensionLocked: (locked) =>
    set((state) => ({
      isTensionLocked: locked,
      isDriftingToLiminal: locked ? false : state.isDriftingToLiminal,
      targetTension:
        locked && state.isDriftingToLiminal ? state.tension : state.targetTension,
    })),

  startDriftToLiminal: () =>
    set((state) => {
      if (state.isTensionLocked) return state;
      return {
        isDriftingToLiminal: true,
        targetTension: TENSION_PRESETS.LIMINAL,
      };
    }),

  cancelDriftToLiminal: () => set({ isDriftingToLiminal: false }),

  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
  setSoundEnabled: (enabled) => set({ soundEnabled: enabled }),
  setActiveAct: (act) => set({ activeAct: act }),

  setBreathingEnabled: (enabled) => set({ breathingEnabled: enabled }),
  toggleBreathing: () => set((state) => ({ breathingEnabled: !state.breathingEnabled })),

  setUserInteracting: (interacting) => {
    if (!interacting) {
      activeInteractionSources.clear();
    } else {
      activeInteractionSources.add('manual');
    }
    set({ isUserInteracting: interacting });
  },

  beginUserInteraction: (sourceKey) => {
    activeInteractionSources.add(sourceKey);
    set((state) => (state.isUserInteracting ? state : { isUserInteracting: true }));
  },

  endUserInteraction: (sourceKey) => {
    activeInteractionSources.delete(sourceKey);
    const stillActive = activeInteractionSources.size > 0;
    set((state) =>
      state.isUserInteracting === stillActive ? state : { isUserInteracting: stillActive },
    );
  },

  setScrollVelocity: (velocity) =>
    set({ scrollVelocity: clamp(velocity, -1, 1) }),

  setActProgress: (progress) => set({ actProgress: progress }),

  syncScrollTelemetry: ({ scrollVelocity, actProgress, activeAct }) =>
    set((state) => ({
      scrollVelocity: clamp(scrollVelocity, -1, 1),
      actProgress,
      activeAct: activeAct !== undefined ? activeAct : state.activeAct,
    })),

  leaveRoamImprint: (imprint) => set({ roamImprint: imprint }),
  clearRoamImprint: () => set({ roamImprint: null }),

  syncVisitorKinematics: ({ visitorEntropy, stillnessDuration, gazePhase }) => {
    const clampedEntropy = clamp(visitorEntropy, 0, 1);
    const clampedStillness = Math.max(0, stillnessDuration);
    const nextPhase = gazePhase ?? resolveGazePhase(clampedEntropy, clampedStillness);
    set({
      visitorEntropy: clampedEntropy,
      stillnessDuration: clampedStillness,
      gazePhase: nextPhase,
    });
  },

  setVisitorEntropy: (entropy, stillnessDuration) =>
    set((state) => {
      const nextEntropy = clamp(entropy, 0, 1);
      const nextStillness =
        stillnessDuration !== undefined
          ? Math.max(0, stillnessDuration)
          : nextEntropy > 0.25
            ? 0
            : state.stillnessDuration;
      return {
        visitorEntropy: nextEntropy,
        stillnessDuration: nextStillness,
        gazePhase: resolveGazePhase(nextEntropy, nextStillness),
      };
    }),

  toggleNoumenalView: () =>
    set((state) => ({ isNoumenalView: !state.isNoumenalView })),

  setNoumenalView: (active) => set({ isNoumenalView: active }),

  setBreathMode: (mode, error = null) =>
    set({
      breathMode: mode,
      breathError: error,
      ...(mode === 'dormant' ? { breathPhase: 'idle', isDeepSilence: false } : {}),
    }),

  setBreathPhase: (phase) => set({ breathPhase: phase }),

  setDeepSilence: (silent) => set({ isDeepSilence: silent }),
}));
