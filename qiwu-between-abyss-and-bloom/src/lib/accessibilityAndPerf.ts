export type QualityTier = 'high' | 'balanced' | 'low';

export interface QualityProfile {
  /** 当前生效渲染质量档位（受持续帧率与 prefers-reduced-motion 联合驱动） */
  tier: QualityTier;
  /** 动态监听的 prefers-reduced-motion: reduce 状态 */
  reducedMotion: boolean;
  /** 着色器 FBM 精度档位：1.0=完整(3/3/4), 0.5=均衡(2/2/3), 0.0=极简(2/1/2) */
  fbmQuality: number;
  /** 用于遥测核验的 FBM 倍频规格标签 */
  fbmOctavesLabel: '3-3-4' | '2-2-3' | '2-1-2';
  /** WebGL 星云粒子绘制比例 (0.30 ~ 1.0) */
  particleRatio: number;
  /** 第四幕林间微尘绘制比例 (0.32 ~ 1.0) */
  treeMoteRatio: number;
  /** 第三幕物理碰撞火花数量上限 */
  maxSparks: number;
  /** 是否允许高频微震颤（长按蓄力震颤 / 敏感裂纹靠近高频颤动） */
  allowMicroTremor: boolean;
  /** 是否允许 SVG LiquidTypography 位移滤镜 */
  allowLiquidFilter: boolean;
}

type ProfileListener = (profile: QualityProfile) => void;

const LOW_FPS_BALANCED_MS = 22.5; // < ~44.4 fps
const LOW_FPS_CRITICAL_MS = 33.5; // < ~29.8 fps
const RECOVERY_HIGH_MS = 18.4; // >= ~54.3 fps
const DOWNGRADE_HOLD_MS = 1500;
const UPGRADE_HOLD_MS = 3500;

function computeProfile(fpsTier: QualityTier, reducedMotion: boolean): QualityProfile {
  const effectiveTier: QualityTier = reducedMotion ? 'low' : fpsTier;

  if (effectiveTier === 'low') {
    return {
      tier: 'low',
      reducedMotion,
      fbmQuality: 0.0,
      fbmOctavesLabel: '2-1-2',
      particleRatio: reducedMotion ? 0.3 : 0.36,
      treeMoteRatio: 0.32,
      maxSparks: 48,
      allowMicroTremor: false,
      allowLiquidFilter: false,
    };
  }

  if (effectiveTier === 'balanced') {
    return {
      tier: 'balanced',
      reducedMotion,
      fbmQuality: 0.5,
      fbmOctavesLabel: '2-2-3',
      particleRatio: 0.55,
      treeMoteRatio: 0.56,
      maxSparks: 90,
      allowMicroTremor: false,
      allowLiquidFilter: true,
    };
  }

  return {
    tier: 'high',
    reducedMotion,
    fbmQuality: 1.0,
    fbmOctavesLabel: '3-3-4',
    particleRatio: 1.0,
    treeMoteRatio: 1.0,
    maxSparks: 180,
    allowMicroTremor: true,
    allowLiquidFilter: true,
  };
}

/**
 * 全局性能与无障碍优雅降级治理器（单点事实源）：
 * - 动态监听 `prefers-reduced-motion: reduce` 媒体查询变化（非挂载期静态快照）
 * - 依据 WebGL 持续帧耗时滞回切换 high / balanced / low 三档，
 *   协同降级 FBM 倍频层数、粒子与微尘密度、关闭高频微震颤与重型 SVG 位移滤镜
 */
class AccessibilityAndPerfGovernor {
  private reducedMotion = false;
  private fpsTier: QualityTier = 'high';
  private forcedTier: QualityTier | null = null;
  private profile: QualityProfile;
  private listeners = new Set<ProfileListener>();

  private lowStrainStartMs: number | null = null;
  private criticalStrainStartMs: number | null = null;
  private recoveryStartMs: number | null = null;

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      const handleChange = (event: MediaQueryListEvent) => {
        this.setReducedMotion(event.matches);
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', handleChange);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(handleChange);
      }
    }

    this.profile = computeProfile(this.fpsTier, this.reducedMotion);
  }

  private recomputeAndNotify(): void {
    const activeTier = this.forcedTier ?? this.fpsTier;
    const next = computeProfile(activeTier, this.reducedMotion);
    const changed =
      next.tier !== this.profile.tier ||
      next.reducedMotion !== this.profile.reducedMotion ||
      next.fbmQuality !== this.profile.fbmQuality ||
      next.particleRatio !== this.profile.particleRatio ||
      next.allowMicroTremor !== this.profile.allowMicroTremor ||
      next.allowLiquidFilter !== this.profile.allowLiquidFilter;

    this.profile = next;
    if (changed) {
      this.listeners.forEach((fn) => fn(this.profile));
    }
  }

  public setReducedMotion(reduced: boolean): void {
    if (this.reducedMotion === reduced) return;
    this.reducedMotion = reduced;
    this.recomputeAndNotify();
  }

  public getProfile(): QualityProfile {
    return this.profile;
  }

  public subscribe(listener: ProfileListener): () => void {
    this.listeners.add(listener);
    listener(this.profile);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 供 AtmosphereCanvas 滚动帧窗口喂入实时平均帧耗时（ms），带滞回防抖避免档位震荡
   */
  public recordFrameWindow(avgFrameMs: number, nowMs: number): void {
    if (this.forcedTier !== null) return;

    // 1. 严重掉帧 (< ~30fps) 持续 1.5s -> 直接降入 low 档
    if (avgFrameMs >= LOW_FPS_CRITICAL_MS) {
      this.recoveryStartMs = null;
      if (this.criticalStrainStartMs === null) {
        this.criticalStrainStartMs = nowMs;
      }
      if (this.lowStrainStartMs === null) {
        this.lowStrainStartMs = nowMs;
      }
      if (nowMs - this.criticalStrainStartMs >= DOWNGRADE_HOLD_MS && this.fpsTier !== 'low') {
        this.fpsTier = 'low';
        this.criticalStrainStartMs = null;
        this.lowStrainStartMs = null;
        this.recomputeAndNotify();
      }
      return;
    }

    this.criticalStrainStartMs = null;

    // 2. 中度掉帧 (< ~44fps) 持续 1.5s -> high 降至 balanced（或 balanced 持续偏慢维持 balanced）
    if (avgFrameMs >= LOW_FPS_BALANCED_MS) {
      this.recoveryStartMs = null;
      if (this.lowStrainStartMs === null) {
        this.lowStrainStartMs = nowMs;
      }
      if (nowMs - this.lowStrainStartMs >= DOWNGRADE_HOLD_MS && this.fpsTier === 'high') {
        this.fpsTier = 'balanced';
        this.lowStrainStartMs = null;
        this.recomputeAndNotify();
      }
      return;
    }

    this.lowStrainStartMs = null;

    // 3. 持续流畅 (>= ~54fps) 超过 3.5s -> 逐级优雅恢复
    if (avgFrameMs <= RECOVERY_HIGH_MS && this.fpsTier !== 'high') {
      if (this.recoveryStartMs === null) {
        this.recoveryStartMs = nowMs;
      }
      if (nowMs - this.recoveryStartMs >= UPGRADE_HOLD_MS) {
        this.fpsTier = this.fpsTier === 'low' ? 'balanced' : 'high';
        this.recoveryStartMs = null;
        this.recomputeAndNotify();
      }
    } else {
      this.recoveryStartMs = null;
    }
  }

  /**
   * 仅供调试与审美降级验收手动指定目标质量档（传入 null 恢复自动监测）
   */
  public setForcedTier(tier: QualityTier | null): void {
    this.forcedTier = tier;
    this.recomputeAndNotify();
  }
}

export const accessibilityAndPerf = new AccessibilityAndPerfGovernor();
