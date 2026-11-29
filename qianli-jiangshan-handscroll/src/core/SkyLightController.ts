import {
  CIRCADIAN_OKLAB_STOPS,
  WEATHER_MODES,
  computeLocalTimeOfDay,
  evaluateCircadianState,
  type InterpolatedCircadianState,
  type WeatherModeId,
} from '../config/oklabPalette';

export class SkyLightController {
  public timeOfDay: number;
  public targetTimeOfDay: number;
  public weatherMoisture = 0.14;
  public targetMoisture = 0.14;
  public activeWeatherId: WeatherModeId = 'clear';
  public isDraggingSky = false;

  private readonly haloEl: HTMLDivElement;
  private dragPointerId: number | null = null;
  private lastEvaluated: InterpolatedCircadianState;
  private nightVisitSeconds = 0;
  private rainVisitSeconds = 0;
  private mistVisitSeconds = 0;

  constructor(container: HTMLElement) {
    // 天人合一：依据观者本地真实时刻校准初次开卷天光
    const initial = computeLocalTimeOfDay();
    this.timeOfDay = initial;
    this.targetTimeOfDay = initial;
    this.lastEvaluated = evaluateCircadianState(initial);

    // 掌中日月：触及屏幕最上缘 10% 天际时浮现的一缕极淡金丝光晕
    this.haloEl = document.createElement('div');
    this.haloEl.className = 'sky-filament-halo';
    this.haloEl.setAttribute('aria-hidden', 'true');
    container.appendChild(this.haloEl);
  }

  public setTimePreset(id: 'dawn' | 'noon' | 'dusk' | 'night'): void {
    const stop = CIRCADIAN_OKLAB_STOPS.find((s) => s.id === id);
    if (stop) {
      this.targetTimeOfDay = stop.timeOfDay;
    }
  }

  public setWeatherPreset(id: WeatherModeId): void {
    const mode = WEATHER_MODES.find((w) => w.id === id);
    if (mode) {
      this.activeWeatherId = id;
      this.targetMoisture = mode.moisture;
    }
  }

  public tryBeginSkyDrag(pointerId: number, clientX: number, clientY: number, viewportW: number, viewportH: number): boolean {
    if (clientY > viewportH * 0.10) return false;
    this.isDraggingSky = true;
    this.dragPointerId = pointerId;
    this.updateSkyFromX(clientX, viewportW);
    this.haloEl.classList.add('is-active');
    return true;
  }

  public moveSkyDrag(pointerId: number, clientX: number, viewportW: number): boolean {
    if (!this.isDraggingSky || this.dragPointerId !== pointerId) return false;
    this.updateSkyFromX(clientX, viewportW);
    return true;
  }

  public endSkyDrag(pointerId: number): void {
    if (this.dragPointerId === pointerId) {
      this.isDraggingSky = false;
      this.dragPointerId = null;
      this.haloEl.classList.remove('is-active');
    }
  }

  private updateSkyFromX(clientX: number, viewportW: number): void {
    const x01 = Math.max(0, Math.min(1, clientX / Math.max(1, viewportW)));
    // 左(0.18 晓) -> 中(0.50 午) -> 右偏暮(0.76 暮) -> 极右(0.98 夜)
    this.targetTimeOfDay = 0.16 + x01 * 0.82;
    this.haloEl.style.left = `${x01 * 100}%`;
  }

  public update(dtSec: number): InterpolatedCircadianState {
    const dt = Math.max(0.001, Math.min(0.16, dtSec));
    // 东方呼吸平滑天光过渡（兼顾 60fps 硬件与低帧率软件 WebGL）
    const rate = this.isDraggingSky ? 7.0 : 3.8;
    const diff = this.targetTimeOfDay - this.timeOfDay;
    this.timeOfDay += diff * (1 - Math.exp(-dt * rate));

    this.weatherMoisture += (this.targetMoisture - this.weatherMoisture) * (1 - Math.exp(-dt * 3.0));

    if (this.timeOfDay > 0.85 || this.timeOfDay < 0.14) this.nightVisitSeconds += dt;
    if (this.weatherMoisture > 0.65) this.rainVisitSeconds += dt;
    else if (this.weatherMoisture > 0.30) this.mistVisitSeconds += dt;

    this.lastEvaluated = evaluateCircadianState(this.timeOfDay);
    return this.lastEvaluated;
  }

  public isNight(): boolean {
    return this.lastEvaluated.nightLampIntensity > 0.45;
  }

  public getActiveCircadianId(): 'dawn' | 'noon' | 'dusk' | 'night' {
    let best = CIRCADIAN_OKLAB_STOPS[0];
    let bestD = Infinity;
    for (const s of CIRCADIAN_OKLAB_STOPS) {
      const d = Math.abs(s.timeOfDay - this.timeOfDay);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best.id;
  }

  public getBehaviorTelemetry(): { nightSec: number; rainSec: number; mistSec: number } {
    return {
      nightSec: this.nightVisitSeconds,
      rainSec: this.rainVisitSeconds,
      mistSec: this.mistVisitSeconds,
    };
  }

  public dispose(): void {
    this.haloEl.remove();
  }
}
