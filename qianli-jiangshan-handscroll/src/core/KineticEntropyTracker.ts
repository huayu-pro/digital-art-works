// 第八轮：5秒滑动窗口行为动能熵传感器（tau=2.2s 强阻尼驱动禅宗「见山三重境」）

export class KineticEntropyTracker {
  private readonly ringSize = 60;
  private readonly samples = new Float32Array(60);
  private readonly timestamps = new Float64Array(60);
  private cursor = 0;
  private smoothedEntropy = 0;
  private totalSamples = 0;
  private cumulativeEntropy = 0;

  /** 记录瞬时操作速率或拖拽加速度（零堆分配） */
  public recordImpulse(magnitude: number, nowSec: number): void {
    const clamped = Math.max(0, Math.min(4.0, magnitude));
    this.samples[this.cursor] = clamped;
    this.timestamps[this.cursor] = nowSec;
    this.cursor = (this.cursor + 1) % this.ringSize;
  }

  /** 每帧以 tau = 2.2s 一阶强阻尼平滑更新 uEntropy (0..1) */
  public update(dt: number, nowSec: number, scrollVelocity: number): number {
    const windowSec = 5.0;
    let sum = 0;
    for (let i = 0; i < this.ringSize; i++) {
      if (nowSec - this.timestamps[i] <= windowSec) {
        sum += this.samples[i];
      }
    }

    const speedEnergy = Math.min(1.0, Math.abs(scrollVelocity) * 6.5);
    const rawTarget = Math.min(1.0, sum * 0.08 + speedEnergy * 0.72);

    // 强阻尼时间常数 tau = 2.2s 绝不闪烁画面色相
    const alpha = 1 - Math.exp(-Math.max(0, dt) / 2.2);
    this.smoothedEntropy += (rawTarget - this.smoothedEntropy) * alpha;
    this.smoothedEntropy = Math.max(0, Math.min(1, this.smoothedEntropy));

    this.totalSamples++;
    this.cumulativeEntropy += this.smoothedEntropy;
    return this.smoothedEntropy;
  }

  public getEntropy(): number {
    return this.smoothedEntropy;
  }

  public getAverageEntropy(): number {
    return this.totalSamples > 0 ? this.cumulativeEntropy / this.totalSamples : 0;
  }
}
