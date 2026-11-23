import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, lerp } from '@/lib/math';
import {
  useMindscapeStore,
  type BreathErrorKey,
  type BreathMode,
  type BreathPhase,
} from '@/store/useMindscapeStore';

/** 触发“静默礼赞（John Cage 4′33″）”所需的连续绝对静默时长（秒） */
export const DEEP_SILENCE_THRESHOLD_SEC = 4.0;

/** 麦克风低中频气流（60Hz–1400Hz）最小持续窗与静默声压阈值 */
const SILENCE_RMS_THRESHOLD = 0.015;
const MIC_AIRFLOW_MIN_SUSTAIN_SEC = 0.09;

export interface BreathDebugState {
  mode: BreathMode;
  phase: BreathPhase;
  micActive: boolean;
  micTracksAlive: number;
  stoppedTracksCount: number;
  lowMidEnergy: number;
  rmsLevel: number;
  noiseFloor: number;
  airflow: number;
  mist: number;
  inhaleCharge: number;
  silenceDurationSec: number;
  isDeepSilence: boolean;
  spaceSubstituteActive: boolean;
}

declare global {
  interface Window {
    __QIWU_BREATH__?: BreathDebugState;
  }
}

function isInteractiveKeyTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A'
  ) {
    return true;
  }
  const role = target.getAttribute('role');
  return role === 'button' || role === 'slider' || role === 'menuitem';
}

/**
 * 具身呼吸与房间静默感知引擎（BreathSensorEngine — 严格本地与隐私优先）
 * - 零录音、零存储、零上传：仅实时读取 AnalyserNode 低中频音量包络与 RMS 声压
 * - 双态诗意映射：
 *   1) 轻吹/深呼气（60Hz–1400Hz 持续风噪包络）：吹散 WebGL 宣纸墨迹与第二幕失焦雾气、柔和抬升 tension、浮现玻璃哈气微光
 *   2) 绝对静默（连续 >= 4.0s 低声压）：触发约翰·凯奇《4分33秒》“静默礼赞”
 * - 无障碍完整替身：长按 Space（空格键）模拟吸气屏息，松开触发完整呼气气流包络
 * - 硬件权限保护：关闭开关、切离或卸载页面时立即调用 track.stop() 彻底释放指示灯
 */
class BreathSensorEngine {
  private ctx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private muteGain: GainNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Float32Array<ArrayBuffer> | null = null;

  private mode: BreathMode = 'dormant';
  private phase: BreathPhase = 'idle';
  private stoppedTracksCount = 0;

  // 麦克风包络状态
  private noiseFloor = 0.008;
  private sustainSec = 0;
  private lastLowMidEnergy = 0;
  private lastRmsLevel = 0;

  // 空格键无障碍替身状态
  private spaceHeld = false;
  private inhaleCharge = 0;
  private synthExhaleTimer = 0;
  private synthExhaleDuration = 2.25;
  private synthExhalePeak = 0;

  // 平滑输出量
  private airflow = 0;
  private mist = 0;
  private silenceDurationSec = 0;
  private isDeepSilence = false;
  private tensionNudgeAccum = 0;
  private interactingWithBreath = false;

  private lastDebugMs = 0;
  private lastStepWallMs = 0;
  private listenersAttached = false;

  constructor() {
    this.publishDebug(true);
  }

  public attachGlobalListeners(): () => void {
    if (typeof window === 'undefined' || this.listenersAttached) {
      return () => undefined;
    }
    this.listenersAttached = true;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== ' ') return;
      if (!atmosphereBridge.preloaderRevealed) return;
      if (isInteractiveKeyTarget(event.target)) return;
      // 麦克风模式下若正在主动采样，依然允许空格作为补充静息替身或仅在非麦克风时接管
      if (this.mode === 'mic-active') return;

      event.preventDefault();
      if (event.repeat || this.spaceHeld) return;

      this.beginSpaceInhale();
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== ' ') return;
      if (!this.spaceHeld) return;

      event.preventDefault();
      this.releaseSpaceExhale();
    };

    const handleBlur = () => {
      if (this.spaceHeld) {
        this.releaseSpaceExhale();
      }
    };

    const handlePageHide = () => {
      this.stopMicTracks();
      if (this.mode === 'mic-active') {
        this.setModeAndSync('dormant');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      this.listenersAttached = false;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      this.dispose();
    };
  }

  public openConsentPrompt(): void {
    if (this.mode === 'mic-active' || this.mode === 'space-active') {
      this.disable();
      return;
    }
    if (this.mode === 'prompting') {
      this.setModeAndSync('dormant');
      return;
    }
    this.setModeAndSync('prompting');
  }

  public closeConsentPrompt(): void {
    if (this.mode === 'prompting') {
      this.setModeAndSync('dormant');
    }
  }

  public enableSpaceSubstitute(): void {
    this.stopMicTracks();
    this.silenceDurationSec = 0;
    this.isDeepSilence = false;
    this.setModeAndSync('space-active');
    this.publishDebug(true);
  }

  /**
   * 仅在用户显式同意后调用：接入本地麦克风 AnalyserNode，绝不录音、绝不连接扬声器
   */
  public async enableMicrophone(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.setModeAndSync('space-active', 'noMicApi');
      return false;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.setModeAndSync('space-active', 'noAudioCtx');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;

      // 静音汇流结点（严格增益 0，确保 AnalyserNode 持续拉取帧且绝不产生扬声器回授）
      const muteGain = ctx.createGain();
      muteGain.gain.setValueAtTime(0, ctx.currentTime);

      source.connect(analyser);
      analyser.connect(muteGain);
      muteGain.connect(ctx.destination);

      this.ctx = ctx;
      this.mediaStream = stream;
      this.sourceNode = source;
      this.analyser = analyser;
      this.muteGain = muteGain;
      this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.timeBins = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

      this.noiseFloor = 0.008;
      this.sustainSec = 0;
      this.silenceDurationSec = 0;
      this.isDeepSilence = false;
      this.spaceHeld = false;
      this.inhaleCharge = 0;
      this.synthExhaleTimer = 0;

      this.setModeAndSync('mic-active', null);
      this.publishDebug(true);
      return true;
    } catch {
      this.stopMicTracks();
      this.setModeAndSync('space-active', 'permissionDenied');
      this.publishDebug(true);
      return false;
    }
  }

  public disable(): void {
    this.stopMicTracks();
    this.spaceHeld = false;
    this.inhaleCharge = 0;
    this.synthExhaleTimer = 0;
    this.synthExhalePeak = 0;
    this.airflow = 0;
    this.mist = 0;
    this.sustainSec = 0;
    this.silenceDurationSec = 0;
    this.isDeepSilence = false;
    this.phase = 'idle';
    atmosphereBridge.breathAirflow = 0;
    atmosphereBridge.breathMist = 0;
    atmosphereBridge.breathInhaleCharge = 0;
    atmosphereBridge.silenceDurationSec = 0;
    this.syncSilenceState(false);
    this.setBreathInteraction(false);
    this.setModeAndSync('dormant', null);
    this.publishDebug(true);
  }

  public dispose(): void {
    this.disable();
  }

  /**
   * 立即遍历并停止全部 MediaStreamTrack，确保浏览器录音硬件指示灯瞬间熄灭
   */
  private stopMicTracks(): void {
    if (this.mediaStream) {
      const tracks = this.mediaStream.getTracks();
      for (let i = 0; i < tracks.length; i++) {
        try {
          tracks[i].stop();
          this.stoppedTracksCount += 1;
        } catch {
          // 忽略已停止轨道异常
        }
      }
      this.mediaStream = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // 忽略
      }
      this.sourceNode = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // 忽略
      }
      this.analyser = null;
    }

    if (this.muteGain) {
      try {
        this.muteGain.disconnect();
      } catch {
        // 忽略
      }
      this.muteGain = null;
    }

    if (this.ctx) {
      const closing = this.ctx;
      this.ctx = null;
      if (closing.state !== 'closed') {
        void closing.close().catch(() => undefined);
      }
    }

    this.freqBins = null;
    this.timeBins = null;
    this.lastLowMidEnergy = 0;
    this.lastRmsLevel = 0;
  }

  private beginSpaceInhale(): void {
    if (this.mode === 'dormant' || this.mode === 'prompting') {
      this.setModeAndSync('space-active', null);
    }
    this.spaceHeld = true;
    this.synthExhaleTimer = 0;
    this.silenceDurationSec = 0;
    if (this.isDeepSilence) {
      this.isDeepSilence = false;
      this.syncSilenceState(false);
    }
    this.setBreathInteraction(true);
    this.updatePhase('inhaling');
    this.publishDebug(true);
  }

  private releaseSpaceExhale(): void {
    if (!this.spaceHeld) return;
    this.spaceHeld = false;
    const depth = clamp(0.46 + this.inhaleCharge * 0.54, 0.46, 1.0);
    this.inhaleCharge = 0;
    this.synthExhalePeak = depth;
    this.synthExhaleDuration = lerp(1.9, 2.65, depth);
    this.synthExhaleTimer = this.synthExhaleDuration;
    this.silenceDurationSec = 0;
    this.updatePhase('exhaling');
    this.publishDebug(true);
  }

  private setModeAndSync(nextMode: BreathMode, error: BreathErrorKey | null = null): void {
    this.mode = nextMode;
    const store = useMindscapeStore.getState();
    if (store.breathMode !== nextMode || store.breathError !== error) {
      store.setBreathMode(nextMode, error);
    }
  }

  private updatePhase(nextPhase: BreathPhase): void {
    if (this.phase === nextPhase) return;
    this.phase = nextPhase;
    const store = useMindscapeStore.getState();
    if (store.breathPhase !== nextPhase) {
      store.setBreathPhase(nextPhase);
    }
  }

  private syncSilenceState(silent: boolean): void {
    atmosphereBridge.isDeepSilence = silent;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('qiwu-silence-homage', silent);
    }
    const store = useMindscapeStore.getState();
    if (store.isDeepSilence !== silent) {
      store.setDeepSilence(silent);
    }
  }

  private setBreathInteraction(active: boolean): void {
    if (this.interactingWithBreath === active) return;
    this.interactingWithBreath = active;
    const store = useMindscapeStore.getState();
    if (active) {
      store.beginUserInteraction('breath');
    } else {
      store.endUserInteraction('breath');
    }
  }

  /**
   * 每帧由 Ticker 推进：测度本地麦克风气流/静默或空格键替身包络，并写入 atmosphereBridge
   */
  public step(dtSec: number): void {
    const nowWallMs = performance.now();
    const rawWallDt =
      this.lastStepWallMs > 0 ? (nowWallMs - this.lastStepWallMs) / 1000 : dtSec;
    this.lastStepWallMs = nowWallMs;
    const wallDt = clamp(rawWallDt, 0.004, 0.35);
    let targetAirflow = 0;

    // 1. 麦克风模式：实时分析低中频风噪（60Hz–1400Hz）与 RMS 环境声压
    if (this.mode === 'mic-active' && this.analyser && this.freqBins && this.timeBins && this.ctx) {
      this.analyser.getByteFrequencyData(this.freqBins);
      this.analyser.getFloatTimeDomainData(this.timeBins);

      // 计算时域 RMS 声压
      let sqSum = 0;
      for (let i = 0; i < this.timeBins.length; i++) {
        const s = this.timeBins[i];
        sqSum += s * s;
      }
      const rms = Math.sqrt(sqSum / Math.max(this.timeBins.length, 1));
      this.lastRmsLevel = rms;

      // 提取低中频段（60Hz ~ 1400Hz）平均能量包络
      const nyquist = this.ctx.sampleRate * 0.5;
      const binCount = this.freqBins.length;
      const minBin = Math.max(1, Math.floor((60 / nyquist) * binCount));
      const maxBin = Math.min(binCount - 1, Math.ceil((1400 / nyquist) * binCount));

      let bandSum = 0;
      let bandCount = 0;
      for (let b = minBin; b <= maxBin; b++) {
        bandSum += this.freqBins[b] / 255;
        bandCount += 1;
      }
      const lowMidEnergy = bandCount > 0 ? bandSum / bandCount : 0;
      this.lastLowMidEnergy = lowMidEnergy;

      // 缓慢自适应背景噪声底噪
      if (lowMidEnergy < this.noiseFloor * 1.6) {
        this.noiseFloor = lerp(this.noiseFloor, clamp(lowMidEnergy, 0.003, 0.045), wallDt * 1.4);
      }

      const breathGate = Math.max(this.noiseFloor * 2.25, 0.036);
      if (lowMidEnergy > breathGate) {
        this.sustainSec += wallDt;
        if (this.sustainSec >= MIC_AIRFLOW_MIN_SUSTAIN_SEC) {
          targetAirflow = clamp((lowMidEnergy - breathGate) / 0.24, 0.14, 1.0);
        }
      } else {
        this.sustainSec = Math.max(0, this.sustainSec - wallDt * 2.8);
      }

      // 连续 4s 绝对静默判定（采用真实墙钟计时，声压低于阈值且无呼气）
      const silenceGate = Math.max(SILENCE_RMS_THRESHOLD, this.noiseFloor * 1.35);
      const userQuiet =
        !useMindscapeStore.getState().isUserInteracting &&
        Math.abs(atmosphereBridge.scrollVelocity) < 0.01;
      if (rms < silenceGate && targetAirflow < 0.04 && userQuiet) {
        this.silenceDurationSec += wallDt;
      } else {
        this.silenceDurationSec = 0;
      }
    } else if (this.mode === 'space-active') {
      // 2. 空格键替身模式：长按吸气屏息，松开自然呼气，静置 4s 亦可体会静默礼赞
      if (this.spaceHeld) {
        this.inhaleCharge = clamp(this.inhaleCharge + wallDt / 0.72, 0, 1);
        this.silenceDurationSec = 0;
      } else if (this.synthExhaleTimer > 0) {
        this.synthExhaleTimer = Math.max(0, this.synthExhaleTimer - wallDt);
        const progress = 1 - this.synthExhaleTimer / Math.max(this.synthExhaleDuration, 0.1);
        // 前段迅速冲起吹拂，后段如余息般悠长收束
        const bell = Math.sin(Math.pow(progress, 0.52) * Math.PI);
        targetAirflow = clamp(bell * this.synthExhalePeak, 0, 1);
        this.silenceDurationSec = 0;
      } else {
        const userQuiet =
          !useMindscapeStore.getState().isUserInteracting &&
          Math.abs(atmosphereBridge.scrollVelocity) < 0.01 &&
          atmosphereBridge.speed < 0.03 &&
          this.airflow < 0.06;
        if (userQuiet) {
          this.silenceDurationSec += wallDt;
        } else if (Math.abs(atmosphereBridge.scrollVelocity) > 0.03 || atmosphereBridge.speed > 0.06) {
          this.silenceDurationSec = 0;
        }
      }
    } else {
      this.silenceDurationSec = 0;
      this.inhaleCharge = 0;
      this.synthExhaleTimer = 0;
    }

    // 平滑气流强度与玻璃哈气退散微光
    const airRate = targetAirflow > this.airflow ? 10.5 : 3.2;
    this.airflow += (targetAirflow - this.airflow) * (1 - Math.exp(-airRate * wallDt));
    if (this.airflow < 0.004 && targetAirflow === 0) {
      this.airflow = 0;
    }

    // 玻璃哈气：呼气时凝结上升，停息后 ~2.8s 缓缓蒸发退散
    if (this.airflow > 0.05) {
      const targetMist = clamp(0.35 + this.airflow * 0.65, 0, 1);
      this.mist += (targetMist - this.mist) * (1 - Math.exp(-5.8 * wallDt));
    } else {
      this.mist *= Math.exp(-0.82 * wallDt);
      if (this.mist < 0.004) this.mist = 0;
    }

    // 呼气期间柔和抬升张力 tension
    const store = useMindscapeStore.getState();
    if (this.airflow > 0.06 && !store.isTensionLocked) {
      this.setBreathInteraction(true);
      if (store.targetTension < 0.86) {
        this.tensionNudgeAccum += wallDt * this.airflow * 0.32;
        if (this.tensionNudgeAccum >= 0.0025) {
          const stepDelta = Math.min(this.tensionNudgeAccum, 0.86 - store.targetTension);
          this.tensionNudgeAccum = 0;
          if (stepDelta > 0.0005) {
            store.nudgeTension(stepDelta);
          }
        }
      }
    } else if (!this.spaceHeld) {
      this.tensionNudgeAccum = 0;
      this.setBreathInteraction(false);
    }

    // 更新静默礼赞判定
    const nextDeepSilence =
      (this.mode === 'mic-active' || this.mode === 'space-active') &&
      this.silenceDurationSec >= DEEP_SILENCE_THRESHOLD_SEC;
    if (nextDeepSilence !== this.isDeepSilence) {
      this.isDeepSilence = nextDeepSilence;
      this.syncSilenceState(nextDeepSilence);
    }

    // 更新宏观呼吸相位
    if (this.spaceHeld) {
      this.updatePhase('inhaling');
    } else if (this.airflow > 0.04) {
      this.updatePhase('exhaling');
    } else if (this.isDeepSilence) {
      this.updatePhase('silence');
    } else {
      this.updatePhase('idle');
    }

    // 零重渲染写入 atmosphereBridge
    atmosphereBridge.breathAirflow = this.airflow;
    atmosphereBridge.breathMist = this.mist;
    atmosphereBridge.breathInhaleCharge = this.inhaleCharge;
    atmosphereBridge.silenceDurationSec = this.silenceDurationSec;
    atmosphereBridge.breathOriginX = lerp(0.5, atmosphereBridge.mouseX, 0.35);
    atmosphereBridge.breathOriginY = lerp(0.46, atmosphereBridge.mouseY, 0.35);

    this.publishDebug(false);
  }

  private publishDebug(force: boolean): void {
    if (typeof window === 'undefined') return;
    const now = performance.now();
    if (!force && now - this.lastDebugMs < 90) return;
    this.lastDebugMs = now;

    const liveTracks = this.mediaStream
      ? this.mediaStream.getTracks().filter((t) => t.readyState === 'live').length
      : 0;

    window.__QIWU_BREATH__ = {
      mode: this.mode,
      phase: this.phase,
      micActive: this.mode === 'mic-active' && liveTracks > 0,
      micTracksAlive: liveTracks,
      stoppedTracksCount: this.stoppedTracksCount,
      lowMidEnergy: Number(this.lastLowMidEnergy.toFixed(4)),
      rmsLevel: Number(this.lastRmsLevel.toFixed(4)),
      noiseFloor: Number(this.noiseFloor.toFixed(4)),
      airflow: Number(this.airflow.toFixed(3)),
      mist: Number(this.mist.toFixed(3)),
      inhaleCharge: Number(this.inhaleCharge.toFixed(3)),
      silenceDurationSec: Number(this.silenceDurationSec.toFixed(2)),
      isDeepSilence: this.isDeepSilence,
      spaceSubstituteActive: this.mode === 'space-active',
    };
  }
}

export const breathSensorEngine = new BreathSensorEngine();
