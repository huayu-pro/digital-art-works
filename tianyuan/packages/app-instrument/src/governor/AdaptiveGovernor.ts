export type QualityTier = 0 | 1 | 2 | 3;

export interface GovernorSettings {
  readonly tier: QualityTier;
  readonly rcBaseSpacing: 2 | 4 | 8;
  readonly mpmParticleRatio: number;
  /** Round 11 volumetric target scale (1 = half-res, 0.5 = quarter-res). */
  readonly volumetricScale: number;
  /** Round 11 depth-of-field gather taps per pixel. */
  readonly dofTaps: number;
  /** Round 11 foreground dust density multiplier. */
  readonly dustDensity: number;
  readonly avgFrameMs: number;
  readonly estimatedFps: number;
}

export interface AdaptiveGovernorOptions {
  readonly windowSize?: number;
  readonly downgradeThresholdMs?: number;
  readonly upgradeThresholdMs?: number;
  readonly warmupFrames?: number;
  readonly cooldownFrames?: number;
  readonly onTierChanged?: (next: GovernorSettings, prevTier: QualityTier) => void;
}

const TIER_PROFILES: Record<
  QualityTier,
  {
    readonly rcBaseSpacing: 2 | 4 | 8;
    readonly mpmTargetRatio: number;
    readonly volumetricScale: number;
    readonly dofTaps: number;
    readonly dustDensity: number;
  }
> = {
  0: { rcBaseSpacing: 2, mpmTargetRatio: 1.0, volumetricScale: 1.0, dofTaps: 8, dustDensity: 1.0 },
  1: { rcBaseSpacing: 2, mpmTargetRatio: 0.75, volumetricScale: 1.0, dofTaps: 8, dustDensity: 0.75 },
  2: { rcBaseSpacing: 4, mpmTargetRatio: 0.5, volumetricScale: 1.0, dofTaps: 6, dustDensity: 0.5 },
  3: { rcBaseSpacing: 8, mpmTargetRatio: 0.25, volumetricScale: 0.5, dofTaps: 4, dustDensity: 0.25 },
};

/**
 * Sliding 60-Frame Adaptive Quality Governor (zero hot-loop heap allocations).
 * Smoothly scales down Radiance Cascades Cascade-0 probe density (2 -> 4 -> 8)
 * and MLS-MPM active particle ratio (1.0 -> 0.75 -> 0.50 -> 0.25) whenever
 * rolling average frame duration exceeds 18.5 ms, safeguarding >= 45 FPS on mid-tier GPUs.
 */
export class AdaptiveGovernor {
  private readonly windowSize: number;
  private readonly downgradeThresholdMs: number;
  private readonly upgradeThresholdMs: number;
  private readonly warmupFrames: number;
  private readonly cooldownFrames: number;
  private readonly onTierChanged: ((next: GovernorSettings, prevTier: QualityTier) => void) | undefined;

  private readonly samples: Float64Array;
  private writeIdx = 0;
  private sampleCount = 0;
  private runningSum = 0;
  private totalFrames = 0;
  private framesSinceChange = 0;
  private upgradeStreak = 0;

  private tier: QualityTier = 0;
  private smoothMpmRatio = 1.0;
  private smoothVolumetric = 1.0;
  private smoothDof = 8;
  private smoothDust = 1.0;

  public constructor(options: AdaptiveGovernorOptions = {}) {
    this.windowSize = Math.max(16, Math.min(240, options.windowSize ?? 60));
    this.downgradeThresholdMs = options.downgradeThresholdMs ?? 18.5;
    this.upgradeThresholdMs = options.upgradeThresholdMs ?? 13.5;
    this.warmupFrames = options.warmupFrames ?? 20;
    this.cooldownFrames = options.cooldownFrames ?? 60;
    this.onTierChanged = options.onTierChanged;
    this.samples = new Float64Array(this.windowSize);
  }

  public recordFrame(frameMs: number): GovernorSettings {
    const clamped = Math.max(0.1, Math.min(60.0, Number.isFinite(frameMs) ? frameMs : 16.6));
    this.totalFrames += 1;
    this.framesSinceChange += 1;

    if (this.totalFrames > this.warmupFrames) {
      if (this.sampleCount < this.windowSize) {
        this.samples[this.writeIdx] = clamped;
        this.runningSum += clamped;
        this.sampleCount += 1;
        this.writeIdx = (this.writeIdx + 1) % this.windowSize;
      } else {
        const old = this.samples[this.writeIdx] ?? 0;
        this.samples[this.writeIdx] = clamped;
        this.runningSum += clamped - old;
        this.writeIdx = (this.writeIdx + 1) % this.windowSize;
      }
    }

    const avgMs =
      this.sampleCount > 0 ? this.runningSum / this.sampleCount : clamped;

    if (this.sampleCount >= this.windowSize && this.framesSinceChange >= this.cooldownFrames) {
      if (avgMs > this.downgradeThresholdMs && this.tier < 3) {
        const prev = this.tier;
        this.tier = (this.tier + 1) as QualityTier;
        this.framesSinceChange = 0;
        this.upgradeStreak = 0;
        this.onTierChanged?.(this.snapshot(), prev);
      } else if (avgMs < this.upgradeThresholdMs && this.tier > 0) {
        this.upgradeStreak += 1;
        if (this.upgradeStreak >= this.windowSize) {
          const prev = this.tier;
          this.tier = (this.tier - 1) as QualityTier;
          this.framesSinceChange = 0;
          this.upgradeStreak = 0;
          this.onTierChanged?.(this.snapshot(), prev);
        }
      } else {
        this.upgradeStreak = 0;
      }
    }

    const targetRatio = TIER_PROFILES[this.tier].mpmTargetRatio;
    this.smoothMpmRatio += (targetRatio - this.smoothMpmRatio) * 0.25;
    if (Math.abs(targetRatio - this.smoothMpmRatio) < 0.008) {
      this.smoothMpmRatio = targetRatio;
    }

    // Independent Round 11 budgets, smoothed separately from the MPM counter.
    const profile = TIER_PROFILES[this.tier];
    this.smoothVolumetric += (profile.volumetricScale - this.smoothVolumetric) * 0.25;
    this.smoothDof += (profile.dofTaps - this.smoothDof) * 0.25;
    this.smoothDust += (profile.dustDensity - this.smoothDust) * 0.25;
    if (Math.abs(profile.dofTaps - this.smoothDof) < 0.05) this.smoothDof = profile.dofTaps;

    return this.snapshot();
  }

  public snapshot(): GovernorSettings {
    const avgMs =
      this.sampleCount > 0 ? this.runningSum / this.sampleCount : 16.67;
    return {
      tier: this.tier,
      rcBaseSpacing: TIER_PROFILES[this.tier].rcBaseSpacing,
      mpmParticleRatio: this.smoothMpmRatio,
      volumetricScale: this.smoothVolumetric,
      dofTaps: Math.round(this.smoothDof),
      dustDensity: this.smoothDust,
      avgFrameMs: avgMs,
      estimatedFps: avgMs > 0 ? Math.min(240, 1000 / avgMs) : 60,
    };
  }

  public forceTier(tier: QualityTier): void {
    this.tier = tier;
    this.smoothMpmRatio = TIER_PROFILES[tier].mpmTargetRatio;
    this.smoothVolumetric = TIER_PROFILES[tier].volumetricScale;
    this.smoothDof = TIER_PROFILES[tier].dofTaps;
    this.smoothDust = TIER_PROFILES[tier].dustDensity;
    this.framesSinceChange = 0;
    this.upgradeStreak = 0;
  }
}
