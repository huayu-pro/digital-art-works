import { useEffect } from 'react';
import gsap from 'gsap';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { breathSensorEngine } from '@/lib/breathSensorEngine';
import { useMindscapeStore, type HoldPhase } from '@/store/useMindscapeStore';

/**
 * 将全局张力 tension、长按破茧状态 holdPhase、本体剖面视界 isNoumenalView、
 * 具身呼吸感知 BreathSensorEngine 与标签页可见性实时桥接至四层 SculpturalAudioEngine。
 * - 不主动创建 AudioContext，仅在用户主动开启 [ SOUND · AWAKE ] 后驱动声学参数平滑变化
 */
export function useAmbientAudio(): void {
  useEffect(() => {
    const initialState = useMindscapeStore.getState();
    let prevHoldPhase: HoldPhase = initialState.holdPhase;
    let prevSoundEnabled = initialState.soundEnabled;
    let prevNoumenalView = initialState.isNoumenalView;
    let prevTargetTension = initialState.targetTension;

    const detachBreathListeners = breathSensorEngine.attachGlobalListeners();

    const unsubscribe = useMindscapeStore.subscribe((state) => {
      // 若通过其他途径（非 HUD 按钮）切换关闭声景，确保底层同步淡出休眠
      if (state.soundEnabled !== prevSoundEnabled) {
        prevSoundEnabled = state.soundEnabled;
        if (!state.soundEnabled) {
          ambientAudioEngine.disable();
        } else {
          ambientAudioEngine.setNoumenalMode(state.isNoumenalView);
        }
      }

      // 切换康德式“本体剖面视界”：触发温润泛音退居幕后 <-> Alva Noto 精密微脉冲切换
      if (state.isNoumenalView !== prevNoumenalView) {
        prevNoumenalView = state.isNoumenalView;
        ambientAudioEngine.setNoumenalMode(state.isNoumenalView);
      }

      // 捕获从深渊（<= 0.28）瞬间跃迁至炽烈（>= 0.85）的刹那：触发 0.45s 绝对休止符后涌入宏阔和弦
      if (
        state.targetTension !== prevTargetTension &&
        state.tension <= 0.28 &&
        state.targetTension >= 0.85 &&
        state.holdPhase !== 'charging'
      ) {
        ambientAudioEngine.triggerDramaticCaesura('pole-leap');
      }
      prevTargetTension = state.targetTension;

      // 捕获长按破茧跨过 0.35s 临界点瞬间：播放温暖五声和弦潮涌
      if (state.holdPhase !== prevHoldPhase) {
        if (state.holdPhase === 'ignited' && prevHoldPhase !== 'ignited') {
          ambientAudioEngine.playThresholdBreachSweep();
        }
        prevHoldPhase = state.holdPhase;
      }
    });

    const tick = (_time: number, deltaTime: number) => {
      const dtSec = Math.min(Math.max(deltaTime / 1000, 0.004), 0.05);

      // 具身呼吸与房间静默感知每帧推进（无音频外泄、纯本地执行）
      breathSensorEngine.step(dtSec);

      if (!ambientAudioEngine.isEnabled()) return;

      ambientAudioEngine.updateTension(
        atmosphereBridge.tension,
        atmosphereBridge.holdCharge,
        atmosphereBridge.scrollVelocity,
        atmosphereBridge.interActCalm,
        atmosphereBridge.actIndex,
      );
      ambientAudioEngine.updateMotionAndLiquid(
        atmosphereBridge.speed,
        atmosphereBridge.liquidEnergy,
        atmosphereBridge.liquidEnergy > 0.02
          ? atmosphereBridge.liquidFocusX
          : atmosphereBridge.mouseX,
        dtSec,
        atmosphereBridge.lastPointerMoveMs,
        atmosphereBridge.holdCharge,
        atmosphereBridge.holdOriginX,
      );
      ambientAudioEngine.stepNoumenalMicroPulses(
        dtSec,
        atmosphereBridge.tension,
        atmosphereBridge.visitorEntropy,
        atmosphereBridge.kinematicJerk,
      );
    };

    const handleVisibilityChange = () => {
      ambientAudioEngine.setPageHidden(document.hidden);
    };

    gsap.ticker.add(tick);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unsubscribe();
      gsap.ticker.remove(tick);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      detachBreathListeners();
      ambientAudioEngine.dispose();
    };
  }, []);
}
