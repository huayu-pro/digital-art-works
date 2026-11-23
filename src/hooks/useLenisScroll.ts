import { useCallback, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { CHAPTERS } from '@/data/exhibition';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp, smoothstep } from '@/lib/math';
import {
  useMindscapeStore,
  type ActIndex,
  type ActProgressState,
  type InterActCorridor,
} from '@/store/useMindscapeStore';

gsap.registerPlugin(ScrollTrigger);

const CORRIDOR_SELECTORS: ReadonlyArray<{
  corridor: Exclude<InterActCorridor, 'none'>;
  selector: string;
}> = [
  { corridor: '1-2', selector: '[data-ink-anchor="cloud-light"]' },
  { corridor: '2-3', selector: '[data-ink-anchor="wutong-bird"]' },
  { corridor: '3-4', selector: '[data-ink-anchor="growth-rings"]' },
];

export interface LenisScrollApi {
  scrollToAct: (actIndex: ActIndex) => void;
  scrollToTop: () => void;
  refreshTriggers: () => void;
}

/**
 * 托管全站 Lenis 平滑惯性滚动，并与 GSAP Ticker + ScrollTrigger、
 * 四幕视口焦点、滚速 scrollVelocity 及幕间走廊进度 actProgress 精准同步
 */
export function useLenisScroll(isScrollLocked = false): LenisScrollApi {
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const lenis = new Lenis({
      lerp: prefersReduced ? 1 : 0.082,
      smoothWheel: !prefersReduced,
      wheelMultiplier: 0.92,
      touchMultiplier: 1.35,
    });

    lenisRef.current = lenis;

    const sections = CHAPTERS.map((ch) => ({
      index: ch.index,
      el: document.getElementById(ch.id),
    })).filter((item): item is { index: ActIndex; el: HTMLElement } => item.el !== null);

    const corridorEls = CORRIDOR_SELECTORS.map(({ corridor, selector }) => ({
      corridor,
      el: document.querySelector<HTMLElement>(selector),
    })).filter(
      (item): item is { corridor: Exclude<InterActCorridor, 'none'>; el: HTMLElement } =>
        item.el !== null,
    );

    let lastCommittedVel = 0;
    let lastCommittedAct: ActIndex = 0;
    let lastCommittedLocal = -1;
    let lastCommittedOverall = -1;
    let lastCommittedTransition = -1;
    let lastCommittedCorridor: InterActCorridor = 'none';

    const sampleScrollProgress = (rawVelocity = 0) => {
      const vh = Math.max(window.innerHeight, 1);
      const centerY = vh * 0.5;
      const docHeight = document.documentElement.scrollHeight;
      const maxScroll = Math.max(docHeight - vh, 1);
      const overallProgress = clamp(window.scrollY / maxScroll, 0, 1);

      // 1. 解析当前所处幕次 (0~3) 与幕内推进进度
      let activeIdx: ActIndex = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      let localProgress = 0;

      for (const { index, el } of sections) {
        const rect = el.getBoundingClientRect();
        if (centerY >= rect.top && centerY <= rect.bottom) {
          activeIdx = index;
          localProgress = clamp((centerY - rect.top) / Math.max(rect.height, 1), 0, 1);
          bestDistance = 0;
          break;
        }
        const dist = centerY < rect.top ? rect.top - centerY : centerY - rect.bottom;
        if (dist < bestDistance) {
          bestDistance = dist;
          activeIdx = index;
          localProgress = centerY < rect.top ? 0 : 1;
        }
      }

      // 2. 检测三处幕间手绘单线留白走廊（InkPathAnchor）的静默过渡进度
      let bestCorridor: InterActCorridor = 'none';
      let transitionProgress = 0;

      for (const { corridor, el } of corridorEls) {
        const rect = el.getBoundingClientRect();
        const anchorMid = (rect.top + rect.bottom) * 0.5;
        const halfSpan = Math.max(rect.height * 0.72, vh * 0.30);
        const normDist = Math.abs(centerY - anchorMid) / halfSpan;
        const calm = smoothstep(1, 0, normDist);
        if (calm > transitionProgress) {
          transitionProgress = calm;
          bestCorridor = calm > 0.08 ? corridor : 'none';
        }
      }

      const inTransition = transitionProgress > 0.08;
      const normVelocity = prefersReduced
        ? 0
        : clamp(Math.tanh(rawVelocity / 42), -1, 1);

      // 高频零重渲染写入 atmosphereBridge，供 WebGL 着色器与声景 60fps 消费
      atmosphereBridge.targetScrollVelocity = normVelocity;
      atmosphereBridge.actIndex = activeIdx;
      atmosphereBridge.actLocalProgress = localProgress;
      atmosphereBridge.overallProgress = overallProgress;
      atmosphereBridge.targetInterActCalm = transitionProgress;

      // 仅在产生可感知变化时回写 Zustand 订阅态，避免滚动期间过度重渲染
      const shouldCommit =
        activeIdx !== lastCommittedAct ||
        bestCorridor !== lastCommittedCorridor ||
        Math.abs(normVelocity - lastCommittedVel) >= 0.015 ||
        Math.abs(localProgress - lastCommittedLocal) >= 0.01 ||
        Math.abs(overallProgress - lastCommittedOverall) >= 0.01 ||
        Math.abs(transitionProgress - lastCommittedTransition) >= 0.015;

      if (shouldCommit) {
        lastCommittedVel = normVelocity;
        lastCommittedAct = activeIdx;
        lastCommittedLocal = localProgress;
        lastCommittedOverall = overallProgress;
        lastCommittedTransition = transitionProgress;
        lastCommittedCorridor = bestCorridor;

        const nextActProgress: ActProgressState = {
          actNumber: (activeIdx + 1) as 1 | 2 | 3 | 4,
          localProgress: Number(localProgress.toFixed(3)),
          overallProgress: Number(overallProgress.toFixed(3)),
          inTransition,
          corridor: bestCorridor,
          transitionProgress: Number(transitionProgress.toFixed(3)),
        };

        useMindscapeStore.getState().syncScrollTelemetry({
          scrollVelocity: Number(normVelocity.toFixed(3)),
          actProgress: nextActProgress,
          activeAct: activeIdx,
        });
      }
    };

    const handleLenisScroll = (instance: Lenis) => {
      ScrollTrigger.update();
      sampleScrollProgress(instance.velocity);
    };

    lenis.on('scroll', handleLenisScroll);

    const handleNativeResize = () => {
      sampleScrollProgress(0);
    };
    window.addEventListener('resize', handleNativeResize, { passive: true });
    // 初始化时立即采样首屏 actProgress
    sampleScrollProgress(0);

    const onTicker = (time: number) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(onTicker);
    gsap.ticker.lagSmoothing(0);

    return () => {
      window.removeEventListener('resize', handleNativeResize);
      lenis.off('scroll', handleLenisScroll);
      gsap.ticker.remove(onTicker);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // Preloader 1.8s 呼吸入场期间短暂锁止滚动，揭幕即刻恢复并校准 ScrollTrigger
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (isScrollLocked) {
      lenis.stop();
    } else {
      lenis.start();
      ScrollTrigger.refresh();
    }
  }, [isScrollLocked]);

  const scrollToAct = useCallback((actIndex: ActIndex) => {
    const chapter = CHAPTERS[actIndex];
    if (!chapter) return;
    const target = document.getElementById(chapter.id);
    if (!target) return;

    if (lenisRef.current) {
      lenisRef.current.scrollTo(target, {
        duration: 1.35,
        easing: (t) => 1 - Math.pow(1 - t, 3),
      });
    } else {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  }, []);

  const scrollToTop = useCallback(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, {
        duration: 1.4,
        easing: (t) => 1 - Math.pow(1 - t, 3),
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const refreshTriggers = useCallback(() => {
    ScrollTrigger.refresh();
  }, []);

  return { scrollToAct, scrollToTop, refreshTriggers };
}
