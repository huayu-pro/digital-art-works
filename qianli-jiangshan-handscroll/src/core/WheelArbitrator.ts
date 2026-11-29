// 第九轮：触控板自然惯性与步进鼠标滚轮智能仲裁器（零外部过时依赖，防回弹与双倍加速）

export interface WheelArbitrationResult {
  deltaProgress: number;
  isIntentional: boolean;
  isZoomGesture: boolean;
  deltaZoom: number;
}

export class WheelArbitrator {
  private readonly history: Float64Array = new Float64Array(8);
  private historyIdx = 0;
  private lastEventTime = 0;
  private prevAbsDelta = 0;

  public arbitrate(
    deltaX: number,
    deltaY: number,
    shiftKey: boolean,
    ctrlKey: boolean,
    nowMs: number = performance.now()
  ): WheelArbitrationResult {
    const dt = nowMs - this.lastEventTime;
    this.lastEventTime = nowMs;

    // Shift + Wheel or pinch-ctrl wheel maps to free Z-axis depth exploration
    if (shiftKey || ctrlKey) {
      return {
        deltaProgress: 0,
        isIntentional: true,
        isZoomGesture: true,
        deltaZoom: Math.max(-0.45, Math.min(0.45, deltaY * 0.0022)),
      };
    }

    // Primary horizontal scroll gesture (or vertical wheel mapped to right->left scroll unfolding)
    const rawDelta = Math.abs(deltaX) > Math.abs(deltaY) * 1.15 ? -deltaX : deltaY;
    const absDelta = Math.abs(rawDelta);

    // Detect macOS trackpad decaying inertia tail: rapid cadence (< 45ms) + monotonic decay
    const isDecayingTail = dt < 45 && absDelta > 0 && absDelta < this.prevAbsDelta * 0.94 && absDelta < 18;
    this.prevAbsDelta = absDelta;

    this.history[this.historyIdx] = absDelta;
    this.historyIdx = (this.historyIdx + 1) % this.history.length;

    if (isDecayingTail) {
      return {
        deltaProgress: rawDelta * 0.000018,
        isIntentional: false,
        isZoomGesture: false,
        deltaZoom: 0,
      };
    }

    // Clamp single mouse wheel notch so scrolling stays unhurried and silk-smooth across the full 23:1 scroll
    const clamped = Math.max(-160, Math.min(160, rawDelta));
    return {
      deltaProgress: clamped * 0.000068,
      isIntentional: true,
      isZoomGesture: false,
      deltaZoom: 0,
    };
  }
}
