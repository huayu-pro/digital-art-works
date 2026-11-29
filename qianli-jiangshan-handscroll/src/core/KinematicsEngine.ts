// 第九轮：帧率无关固定子步长 RK4 四阶龙格-库塔物理内核、动量抛掷、轻帛剪切波与 4 秒「无为坐忘」状态机

export const FIXED_PHYSICS_DT = 1 / 120;

/** 纯函数：四阶龙格-库塔二阶弹簧阻尼步进（零 GC，写入预分配 Float32Array[2]） */
export function stepRK4(
  x: number,
  v: number,
  target: number,
  k: number,
  c: number,
  dt: number,
  out: Float32Array
): void {
  const k1x = v;
  const k1v = k * (target - x) - c * v;

  const k2x = v + 0.5 * dt * k1v;
  const k2v = k * (target - (x + 0.5 * dt * k1x)) - c * k2x;

  const k3x = v + 0.5 * dt * k2v;
  const k3v = k * (target - (x + 0.5 * dt * k2x)) - c * k3x;

  const k4x = v + dt * k3v;
  const k4v = k * (target - (x + dt * k3x)) - c * k4x;

  out[0] = x + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
  out[1] = v + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
}

export class KinematicsEngine {
  public progress = 0.04;      // 0.0=卷首最右 -> 1.0=卷尾最左
  public targetProgress = 0.04;
  public velocity = 0.0;
  public shearWave = 0.0;      // Z3 真丝轻帛微颤（严格 <= 0.010）
  public stillnessFactor = 0.0; // 0..1 四秒「无为坐忘」静观度
  public autoCruise = true;    // 极缓默认「行舟」

  private accumulator = 0;
  private idleSeconds = 0;
  private isDragging = false;
  private readonly rk4Out = new Float32Array(2);
  private readonly stiffness = 24.0;
  private readonly damping = 10.6;
  private readonly cruiseSpeed = 0.0014; // 悠缓扁舟行进速度（适配23:1完整11.9米长卷）

  public markUserActivity(): void {
    this.idleSeconds = 0;
  }

  public setAutoCruise(enabled: boolean): void {
    this.autoCruise = enabled;
    this.markUserActivity();
  }

  public toggleAutoCruise(): boolean {
    this.autoCruise = !this.autoCruise;
    this.markUserActivity();
    return this.autoCruise;
  }

  public beginDrag(): void {
    this.isDragging = true;
    this.autoCruise = false;
    this.markUserActivity();
  }

  public dragBy(deltaProgress: number): void {
    this.targetProgress = Math.max(0, Math.min(1, this.targetProgress + deltaProgress));
    this.markUserActivity();
  }

  public endDrag(releaseVelocity: number): void {
    this.isDragging = false;
    const clampedVel = Math.max(-0.55, Math.min(0.55, releaseVelocity));
    this.velocity += clampedVel * 0.45;
    this.targetProgress = Math.max(0, Math.min(1, this.targetProgress + clampedVel * 0.24));
    this.markUserActivity();
  }

  public nudgeProgress(delta: number, disableCruise = true): void {
    if (disableCruise) this.autoCruise = false;
    this.targetProgress = Math.max(0, Math.min(1, this.targetProgress + delta));
    this.markUserActivity();
  }

  public jumpToProgress(target: number): void {
    this.autoCruise = false;
    this.targetProgress = Math.max(0, Math.min(1, target));
    this.markUserActivity();
  }

  /** 固定 120Hz 子步 RK4 推进（保证 60/120/240Hz 手感完全一致，零堆分配） */
  public update(dtSec: number, isActiveScroll: boolean, isDiving: boolean): void {
    const safeDt = Math.max(0, Math.min(0.08, dtSec));

    if (isActiveScroll && this.autoCruise && !this.isDragging && !isDiving) {
      this.targetProgress = Math.min(0.985, this.targetProgress + this.cruiseSpeed * safeDt);
      if (this.targetProgress >= 0.984) {
        this.autoCruise = false;
      }
    }

    this.accumulator += safeDt;
    while (this.accumulator >= FIXED_PHYSICS_DT) {
      stepRK4(
        this.progress,
        this.velocity,
        this.targetProgress,
        this.stiffness,
        this.damping,
        FIXED_PHYSICS_DT,
        this.rk4Out
      );
      this.progress = Math.max(0, Math.min(1, this.rk4Out[0]));
      this.velocity = this.rk4Out[1];
      this.accumulator -= FIXED_PHYSICS_DT;
    }

    // 轻帛微颤剪切波：随瞬时速度柔和兴起、停手弹簧回平，严格上限 <= 0.010
    const targetShear = Math.max(-0.010, Math.min(0.010, this.velocity * 0.048));
    const shearAlpha = 1 - Math.exp(-safeDt * 6.5);
    this.shearWave += (targetShear - this.shearWave) * shearAlpha;

    // 四秒「无为坐忘」状态机（仅在正式赏卷态且未拖拽时累计）
    if (isActiveScroll && !this.isDragging && !isDiving) {
      this.idleSeconds += safeDt;
    } else {
      this.idleSeconds = 0;
    }

    const stillnessTarget = this.idleSeconds >= 4.0 ? 1.0 : 0.0;
    const stillRate = stillnessTarget > this.stillnessFactor ? 0.55 : 2.6;
    this.stillnessFactor += (stillnessTarget - this.stillnessFactor) * (1 - Math.exp(-safeDt * stillRate));
  }
}
