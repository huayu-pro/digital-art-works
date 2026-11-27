import { useEffect } from 'react';
import gsap from 'gsap';
import {
  atmosphereBridge,
  computeLiminalFactor,
  publishPerfSnapshot,
  recordOscilloscopeSample,
} from '@/lib/atmosphereBridge';
import { resolveChronosProfile } from '@/lib/chronosResonance';
import { clamp, smoothstep } from '@/lib/math';
import { applyAtmosphereToRoot } from '@/lib/palette';
import { visitorConstellation } from '@/lib/visitorConstellation';
import {
  resolveGazePhase,
  TENSION_PRESETS,
  useMindscapeStore,
  type GazePhenomenologyPhase,
  type ResiduePole,
} from '@/store/useMindscapeStore';

const SHOCKWAVE_MAX_AGE = 2.4;

/**
 * 临界态活体微呼吸物理参数：
 * - 周期 8.47s（精准落在 7s~9s 区间，且与声景引擎 0.118Hz 呼吸 LFO 天然同频锁相）
 * - 振幅 ±0.018（于 0.42 处形成 0.402 ↔ 0.438 的有机拉锯，绝不越出 LIMINAL 边界）
 */
const BREATH_PERIOD_SEC = 8.47;
const BREATH_OMEGA = (Math.PI * 2) / BREATH_PERIOD_SEC;
const BREATH_AMPLITUDE = 0.018;
const BREATH_MIN_TENSION = 0.38;
const BREATH_MAX_TENSION = 0.46;

/**
 * 经历痕迹缓慢平复常数（约 45 秒半衰期：ln(2)/45 ≈ 0.0154），
 * 且一旦踏足两极，永远保留 >= 0.12 (沉渊) / >= 0.14 (炽烈) 的不可逆基底印记。
 */
const RESIDUE_DECAY_RATE = 0.0154;

function resolveResiduePoleFromBridge(): ResiduePole {
  const hasAbyss = atmosphereBridge.abyssPermanence >= 0.08 || atmosphereBridge.abyssResidue >= 0.12;
  const hasBloom = atmosphereBridge.bloomPermanence >= 0.08 || atmosphereBridge.bloomResidue >= 0.12;
  if (hasAbyss && hasBloom) return 'DUAL';
  if (hasBloom) return 'BLOOM';
  if (hasAbyss) return 'ABYSS';
  return 'NONE';
}

/**
 * 全局哲学物理阻尼与临界活体呼吸引擎：
 * - 利用 GSAP Ticker 进行帧率无关（delta-time normalized）的平滑阻尼插值
 * - 基准张力（baseTension）叠加临界区间 [0.38, 0.46] 极慢周期正弦呼吸（±0.018），一旦用户交互立即平滑让位
 * - 持续追踪访客潜入沉渊或破茧绽放的「不可逆经历痕迹（abyssResidue / bloomResidue）」
 * - 每帧同步驱动滚速衰减、幕间静默收敛系数、指针折射速度与冲击波计时，零重渲染写入 atmosphereBridge
 */
export function useTensionEngine(isPreloaderLocked = false): void {
  useEffect(() => {
    atmosphereBridge.preloaderRevealed = !isPreloaderLocked;
  }, [isPreloaderLocked]);

  useEffect(() => {
    const initial = useMindscapeStore.getState().tension;
    atmosphereBridge.tension = initial;
    atmosphereBridge.liminalFactor = computeLiminalFactor(initial);
    atmosphereBridge.breathOffset = 0;
    atmosphereBridge.breathEnvelope = 0;
    applyAtmosphereToRoot(initial);

    let lastCommitted = initial;
    let lastCommittedPole: ResiduePole = 'NONE';
    let baseTension = initial;
    let lastAppliedTension = initial;
    let breathPhase = 0;
    let breathEnvelope = 0;
    let keyPulseTimer: number | null = null;
    let lastPointerTime = performance.now();
    let lastRawClientX = -1;
    let lastRawClientY = -1;

    // 三阶运动学（速度 -> 加速度/曲率变化率 -> 加加速度 Jerk）滑动窗口状态
    let prevVx = 0;
    let prevVy = 0;
    let prevAx = 0;
    let prevAy = 0;
    let prevCurvature = 0;
    let lastCommittedEntropy = atmosphereBridge.visitorEntropy;
    let lastCommittedStillness = 0;
    let lastCommittedGazePhase: GazePhenomenologyPhase = 'neutral';
    let oscSampleAccumSec = 0;

    if (typeof window !== 'undefined') {
      window.__QIWU_SET_KINEMATICS__ = (
        entropy: number,
        stillnessDuration = 0,
        holdLockMs = 4000,
      ) => {
        const clampedE = clamp(entropy, 0, 1);
        const clampedS = Math.max(0, stillnessDuration);
        const phase = resolveGazePhase(clampedE, clampedS);
        atmosphereBridge.visitorEntropy = clampedE;
        atmosphereBridge.stillnessDuration = clampedS;
        atmosphereBridge.gazePhase = phase;
        atmosphereBridge.entropyOverrideUntilMs = performance.now() + holdLockMs;
        useMindscapeStore.getState().syncVisitorKinematics({
          visitorEntropy: Number(clampedE.toFixed(3)),
          stillnessDuration: Number(clampedS.toFixed(2)),
          gazePhase: phase,
        });
        publishPerfSnapshot();
      };
    }

    const pulseKeyboardInteraction = () => {
      const store = useMindscapeStore.getState();
      store.beginUserInteraction('keyboard');
      if (keyPulseTimer !== null) {
        window.clearTimeout(keyPulseTimer);
      }
      keyPulseTimer = window.setTimeout(() => {
        useMindscapeStore.getState().endUserInteraction('keyboard');
        keyPulseTimer = null;
      }, 650);
    };

    const handlePointerMove = (event: PointerEvent) => {
      const pixelDelta =
        lastRawClientX < 0
          ? 999
          : Math.hypot(event.clientX - lastRawClientX, event.clientY - lastRawClientY);
      if (pixelDelta < 1.1) {
        return;
      }
      lastRawClientX = event.clientX;
      lastRawClientY = event.clientY;

      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      const nx = clamp(event.clientX / vw, 0, 1);
      const ny = clamp(event.clientY / vh, 0, 1);

      const now = performance.now();
      const dt = Math.max((now - lastPointerTime) / 1000, 0.008);
      lastPointerTime = now;
      atmosphereBridge.lastPointerMoveMs = now;
      if (now >= atmosphereBridge.entropyOverrideUntilMs) {
        atmosphereBridge.stillnessDuration = 0;
      }

      const dx = nx - atmosphereBridge.targetMouseX;
      const dy = ny - atmosphereBridge.targetMouseY;
      atmosphereBridge.targetMouseX = nx;
      atmosphereBridge.targetMouseY = ny;

      const instVx = clamp(dx / dt, -5.5, 5.5);
      const instVy = clamp(dy / dt, -5.5, 5.5);
      atmosphereBridge.velX = atmosphereBridge.velX * 0.48 + instVx * 0.52;
      atmosphereBridge.velY = atmosphereBridge.velY * 0.48 + instVy * 0.52;
    };

    const handleWheelActivity = () => {
      const now = performance.now();
      atmosphereBridge.lastPointerMoveMs = now;
      if (now >= atmosphereBridge.entropyOverrideUntilMs) {
        atmosphereBridge.stillnessDuration = 0;
      }
    };

    const tick = (_time: number, deltaTime: number) => {
      const dt = Math.min(deltaTime / 1000, 0.05);

      // 1. 平滑指针位置与速度衰减（驱动水波折射与 RGB 色差）
      const mouseLerp = 1 - Math.exp(-11.0 * dt);
      atmosphereBridge.mouseX +=
        (atmosphereBridge.targetMouseX - atmosphereBridge.mouseX) * mouseLerp;
      atmosphereBridge.mouseY +=
        (atmosphereBridge.targetMouseY - atmosphereBridge.mouseY) * mouseLerp;

      const velDecay = Math.exp(-6.2 * dt);
      atmosphereBridge.velX *= velDecay;
      atmosphereBridge.velY *= velDecay;
      const targetSpeed = Math.hypot(atmosphereBridge.velX, atmosphereBridge.velY);
      const speedLerp = 1 - Math.exp(-9.0 * dt);
      atmosphereBridge.speed += (targetSpeed - atmosphereBridge.speed) * speedLerp;
      if (atmosphereBridge.speed < 0.001) {
        atmosphereBridge.speed = 0;
      }

      // 1.5 设计一：光标在留白区缓慢游走时，驱动暗房显影液冷暖色温交替相位
      const slowDriftWeight =
        smoothstep(0.01, 0.12, atmosphereBridge.speed) *
        (1 - smoothstep(0.65, 1.8, atmosphereBridge.speed));
      atmosphereBridge.developerPhase =
        (atmosphereBridge.developerPhase + dt * (0.28 + slowDriftWeight * 1.45)) % (Math.PI * 20);

      // 2. 平滑滚速衰减与幕间静默收敛阻尼
      atmosphereBridge.targetScrollVelocity *= Math.exp(-8.5 * dt);
      if (Math.abs(atmosphereBridge.targetScrollVelocity) < 0.001) {
        atmosphereBridge.targetScrollVelocity = 0;
      }
      const scrollLerp = 1 - Math.exp(-12.0 * dt);
      atmosphereBridge.scrollVelocity +=
        (atmosphereBridge.targetScrollVelocity - atmosphereBridge.scrollVelocity) * scrollLerp;
      if (Math.abs(atmosphereBridge.scrollVelocity) < 0.0015) {
        atmosphereBridge.scrollVelocity = 0;
      }

      const calmLerp = 1 - Math.exp(-7.5 * dt);
      atmosphereBridge.interActCalm +=
        (atmosphereBridge.targetInterActCalm - atmosphereBridge.interActCalm) * calmLerp;
      if (Math.abs(atmosphereBridge.targetInterActCalm - atmosphereBridge.interActCalm) < 0.0015) {
        atmosphereBridge.interActCalm = atmosphereBridge.targetInterActCalm;
      }

      // 3. 推进破茧冲击波计时
      if (atmosphereBridge.shockwaveAge >= 0) {
        atmosphereBridge.shockwaveAge += dt;
        if (atmosphereBridge.shockwaveAge > SHOCKWAVE_MAX_AGE) {
          atmosphereBridge.shockwaveAge = -1;
          atmosphereBridge.shockwaveStrength = 0;
        }
      }

      // 3.5 先锋跃迁一：三阶运动学测度（速度 -> 加速度/曲率变化率 -> 加加速度 Jerk）与心绪熵值引擎
      const vx = atmosphereBridge.velX;
      const vy = atmosphereBridge.velY;
      const instAx = clamp((vx - prevVx) / Math.max(dt, 0.004), -80, 80);
      const instAy = clamp((vy - prevVy) / Math.max(dt, 0.004), -80, 80);
      prevVx = vx;
      prevVy = vy;

      atmosphereBridge.kinematicAccX = atmosphereBridge.kinematicAccX * 0.52 + instAx * 0.48;
      atmosphereBridge.kinematicAccY = atmosphereBridge.kinematicAccY * 0.52 + instAy * 0.48;

      const ax = atmosphereBridge.kinematicAccX;
      const ay = atmosphereBridge.kinematicAccY;
      const jerkX = (ax - prevAx) / Math.max(dt, 0.004);
      const jerkY = (ay - prevAy) / Math.max(dt, 0.004);
      prevAx = ax;
      prevAy = ay;

      const rawJerkMag = Math.hypot(jerkX, jerkY);
      const normJerk = clamp(Math.tanh(rawJerkMag / 46.0), 0, 1);
      atmosphereBridge.kinematicJerk =
        atmosphereBridge.kinematicJerk * 0.55 + normJerk * 0.45;
      if (atmosphereBridge.kinematicJerk < 0.002) {
        atmosphereBridge.kinematicJerk = 0;
      }

      const spd = atmosphereBridge.speed;
      let curvature = 0;
      if (spd > 0.032) {
        const cross = Math.abs(vx * ay - vy * ax);
        curvature = clamp(cross / Math.pow(spd * spd + 0.014, 1.5), 0, 28);
      }
      const rawCurvatureRate =
        spd > 0.032 ? clamp(Math.abs(curvature - prevCurvature) / Math.max(dt, 0.004), 0, 120) : 0;
      prevCurvature = curvature;
      const normCurvatureRate = clamp(
        Math.tanh((rawCurvatureRate * Math.min(spd, 1.6)) / 13.5),
        0,
        1,
      );
      atmosphereBridge.kinematicCurvatureRate =
        atmosphereBridge.kinematicCurvatureRate * 0.58 + normCurvatureRate * 0.42;
      if (atmosphereBridge.kinematicCurvatureRate < 0.002) {
        atmosphereBridge.kinematicCurvatureRate = 0;
      }

      const nowMs = performance.now();
      if (nowMs >= atmosphereBridge.entropyOverrideUntilMs) {
        const speedTerm = Math.tanh(spd / 1.45);
        const scrollTerm = Math.min(Math.abs(atmosphereBridge.scrollVelocity), 1.0);
        const rawEntropy = clamp(
          0.42 * speedTerm +
            0.26 * atmosphereBridge.kinematicCurvatureRate +
            0.32 * atmosphereBridge.kinematicJerk +
            0.36 * scrollTerm,
          0,
          1,
        );

        const entropyRate = rawEntropy > atmosphereBridge.visitorEntropy ? 7.6 : 1.72;
        atmosphereBridge.visitorEntropy +=
          (rawEntropy - atmosphereBridge.visitorEntropy) * (1 - Math.exp(-entropyRate * dt));
        if (atmosphereBridge.visitorEntropy < 0.003 && rawEntropy < 0.002) {
          atmosphereBridge.visitorEntropy = 0;
        }

        const pointerQuiet =
          atmosphereBridge.lastPointerMoveMs === 0 ||
          nowMs - atmosphereBridge.lastPointerMoveMs > 65;
        const wheelQuiet = Math.abs(atmosphereBridge.scrollVelocity) < 0.004;
        if (atmosphereBridge.preloaderRevealed && pointerQuiet && wheelQuiet && spd < 0.025) {
          atmosphereBridge.stillnessDuration += dt;
        } else if (!pointerQuiet || !wheelQuiet) {
          atmosphereBridge.stillnessDuration = 0;
        }

        atmosphereBridge.gazePhase = resolveGazePhase(
          atmosphereBridge.visitorEntropy,
          atmosphereBridge.stillnessDuration,
        );
      }

      const phaseChanged = atmosphereBridge.gazePhase !== lastCommittedGazePhase;
      const entropyChanged =
        Math.abs(atmosphereBridge.visitorEntropy - lastCommittedEntropy) >= 0.015;
      const stillnessChanged =
        Math.abs(atmosphereBridge.stillnessDuration - lastCommittedStillness) >= 0.12 ||
        (atmosphereBridge.stillnessDuration === 0 && lastCommittedStillness > 0);

      if (phaseChanged || entropyChanged || stillnessChanged) {
        lastCommittedEntropy = atmosphereBridge.visitorEntropy;
        lastCommittedStillness = atmosphereBridge.stillnessDuration;
        lastCommittedGazePhase = atmosphereBridge.gazePhase;
        useMindscapeStore.getState().syncVisitorKinematics({
          visitorEntropy: Number(atmosphereBridge.visitorEntropy.toFixed(3)),
          stillnessDuration: Number(atmosphereBridge.stillnessDuration.toFixed(2)),
          gazePhase: atmosphereBridge.gazePhase,
        });
      }

      // 4. 基准张力物理阻尼步进
      const state = useMindscapeStore.getState();

      if (atmosphereBridge.scrollVelocity === 0 && Math.abs(state.scrollVelocity) > 0.0005) {
        state.setScrollVelocity(0);
      }

      if (state.holdPhase === 'ignited' && state.targetTension < 1) {
        const nextTarget = clamp(state.targetTension + dt * 0.08, TENSION_PRESETS.BLOOM, 1);
        useMindscapeStore.setState({ targetTension: nextTarget });
      }

      if (Math.abs(state.tension - lastCommitted) > 0.0001) {
        baseTension = state.tension;
        breathEnvelope = 0;
        breathPhase = 0;
        lastCommitted = state.tension;
      }

      const {
        targetTension,
        holdPhase,
        isDriftingToLiminal,
        isTensionLocked,
        breathingEnabled,
        isUserInteracting,
      } = useMindscapeStore.getState();

      const effectiveTarget =
        isDriftingToLiminal && !isTensionLocked ? TENSION_PRESETS.LIMINAL : targetTension;
      const diff = effectiveTarget - baseTension;

      if (Math.abs(diff) < 0.0006) {
        baseTension = effectiveTarget;
        if (isDriftingToLiminal) {
          useMindscapeStore.getState().cancelDriftToLiminal();
        }
      } else {
        const dampingSpeed =
          holdPhase === 'ignited'
            ? 6.8
            : isDriftingToLiminal && !isTensionLocked
              ? 0.24
              : 5.2;

        const factor = 1 - Math.exp(-dampingSpeed * dt);
        baseTension = clamp(baseTension + diff * factor, 0, 1);
      }

      // 5. 临界态活体微呼吸（tension ∈ [0.38, 0.46] 且无主动交互/长按/驻留时启动）
      const inLiminalBand =
        baseTension >= BREATH_MIN_TENSION && baseTension <= BREATH_MAX_TENSION;
      const canBreathe =
        !atmosphereBridge.reducedMotion &&
        atmosphereBridge.preloaderRevealed &&
        breathingEnabled &&
        !isUserInteracting &&
        holdPhase === 'idle' &&
        !isTensionLocked &&
        inLiminalBand &&
        Math.abs(effectiveTarget - baseTension) < 0.018;

      const edgeSoftWindow =
        smoothstep(BREATH_MIN_TENSION - 0.006, BREATH_MIN_TENSION + 0.012, baseTension) *
        (1 - smoothstep(BREATH_MAX_TENSION - 0.012, BREATH_MAX_TENSION + 0.006, baseTension));
      const targetEnvelope = canBreathe ? edgeSoftWindow : 0;

      const envelopeRate = targetEnvelope > breathEnvelope ? 1.35 : 9.5;
      breathEnvelope += (targetEnvelope - breathEnvelope) * (1 - Math.exp(-envelopeRate * dt));
      if (breathEnvelope < 0.001 && targetEnvelope === 0) {
        breathEnvelope = 0;
        breathPhase = 0;
      } else if (breathEnvelope > 0.001) {
        breathPhase = (breathPhase + dt * BREATH_OMEGA) % (Math.PI * 2);
      }

      const breathOffset = Math.sin(breathPhase) * BREATH_AMPLITUDE * breathEnvelope;
      const liveTension = clamp(baseTension + breathOffset, 0, 1);

      // 6. 哲学母题一：选择的代价与不可逆经历痕迹（abyssResidue / bloomResidue）
      // 当踏入深渊 (< 0.24) 或炽烈 (> 0.72) 时注入能量并锁存永久微痕基底；离开后按 ~45s 半衰期缓缓平复至基底
      const abyssExcite = 1 - smoothstep(0.05, 0.24, liveTension);
      const bloomExcite = smoothstep(0.72, 0.94, liveTension);

      if (abyssExcite > 0.02) {
        atmosphereBridge.abyssPermanence = Math.max(
          atmosphereBridge.abyssPermanence,
          clamp(abyssExcite * 0.16, 0, 0.16),
        );
        atmosphereBridge.abyssResidue = clamp(
          Math.max(atmosphereBridge.abyssResidue, abyssExcite * 0.85),
          atmosphereBridge.abyssPermanence,
          1,
        );
      } else if (atmosphereBridge.abyssResidue > atmosphereBridge.abyssPermanence) {
        const nextAbyss =
          atmosphereBridge.abyssPermanence +
          (atmosphereBridge.abyssResidue - atmosphereBridge.abyssPermanence) *
            Math.exp(-RESIDUE_DECAY_RATE * dt);
        atmosphereBridge.abyssResidue =
          nextAbyss - atmosphereBridge.abyssPermanence < 0.002
            ? atmosphereBridge.abyssPermanence
            : nextAbyss;
      }

      if (bloomExcite > 0.02 || holdPhase === 'ignited') {
        const boost = holdPhase === 'ignited' ? 0.94 : bloomExcite * 0.86;
        atmosphereBridge.bloomPermanence = Math.max(
          atmosphereBridge.bloomPermanence,
          clamp(boost * 0.18, 0, 0.18),
        );
        atmosphereBridge.bloomResidue = clamp(
          Math.max(atmosphereBridge.bloomResidue, boost),
          atmosphereBridge.bloomPermanence,
          1,
        );
      } else if (atmosphereBridge.bloomResidue > atmosphereBridge.bloomPermanence) {
        const nextBloom =
          atmosphereBridge.bloomPermanence +
          (atmosphereBridge.bloomResidue - atmosphereBridge.bloomPermanence) *
            Math.exp(-RESIDUE_DECAY_RATE * dt);
        atmosphereBridge.bloomResidue =
          nextBloom - atmosphereBridge.bloomPermanence < 0.002
            ? atmosphereBridge.bloomPermanence
            : nextBloom;
      }

      atmosphereBridge.tension = liveTension;
      atmosphereBridge.liminalFactor = computeLiminalFactor(liveTension);
      atmosphereBridge.breathOffset = breathOffset;
      atmosphereBridge.breathEnvelope = breathEnvelope;

      // 6.5 先锋跃迁二：康德式“本体剖面视界” 0.45s 光学扫描过渡与实时双通道示波器采样
      const isNoumenal = useMindscapeStore.getState().isNoumenalView;
      atmosphereBridge.noumenalView = isNoumenal;
      const targetNoumenal = isNoumenal ? 1 : 0;
      if (Math.abs(targetNoumenal - atmosphereBridge.noumenalFactor) > 0.001) {
        const scanStep = dt / 0.45;
        if (targetNoumenal > atmosphereBridge.noumenalFactor) {
          atmosphereBridge.noumenalFactor = Math.min(1, atmosphereBridge.noumenalFactor + scanStep);
        } else {
          atmosphereBridge.noumenalFactor = Math.max(0, atmosphereBridge.noumenalFactor - scanStep);
        }
        document.documentElement.style.setProperty(
          '--noumenal-factor',
          atmosphereBridge.noumenalFactor.toFixed(3),
        );
      } else if (atmosphereBridge.noumenalFactor !== targetNoumenal) {
        atmosphereBridge.noumenalFactor = targetNoumenal;
        document.documentElement.style.setProperty(
          '--noumenal-factor',
          targetNoumenal.toFixed(3),
        );
      }
      document.documentElement.classList.toggle('qiwu-noumenal-view', isNoumenal);

      oscSampleAccumSec += dt;
      if (oscSampleAccumSec >= 0.033) {
        oscSampleAccumSec = 0;
        recordOscilloscopeSample(
          liveTension,
          atmosphereBridge.visitorEntropy,
          atmosphereBridge.kinematicJerk,
        );
      }

      // 设计八 & 先锋跃迁五：静默记录访客在各张力区间的漫游驻留分布与步履心绪熵均值
      if (atmosphereBridge.preloaderRevealed) {
        visitorConstellation.recordTensionSample(
          liveTension,
          dt,
          atmosphereBridge.visitorEntropy,
        );
      }

      if (Math.abs(liveTension - lastAppliedTension) >= 0.0003) {
        applyAtmosphereToRoot(liveTension);
        lastAppliedTension = liveTension;
      }

      const currentPole = resolveResiduePoleFromBridge();
      const poleChanged = currentPole !== lastCommittedPole;
      const settledOnExactTarget =
        Math.abs(diff) < 0.0006 && breathEnvelope === 0 && lastCommitted !== liveTension;
      if (
        poleChanged ||
        settledOnExactTarget ||
        Math.abs(liveTension - lastCommitted) >= 0.002 ||
        (Math.abs(effectiveTarget - liveTension) < 0.0012 &&
          breathEnvelope === 0 &&
          Math.abs(liveTension - lastCommitted) > 0.0003)
      ) {
        useMindscapeStore.getState().stepTension(liveTension, currentPole);
        lastCommitted = liveTension;
        lastCommittedPole = currentPole;
      }
    };

    gsap.ticker.add(tick);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('wheel', handleWheelActivity, { passive: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const store = useMindscapeStore.getState();
      if (event.key === 'x' || event.key === 'X') {
        if (!event.repeat) {
          store.toggleNoumenalView();
        }
        return;
      }
      if ((event.key === 'b' || event.key === 'B') && event.shiftKey) {
        if (!event.repeat) {
          store.toggleNoumenalView();
        }
        return;
      }
      if (event.key === '1') {
        pulseKeyboardInteraction();
        store.sinkToAbyss();
      } else if (event.key === '2') {
        pulseKeyboardInteraction();
        store.returnToLiminal();
      } else if (event.key === '3') {
        pulseKeyboardInteraction();
        store.bloomToFreedom();
      } else if (event.key === '[') {
        pulseKeyboardInteraction();
        store.nudgeTension(-0.08);
      } else if (event.key === ']') {
        pulseKeyboardInteraction();
        store.nudgeTension(0.08);
      } else if (event.key === 'l' || event.key === 'L') {
        store.toggleTensionLock();
      } else if (event.key === 'b' || event.key === 'B') {
        store.toggleBreathing();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const chronosTimer = window.setInterval(() => {
      atmosphereBridge.chronos = resolveChronosProfile();
    }, 30000);

    return () => {
      window.clearInterval(chronosTimer);
      if (keyPulseTimer !== null) {
        window.clearTimeout(keyPulseTimer);
        useMindscapeStore.getState().endUserInteraction('keyboard');
      }
      gsap.ticker.remove(tick);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('wheel', handleWheelActivity);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
