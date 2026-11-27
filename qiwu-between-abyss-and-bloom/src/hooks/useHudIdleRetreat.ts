import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useMindscapeStore } from '@/store/useMindscapeStore';

export const HUD_IDLE_TIMEOUT_MS = 4000;
export const HUD_RETREAT_OPACITY = 0.38;
export const HUD_WAKE_DURATION_MS = 400;
export const HUD_RETREAT_DURATION_MS = 1000;

export interface HudIdleRetreatOptions {
  /** Preloader 是否已开始揭幕（揭幕瞬间重置首个 4s 静默计时） */
  isRevealed?: boolean;
}

export interface HudIdleRetreatResult {
  isRetreated: boolean;
  opacity: number;
  transition: string;
  hudInteractionProps: {
    onPointerOver: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerOut: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onFocus: (event: ReactFocusEvent<HTMLDivElement>) => void;
    onBlur: (event: ReactFocusEvent<HTMLDivElement>) => void;
  };
}

/**
 * 全局 HUD 静默隐退引擎：
 * - 当用户静止超过 4s 且未悬停/聚焦 HUD、未处于长按或拖拽交互态时，
 *   四角 HUD 透明度优雅降至 0.38，将画幅最大化归还给艺术空间；
 * - 鼠标微动、滚动、按键或指针移入任意 HUD 仪器时，0.4s 内平滑唤醒至 1.0。
 */
export function useHudIdleRetreat({
  isRevealed = true,
}: HudIdleRetreatOptions = {}): HudIdleRetreatResult {
  const [isRetreated, setIsRetreated] = useState(false);

  const isUserInteracting = useMindscapeStore((state) => state.isUserInteracting);
  const holdPhase = useMindscapeStore((state) => state.holdPhase);

  const idleTimerRef = useRef<number | null>(null);
  const hoveringHudRef = useRef(false);
  const focusWithinHudRef = useRef(false);
  const isRevealedRef = useRef(isRevealed);
  const activeInteractionRef = useRef(isUserInteracting || holdPhase !== 'idle');
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  isRevealedRef.current = isRevealed;
  activeInteractionRef.current = isUserInteracting || holdPhase !== 'idle';

  const clearTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleRetreat = useCallback(() => {
    clearTimer();
    if (
      !isRevealedRef.current ||
      hoveringHudRef.current ||
      focusWithinHudRef.current ||
      activeInteractionRef.current
    ) {
      return;
    }
    idleTimerRef.current = window.setTimeout(() => {
      if (
        isRevealedRef.current &&
        !hoveringHudRef.current &&
        !focusWithinHudRef.current &&
        !activeInteractionRef.current
      ) {
        setIsRetreated(true);
      }
      idleTimerRef.current = null;
    }, HUD_IDLE_TIMEOUT_MS);
  }, [clearTimer]);

  const wakeHud = useCallback(
    (reschedule = true) => {
      setIsRetreated((prev) => (prev ? false : prev));
      if (reschedule) {
        scheduleRetreat();
      } else {
        clearTimer();
      }
    },
    [clearTimer, scheduleRetreat],
  );

  // Preloader 揭幕或主动交互状态变化时同步调度
  useEffect(() => {
    if (!isRevealed) {
      clearTimer();
      setIsRetreated(false);
      return;
    }
    if (isUserInteracting || holdPhase !== 'idle') {
      wakeHud(false);
    } else {
      scheduleRetreat();
    }
  }, [isRevealed, isUserInteracting, holdPhase, clearTimer, scheduleRetreat, wakeHud]);

  // 全局监听鼠标微动、滚动、触控与键盘唤醒
  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const prev = lastPointerRef.current;
      if (prev && prev.x === event.clientX && prev.y === event.clientY) {
        return;
      }
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      wakeHud(true);
    };

    const handleActivity = () => {
      wakeHud(true);
    };

    const handleWindowBlur = () => {
      hoveringHudRef.current = false;
      focusWithinHudRef.current = false;
      scheduleRetreat();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('wheel', handleActivity, { passive: true });
    window.addEventListener('scroll', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      clearTimer();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('wheel', handleActivity);
      window.removeEventListener('scroll', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [clearTimer, scheduleRetreat, wakeHud]);

  const onPointerOver = useCallback(
    (_event: ReactPointerEvent<HTMLDivElement>) => {
      hoveringHudRef.current = true;
      wakeHud(false);
    },
    [wakeHud],
  );

  const onPointerOut = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && event.currentTarget.contains(nextTarget)) {
        return;
      }
      hoveringHudRef.current = false;
      scheduleRetreat();
    },
    [scheduleRetreat],
  );

  const onFocus = useCallback(
    (_event: ReactFocusEvent<HTMLDivElement>) => {
      focusWithinHudRef.current = true;
      wakeHud(false);
    },
    [wakeHud],
  );

  const onBlur = useCallback(
    (event: ReactFocusEvent<HTMLDivElement>) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && event.currentTarget.contains(nextTarget)) {
        return;
      }
      focusWithinHudRef.current = false;
      scheduleRetreat();
    },
    [scheduleRetreat],
  );

  return {
    isRetreated,
    opacity: isRetreated ? HUD_RETREAT_OPACITY : 1,
    transition: isRetreated
      ? `opacity ${HUD_RETREAT_DURATION_MS}ms ease-in-out`
      : `opacity ${HUD_WAKE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
    hudInteractionProps: {
      onPointerOver,
      onPointerOut,
      onFocus,
      onBlur,
    },
  };
}
