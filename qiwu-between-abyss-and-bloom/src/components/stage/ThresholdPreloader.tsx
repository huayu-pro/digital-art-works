import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useI18n } from '@/i18n';
import { clamp } from '@/lib/math';

export interface ThresholdPreloaderProps {
  /** 径向薄雾开始揭幕瞬间触发（同步解锁页面滚轮与交互） */
  onRevealStart?: () => void;
  /** 揭幕彻底结束并卸载前触发（同步刷新 ScrollTrigger 刻度） */
  onComplete?: () => void;
}

const COUNT_DURATION_SEC = 1.38;
const HOLD_AT_42_END_SEC = 1.8;
const REVEAL_DURATION_SEC = 0.85;

/**
 * 临界呼吸 Preloader（ThresholdPreloader）— ButTaiwan 源流明体 + 五语适配
 */
export function ThresholdPreloader({
  onRevealStart,
  onComplete,
}: ThresholdPreloaderProps) {
  const { t } = useI18n();
  const [mounted, setMounted] = useState(true);
  const [revealing, setRevealing] = useState(false);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const countRef = useRef<HTMLSpanElement | null>(null);
  const dawnRingRef = useRef<HTMLDivElement | null>(null);

  const onRevealStartRef = useRef(onRevealStart);
  onRevealStartRef.current = onRevealStart;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const stateRef = useRef({
    elapsed: 0,
    revealStarted: false,
    revealProgress: 0,
    finished: false,
    lastDisplayedNum: -1,
    skipRequested: false,
  });

  const triggerEarlyReveal = useCallback(() => {
    const st = stateRef.current;
    if (st.finished || st.revealStarted) return;
    st.skipRequested = true;
    st.elapsed = HOLD_AT_42_END_SEC;
    if (countRef.current) {
      countRef.current.textContent = '42';
    }
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const st = stateRef.current;

    if (prefersReduced) {
      if (countRef.current) countRef.current.textContent = '42';
      const t1 = window.setTimeout(() => {
        setRevealing(true);
        onRevealStartRef.current?.();
      }, 320);
      const t2 = window.setTimeout(() => {
        st.finished = true;
        setMounted(false);
        onCompleteRef.current?.();
      }, 760);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter') {
        triggerEarlyReveal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    let lastWallMs = performance.now();

    const tick = () => {
      if (st.finished) return;
      const nowMs = performance.now();
      const rawWallDt = Math.max((nowMs - lastWallMs) / 1000, 0.004);
      lastWallMs = nowMs;
      const dt = document.hidden ? 0 : Math.min(rawWallDt, 0.35);
      st.elapsed += dt;

      if (!st.revealStarted) {
        const countT = clamp(st.elapsed / COUNT_DURATION_SEC, 0, 1);
        const eased = 1 - Math.pow(1 - countT, 2.35);
        const num = Math.min(42, Math.round(eased * 42));
        if (num !== st.lastDisplayedNum && countRef.current) {
          st.lastDisplayedNum = num;
          countRef.current.textContent = String(num).padStart(2, '0');
        }

        if (st.elapsed >= HOLD_AT_42_END_SEC || st.skipRequested) {
          st.revealStarted = true;
          setRevealing(true);
          onRevealStartRef.current?.();
        }
        return;
      }

      st.revealProgress = clamp(st.revealProgress + dt / REVEAL_DURATION_SEC, 0, 1);
      const p = st.revealProgress;
      const easedReveal = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2.4) / 2;

      const backdrop = backdropRef.current;
      if (backdrop) {
        const innerStop = -34 + easedReveal * 168;
        const midStop = innerStop + 18;
        const outerStop = innerStop + 38;
        const mask = `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${innerStop.toFixed(1)}%, rgba(0,0,0,0.42) ${midStop.toFixed(1)}%, rgba(0,0,0,1) ${outerStop.toFixed(1)}%)`;
        backdrop.style.maskImage = mask;
        backdrop.style.webkitMaskImage = mask;
        backdrop.style.opacity = (1 - Math.pow(p, 2.2) * 0.96).toFixed(3);
      }

      const content = contentRef.current;
      if (content) {
        const fade = clamp(1 - p * 2.35, 0, 1);
        content.style.opacity = fade.toFixed(3);
        content.style.transform = `translate3d(0, ${(p * -10).toFixed(2)}px, 0) scale(${(1 + p * 0.03).toFixed(3)})`;
      }

      const ring = dawnRingRef.current;
      if (ring) {
        const ringAlpha = Math.sin(p * Math.PI) * 0.36;
        const ringScale = 0.25 + easedReveal * 3.4;
        ring.style.opacity = ringAlpha.toFixed(3);
        ring.style.transform = `translate(-50%, -50%) scale(${ringScale.toFixed(3)})`;
      }

      if (p >= 1) {
        st.finished = true;
        setMounted(false);
        onCompleteRef.current?.();
      }
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [triggerEarlyReveal]);

  if (!mounted) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t.preloader.ariaLabel}
      data-no-ignite="true"
      data-preloader-state={revealing ? 'revealing' : 'counting'}
      onClick={triggerEarlyReveal}
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none ${
        revealing ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'
      }`}
    >
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-[#070709] transition-opacity duration-500"
        style={{ opacity: 1 }}
      />

      <div
        ref={dawnRingRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-[42vmin] w-[42vmin] rounded-full opacity-0"
        style={{
          background:
            'radial-gradient(circle, rgba(242,184,114,0) 48%, rgba(242,184,114,0.28) 64%, rgba(237,235,228,0.12) 72%, transparent 86%)',
          filter: 'blur(14px)',
          transform: 'translate(-50%, -50%) scale(0.25)',
        }}
      />

      <div
        ref={contentRef}
        className="relative z-10 flex flex-col items-center justify-center px-6 text-center will-change-transform"
      >
        <div className="relative mb-10 flex h-14 w-14 items-center justify-center">
          <span
            className="animate-qiwu-preloader-aura absolute inset-0 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(242,184,114,0.52) 0%, rgba(242,184,114,0.14) 44%, transparent 74%)',
            }}
          />
          <span className="animate-qiwu-preloader-ring absolute h-7 w-7 rounded-full border border-[#F2B872]/35" />
          <span
            className="animate-qiwu-preloader-core relative h-[4px] w-[4px] rounded-full bg-[#EDEBE4]"
            style={{
              boxShadow:
                '0 0 12px rgba(237, 235, 228, 0.95), 0 0 28px rgba(242, 184, 114, 0.72)',
            }}
          />
        </div>

        <div className="flex items-baseline justify-center gap-1.5">
          <span className="font-zh-display text-xl font-light tracking-[0.1em] text-[#9BA0AB]/78 sm:text-2xl">
            0.
          </span>
          <span
            ref={countRef}
            className="font-zh-display min-w-[2.2ch] text-6xl leading-none font-light tracking-[0.14em] text-[#EDEBE4] tabular-nums sm:text-7xl"
          >
            00
          </span>
        </div>

        <span
          className="my-6 block h-px w-12 bg-gradient-to-r from-transparent via-[#F2B872]/65 to-transparent"
          aria-hidden="true"
        />

        <p className="font-zh-display text-lg font-light tracking-[0.26em] text-[#EDEBE4]/92 sm:text-xl">
          {t.preloader.poem}
        </p>
        <p className="font-hud-mono mt-3 text-[13px] tracking-[0.18em] text-[#EDEBE4]/72">
          {t.preloader.subline}
        </p>
      </div>
    </div>
  );
}
