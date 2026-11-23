import { useEffect, type RefObject } from 'react';
import gsap from 'gsap';
import {
  atmosphereBridge,
  triggerAtmosphereShockwave,
} from '@/lib/atmosphereBridge';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { HOLD_EXCLUSION_SELECTOR } from '@/lib/interactionZones';
import { clamp } from '@/lib/math';
import { useMindscapeStore } from '@/store/useMindscapeStore';

/** 0.35 秒屏息蓄力临界点 */
export const BREATHE_THRESHOLD_SEC = 0.35;

/**
 * 全局「双向长按呼吸破茧 (HoldToBreathe)」交互引擎：
 * - 在任意空白处按下（排除按钮、日晷、画板与物理体）：
 *   1. 前 0.35s 屏息蓄力期：暗角短暂收缩、主卷与流场发生极其细微的低频震颤、右下角日晷环同步充能；
 *   2. 超过 0.35s 突破临界点：从指针坐标释放全屏光影涟漪冲击波，tension 平滑跃升至 0.95+；
 *   3. 松开指针后：若未通过日晷锁定，tension 以优雅阻尼极其缓慢地向临界态 0.42 回落。
 */
export function useHoldToBreathe(tremorTargetRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let pointerDown = false;
    let activePointerId: number | null = null;
    let activePointerType = '';
    let ignited = false;
    let reportedCharging = false;
    let preBreachCaesuraSent = false;
    let downPerfMs = 0;
    let startX = 0;
    let startY = 0;
    let currentX = 0;
    let currentY = 0;
    let hasActiveTransform = false;

    const setTouchHoldGuard = (active: boolean) => {
      if (typeof document === 'undefined') return;
      document.documentElement.classList.toggle('qiwu-touch-holding', active);
    };

    const applyTremor = (tx: number, ty: number) => {
      atmosphereBridge.tremorX = tx;
      atmosphereBridge.tremorY = ty;

      const node = tremorTargetRef.current;
      if (!node) return;

      if (Math.abs(tx) > 0.01 || Math.abs(ty) > 0.01) {
        node.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
        hasActiveTransform = true;
      } else if (hasActiveTransform) {
        node.style.transform = '';
        hasActiveTransform = false;
      }
    };

    const finishHold = (wasCancelled: boolean) => {
      setTouchHoldGuard(false);
      if (!pointerDown && !ignited && !reportedCharging) return;

      const wasIgnited = ignited;
      pointerDown = false;
      activePointerId = null;
      activePointerType = '';
      ignited = false;
      reportedCharging = false;
      preBreachCaesuraSent = false;

      const store = useMindscapeStore.getState();
      store.endUserInteraction('hold');
      if (store.holdPhase !== 'idle') {
        store.setHoldPhase('idle');
      }

      // 破茧后松手：若未被日晷锁定，开启极其缓慢优雅的 0.42 回潮阻尼
      if (wasIgnited && !wasCancelled) {
        store.startDriftToLiminal();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (pointerDown) return;

      const target = event.target as HTMLElement | null;
      if (target && target.closest(HOLD_EXCLUSION_SELECTOR)) return;

      pointerDown = true;
      activePointerId = event.pointerId;
      activePointerType = event.pointerType;
      ignited = false;
      reportedCharging = false;
      preBreachCaesuraSent = false;
      downPerfMs = performance.now();
      startX = event.clientX;
      startY = event.clientY;
      currentX = event.clientX;
      currentY = event.clientY;

      if (event.pointerType === 'touch') {
        setTouchHoldGuard(true);
      }

      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      atmosphereBridge.holdOriginX = clamp(startX / vw, 0, 1);
      atmosphereBridge.holdOriginY = clamp(startY / vh, 0, 1);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!pointerDown) return;
      if (activePointerId !== null && event.pointerId !== activePointerId) return;

      currentX = event.clientX;
      currentY = event.clientY;

      // 触屏给予 16px 微颤容差，桌面保持 12px；超出则判定为滑动浏览意图，无痕取消蓄力
      const cancelDistance = activePointerType === 'touch' ? 16 : 12;
      if (!ignited && Math.hypot(currentX - startX, currentY - startY) > cancelDistance) {
        finishHold(true);
        return;
      }

      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      atmosphereBridge.holdOriginX = clamp(currentX / vw, 0, 1);
      atmosphereBridge.holdOriginY = clamp(currentY / vh, 0, 1);
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!pointerDown) return;
      if (activePointerId !== null && event.pointerId !== activePointerId) return;
      finishHold(false);
    };

    const handleContextMenu = (event: MouseEvent) => {
      if (pointerDown && (activePointerType === 'touch' || reportedCharging || ignited)) {
        event.preventDefault();
      }
    };

    const handleSelectStart = (event: Event) => {
      if (pointerDown && (activePointerType === 'touch' || reportedCharging || ignited)) {
        event.preventDefault();
      }
    };

    const handleAbort = () => finishHold(true);

    const tick = (time: number, deltaTime: number) => {
      const dt = Math.min(deltaTime / 1000, 0.05);

      if (pointerDown && !ignited) {
        const elapsedSec = (performance.now() - downPerfMs) / 1000;

        // 45ms 轻量防误触门限后进入显式屏息蓄力态，确保常规点击丝毫无抖动
        if (!reportedCharging && elapsedSec >= 0.045) {
          reportedCharging = true;
          const store = useMindscapeStore.getState();
          store.beginUserInteraction('hold');
          store.setHoldPhase('charging');
        }

        const charge = clamp(
          (elapsedSec - 0.03) / (BREATHE_THRESHOLD_SEC - 0.03),
          0,
          1,
        );
        atmosphereBridge.holdCharge = charge;

        // 克制低频呼吸微震颤（封顶 0.85px，且动态服从 prefers-reduced-motion 与低帧率自动关闭）
        if (atmosphereBridge.microTremorEnabled && charge > 0.1) {
          const amp = Math.pow(charge, 1.65) * 0.85;
          const tx = (Math.sin(time * 21.0) * 0.65 + Math.cos(time * 13.5) * 0.35) * amp;
          const ty = (Math.cos(time * 18.0) * 0.65 + Math.sin(time * 11.5) * 0.35) * amp;
          applyTremor(tx, ty);
        } else {
          applyTremor(0, 0);
        }

        // 即将冲破 0.35s 临界点前夕的最后 0.15s (elapsed >= 0.20s)：
        // 优先于破茧触发 0.45s 绝对休止符真空抽离，确保任意帧率下零竞态错过
        if (!preBreachCaesuraSent && elapsedSec >= BREATHE_THRESHOLD_SEC - 0.15) {
          preBreachCaesuraSent = true;
          ambientAudioEngine.triggerDramaticCaesura('pre-breach');
        }

        // 跨过 0.35 秒临界点：能量破茧、快起柔落光影冲击波扩散、tension 跃升至 0.95+
        if (elapsedSec >= BREATHE_THRESHOLD_SEC) {
          ignited = true;
          const vw = Math.max(window.innerWidth, 1);
          const vh = Math.max(window.innerHeight, 1);
          const normX = clamp(currentX / vw, 0, 1);
          const normY = clamp(currentY / vh, 0, 1);

          triggerAtmosphereShockwave(normX, normY, 0.92);
          useMindscapeStore.getState().setHoldPhase('ignited');
          applyTremor(0, 0);
        }
        return;
      }

      // 破茧释放或松手后：优雅松开蓄力压迫与震颤
      if (atmosphereBridge.holdCharge > 0.001) {
        const releaseRate = ignited ? 11.0 : 8.0;
        atmosphereBridge.holdCharge *= Math.exp(-releaseRate * dt);
        if (atmosphereBridge.holdCharge < 0.002) {
          atmosphereBridge.holdCharge = 0;
        }
      }

      if (hasActiveTransform || atmosphereBridge.tremorX !== 0 || atmosphereBridge.tremorY !== 0) {
        applyTremor(0, 0);
      }
    };

    gsap.ticker.add(tick);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handleAbort);
    window.addEventListener('contextmenu', handleContextMenu, { capture: true });
    document.addEventListener('selectstart', handleSelectStart, { capture: true });
    window.addEventListener('blur', handleAbort);

    return () => {
      finishHold(true);
      setTouchHoldGuard(false);
      applyTremor(0, 0);
      atmosphereBridge.holdCharge = 0;
      gsap.ticker.remove(tick);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handleAbort);
      window.removeEventListener('contextmenu', handleContextMenu, { capture: true });
      document.removeEventListener('selectstart', handleSelectStart, { capture: true });
      window.removeEventListener('blur', handleAbort);
    };
  }, [tremorTargetRef]);
}
