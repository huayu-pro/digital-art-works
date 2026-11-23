import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Layers, Sparkles } from 'lucide-react';
import gsap from 'gsap';
import {
  DarkroomPlateCanvas,
  type DarkroomPlateCanvasHandle,
  type PlateImageStatus,
} from '@/components/acts/DarkroomPlateCanvas';
import {
  ARCH_CLIP_PATH_UNIT,
  DECKLE_CLIP_PATH_UNIT,
  PlateMountFrame,
} from '@/components/acts/PlateMountFrame';
import { CalligraphicChapterSeal } from '@/components/editorial/CalligraphicChapterSeal';
import {
  InterlinearGloss,
  MarginaliaRail,
} from '@/components/editorial/MarginaliaCommentary';
import {
  PhotosensitiveQuote,
  type PhotosensitiveQuoteHandle,
} from '@/components/editorial/PhotosensitiveQuote';
import { QuantumGazeFragment } from '@/components/editorial/QuantumGazeFragment';
import { SousRatureText } from '@/components/editorial/SousRatureText';
import { NoumenalArchitectNote } from '@/components/stage/NoumenalBlueprintOverlay';
import {
  MEMORY_PLATES,
  type MemoryPlateItem,
  type PlateMountStyle,
  type PlateStyleVariant,
} from '@/data/exhibition';
import {
  INTERLINEAR_GLOSSES,
  MARGINALIA_NOTES,
  SOUS_RATURE_PAIRS,
} from '@/data/fragments';
import { useI18n } from '@/i18n';
import { useInViewSleep } from '@/hooks/useInViewSleep';
import { AfterimageField } from '@/lib/afterimageField';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import { atmosphereBridge } from '@/lib/atmosphereBridge';
import { clamp } from '@/lib/math';
import { visitorConstellation } from '@/lib/visitorConstellation';
import { useMindscapeStore } from '@/store/useMindscapeStore';

export interface PlateTelemetrySnapshot {
  id: string;
  mountStyle: PlateMountStyle;
  imageStatus: PlateImageStatus;
  liveCoverage: number;
  trailCount: number;
  fullIlluminationCount: number;
  totalDwellSec: number;
  imprintAlpha: number;
  doubleExposureAlpha: number;
  expanded: boolean;
  rafRunning: boolean;
}

declare global {
  interface Window {
    __QIWU_PLATES__?: Record<string, PlateTelemetrySnapshot>;
  }
}

function publishPlateTelemetry(snapshot: PlateTelemetrySnapshot): void {
  if (typeof window === 'undefined') return;
  if (!window.__QIWU_PLATES__) {
    window.__QIWU_PLATES__ = {};
  }
  window.__QIWU_PLATES__[snapshot.id] = snapshot;
}

interface PlateCardProps {
  plate: MemoryPlateItem;
  pairedVariant: PlateStyleVariant;
  pairedCode: string;
  isSectionVisible: boolean;
  expanded: boolean;
  /** 设计三：配对切片正在显影时，当前切片边缘收到跨星图光影共振脉冲 */
  isResonantPartnerActive: boolean;
  onActiveChange: (plateId: string, active: boolean) => void;
  onRegisterFrameNode: (plateId: string, node: HTMLDivElement | null) => void;
  onToggleExpand: () => void;
  onResonate: (value: number) => void;
}

/**
 * 单幅「时间残像、暗房底片档案牌与重曝叠影模式」记忆切片：
 * - 轨迹留痕缓存：光束掠过中心瞬间褪雾，移开后按 2.5s ~ 4.0s 时间梯度缓慢消散
 * - 设计三：暗房底片档案铭牌（虚拟曝光时长、显影温度意象词与去功能化诗意编号）+ 跨切片边缘共振脉冲
 * - 设计四：重曝叠影模式（Double Exposure Mode）——长按 (>=460ms)、慢速凝视划过或点击重曝刻度时，
 *   当前切片与配对记忆的极淡轮廓发生半透明交叠，并浮现跨年份重曝潜句
 */
function PlateCard({
  plate,
  pairedVariant,
  pairedCode,
  isSectionVisible,
  expanded,
  isResonantPartnerActive,
  onActiveChange,
  onRegisterFrameNode,
  onToggleExpand,
  onResonate,
}: PlateCardProps) {
  const { t } = useI18n();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const tiltRef = useRef<HTMLDivElement | null>(null);
  const sheenRef = useRef<HTMLDivElement | null>(null);
  const statusLabelRef = useRef<HTMLSpanElement | null>(null);
  const darkroomCanvasRef = useRef<DarkroomPlateCanvasHandle | null>(null);
  const inPlateQuoteRef = useRef<PhotosensitiveQuoteHandle | null>(null);
  const editorialQuoteRef = useRef<PhotosensitiveQuoteHandle | null>(null);

  const afterimageRef = useRef<AfterimageField | null>(null);
  if (!afterimageRef.current) {
    afterimageRef.current = new AfterimageField(plate.id);
  }

  const [isHovered, setIsHovered] = useState(false);
  const [hasImprint, setHasImprint] = useState(
    () => (afterimageRef.current?.getImprintAlpha() ?? 0) >= 0.08,
  );
  const [isDoubleExposed, setIsDoubleExposed] = useState(false);

  const plateCopy =
    t.act2.plates[plate.id as 'plate-01' | 'plate-02' | 'plate-03' | 'plate-04'];
  const primaryQuote =
    t.fragments[plate.primaryFragmentId] ?? Object.values(t.fragments)[0];
  const echoQuote =
    t.fragments[plate.echoFragmentId] ?? Object.values(t.fragments)[0];
  const plateStatusesRef = useRef(t.act2.plateStatuses);
  plateStatusesRef.current = t.act2.plateStatuses;

  const animRef = useRef({
    rafId: 0,
    running: false,
    visible: isSectionVisible,
    hovered: false,
    expanded: false,
    doubleExposureTarget: 0,
    doubleExposureSmooth: 0,
    doubleExpireAtMs: 0,
    slowGlideAccumSec: 0,
    lastMoveCheckMs: 0,
    lastMoveX: 0.5,
    lastMoveY: 0.5,
    longPressTimer: null as number | null,
    suppressClickAfterHold: false,
    downX: 0,
    downY: 0,
    imageStatus: (plate.imageUrl ? 'loading' : 'procedural') as PlateImageStatus,
    targetX: 0.5,
    targetY: 0.5,
    smoothX: 0.5,
    smoothY: 0.5,
    smoothCoverage: 0,
    fullExpand: 0,
    rotX: 0,
    rotY: 0,
    lastMs: 0,
    lastStatusText: '',
    imprintLatched: (afterimageRef.current?.getImprintAlpha() ?? 0) >= 0.08,
  });

  animRef.current.visible = isSectionVisible;

  const setFrameNode = useCallback(
    (node: HTMLDivElement | null) => {
      frameRef.current = node;
      onRegisterFrameNode(plate.id, node);
    },
    [onRegisterFrameNode, plate.id],
  );

  const syncTelemetryAndLabel = useCallback(
    (payload: {
      liveCoverage: number;
      trailCount: number;
      hasActiveTrail: boolean;
      fullIlluminationCount: number;
      totalDwellSec: number;
      imprintAlpha: number;
      doubleExposureAlpha: number;
      expanded: boolean;
      hovered: boolean;
      rafRunning: boolean;
    }) => {
      const a = animRef.current;

      if (!a.imprintLatched && payload.imprintAlpha >= 0.08) {
        a.imprintLatched = true;
        setHasImprint(true);
        visitorConstellation.recordPlateIllumination(plate.id);
      } else if (payload.liveCoverage >= 0.25) {
        visitorConstellation.recordPlateIllumination(plate.id);
      }

      const ps = plateStatusesRef.current;
      let nextLabel: string;
      if (payload.doubleExposureAlpha > 0.22) {
        nextLabel = ps.doubleExp;
      } else if (payload.expanded) {
        nextLabel = ps.fixed;
      } else if (payload.hovered) {
        nextLabel = ps.developing;
      } else if (payload.hasActiveTrail || payload.liveCoverage > 0.025) {
        nextLabel = ps.afterimage;
      } else if (payload.imprintAlpha >= 0.08) {
        nextLabel = ps.etched;
      } else if (payload.imprintAlpha > 0.005) {
        nextLabel = ps.traced;
      } else {
        nextLabel = ps.latent;
      }

      if (statusLabelRef.current && a.lastStatusText !== nextLabel) {
        statusLabelRef.current.textContent = nextLabel;
        a.lastStatusText = nextLabel;
      }

      publishPlateTelemetry({
        id: plate.id,
        mountStyle: plate.mountStyle,
        imageStatus: a.imageStatus,
        liveCoverage: Number(payload.liveCoverage.toFixed(3)),
        trailCount: payload.trailCount,
        fullIlluminationCount: payload.fullIlluminationCount,
        totalDwellSec: Number(payload.totalDwellSec.toFixed(2)),
        imprintAlpha: Number(payload.imprintAlpha.toFixed(4)),
        doubleExposureAlpha: Number(payload.doubleExposureAlpha.toFixed(3)),
        expanded: payload.expanded,
        rafRunning: payload.rafRunning,
      });
    },
    [plate.id, plate.mountStyle],
  );

  const syncRestingVisuals = useCallback(() => {
    const a = animRef.current;
    const field = afterimageRef.current;
    if (!field) return;

    const imprintAlpha = field.getImprintAlpha();
    const imprintRatio = clamp(imprintAlpha / 0.14, 0, 1);

    if (
      a.expanded ||
      a.hovered ||
      field.hasActiveTrail() ||
      a.fullExpand > 0.004 ||
      a.doubleExposureSmooth > 0.01
    ) {
      darkroomCanvasRef.current?.renderFrame({
        nowMs: performance.now(),
        hovered: a.hovered,
        cursorX: a.smoothX,
        cursorY: a.smoothY,
        fullExpand: Math.max(a.fullExpand, a.doubleExposureSmooth * 0.65),
        imprintAlpha,
        doubleExposureAlpha: a.doubleExposureSmooth,
        parallaxX: (a.smoothX - 0.5) * -7 * Math.max(a.smoothCoverage, a.fullExpand),
        parallaxY: (a.smoothY - 0.5) * -7 * Math.max(a.smoothCoverage, a.fullExpand),
        allowShimmer: false,
        afterimage: field,
      });
    } else {
      darkroomCanvasRef.current?.renderRestingFrame(imprintAlpha, field);
    }

    const opticalState = {
      progress: a.expanded ? 1 : Math.max(a.smoothCoverage, a.doubleExposureSmooth * 0.78),
      focusX: a.smoothX,
      imprintRatio,
      isExpanded: a.expanded,
    };
    inPlateQuoteRef.current?.updateOpticalState(opticalState);
    editorialQuoteRef.current?.updateOpticalState(opticalState);

    syncTelemetryAndLabel({
      liveCoverage: a.expanded ? 1 : a.smoothCoverage,
      trailCount: 0,
      hasActiveTrail: field.hasActiveTrail(),
      fullIlluminationCount: field.getFullIlluminationCount(),
      totalDwellSec: field.getTotalDwellSec(),
      imprintAlpha,
      doubleExposureAlpha: a.doubleExposureSmooth,
      expanded: a.expanded,
      hovered: a.hovered,
      rafRunning: a.running,
    });
  }, [syncTelemetryAndLabel]);

  const ensureLoop = useCallback(() => {
    const a = animRef.current;
    if (a.running || !a.visible) return;
    a.running = true;
    a.lastMs = performance.now();

    const step = (now: number) => {
      if (!a.visible) {
        a.running = false;
        a.rafId = 0;
        syncRestingVisuals();
        return;
      }

      const field = afterimageRef.current;
      if (!field) {
        a.running = false;
        return;
      }

      const dt = Math.min(Math.max((now - a.lastMs) / 1000, 0.001), 0.05);
      a.lastMs = now;

      // 1. 平滑追踪显影光束坐标
      const posLerp = 1 - Math.exp(-16.5 * dt);
      a.smoothX += (a.targetX - a.smoothX) * posLerp;
      a.smoothY += (a.targetY - a.smoothY) * posLerp;

      // 1.5 设计四：推进重曝叠影包络（自动在到期后柔缓消退）
      if (a.doubleExpireAtMs > 0 && now > a.doubleExpireAtMs) {
        a.doubleExpireAtMs = 0;
        a.doubleExposureTarget = 0;
        setIsDoubleExposed(false);
      }
      const doubleRate = a.doubleExposureTarget > a.doubleExposureSmooth ? 4.2 : 2.1;
      a.doubleExposureSmooth +=
        (a.doubleExposureTarget - a.doubleExposureSmooth) * (1 - Math.exp(-doubleRate * dt));
      if (a.doubleExposureSmooth < 0.003 && a.doubleExposureTarget === 0) {
        a.doubleExposureSmooth = 0;
      }

      // 2. 点击展开定影缓动
      const targetFull = a.expanded ? 0.88 : 0;
      const fullLerp = 1 - Math.exp(-5.6 * dt);
      a.fullExpand += (targetFull - a.fullExpand) * fullLerp;
      if (Math.abs(targetFull - a.fullExpand) < 0.003) {
        a.fullExpand = targetFull;
      }

      // 3. 推进时间残像队列（若正处于具身呼气散雾阶段，自中心向四周吹散失焦雾气）
      if (atmosphereBridge.breathAirflow > 0.04) {
        field.applyBreathDispersion(
          atmosphereBridge.breathAirflow,
          atmosphereBridge.breathOriginX,
          atmosphereBridge.breathOriginY,
          now,
        );
      }

      const effectiveFullExpand = Math.max(a.fullExpand, a.doubleExposureSmooth * 0.62);
      const fieldResult = field.step({
        nowMs: now,
        dtSec: dt,
        hovered: a.hovered,
        cursorX: a.smoothX,
        cursorY: a.smoothY,
        fullExpand: effectiveFullExpand,
      });

      if (fieldResult.justCompletedFullIllumination) {
        ambientAudioEngine.playSubtleWhisper(plate.resonantTension, a.smoothX);
      }

      // 平滑显影面积供光敏排版丝滑响应
      const covSpeed = fieldResult.liveCoverage > a.smoothCoverage ? 10.5 : 4.8;
      const covLerp = 1 - Math.exp(-covSpeed * dt);
      a.smoothCoverage += (fieldResult.liveCoverage - a.smoothCoverage) * covLerp;
      if (a.smoothCoverage < 0.003 && fieldResult.liveCoverage === 0) {
        a.smoothCoverage = 0;
      }

      // 4. 克制 3D 暗房微倾（±5.2°）
      const prefersReduced = atmosphereBridge.reducedMotion;
      const targetRotX = a.hovered && !prefersReduced ? -(a.targetY - 0.5) * 10.4 : 0;
      const targetRotY = a.hovered && !prefersReduced ? (a.targetX - 0.5) * 10.4 : 0;
      const tiltSpeed = a.hovered ? 9.5 : 3.0;
      const tiltLerp = 1 - Math.exp(-tiltSpeed * dt);
      a.rotX += (targetRotX - a.rotX) * tiltLerp;
      a.rotY += (targetRotY - a.rotY) * tiltLerp;

      const tiltEl = tiltRef.current;
      if (tiltEl) {
        if (Math.abs(a.rotX) > 0.02 || Math.abs(a.rotY) > 0.02) {
          tiltEl.style.transform = `perspective(1100px) rotateX(${a.rotX.toFixed(2)}deg) rotateY(${a.rotY.toFixed(2)}deg)`;
        } else {
          tiltEl.style.transform = '';
        }
      }

      // 相纸表面斜向反光
      const sheenEl = sheenRef.current;
      if (sheenEl) {
        const activeEnergy = Math.max(a.smoothCoverage * 0.72, a.hovered ? 0.55 : 0);
        const sheenAlpha = activeEnergy * 0.24 * (1 - a.fullExpand * 0.45);
        sheenEl.style.opacity = sheenAlpha.toFixed(3);
        if (sheenAlpha > 0.005) {
          const angle = 114 + (a.smoothX - 0.5) * 34;
          sheenEl.style.background = `linear-gradient(${angle.toFixed(1)}deg, transparent 26%, rgba(242,184,114,0.14) 49%, rgba(237,235,228,0.11) 52%, transparent 74%)`;
        }
      }

      // 5. 渲染统一多缓冲暗房画布（含重曝叠影层）
      const parallaxStrength = Math.max(a.smoothCoverage, effectiveFullExpand);
      const parallaxX = prefersReduced ? 0 : (a.smoothX - 0.5) * -7 * parallaxStrength;
      const parallaxY = prefersReduced ? 0 : (a.smoothY - 0.5) * -7 * parallaxStrength;

      darkroomCanvasRef.current?.renderFrame({
        nowMs: now,
        hovered: a.hovered,
        cursorX: a.smoothX,
        cursorY: a.smoothY,
        fullExpand: effectiveFullExpand,
        imprintAlpha: fieldResult.imprintAlpha,
        doubleExposureAlpha: a.doubleExposureSmooth,
        parallaxX,
        parallaxY,
        allowShimmer: !prefersReduced,
        afterimage: field,
      });

      // 6. 实时驱动画幅内 & 展签双语金句光敏排版
      const opticalState = {
        progress: Math.max(a.smoothCoverage, a.doubleExposureSmooth * 0.78),
        focusX: fieldResult.focusX,
        imprintRatio: fieldResult.imprintRatio,
        isExpanded: a.expanded,
      };
      inPlateQuoteRef.current?.updateOpticalState(opticalState);
      editorialQuoteRef.current?.updateOpticalState(opticalState);

      // 7. 全部残像与重曝轨迹自然褪尽后停止 RAF
      const settled =
        !a.hovered &&
        !fieldResult.hasActiveTrail &&
        a.smoothCoverage <= 0.004 &&
        a.doubleExposureSmooth <= 0.004 &&
        a.doubleExposureTarget === 0 &&
        Math.abs(a.fullExpand - targetFull) < 0.003 &&
        Math.abs(a.rotX) < 0.04 &&
        Math.abs(a.rotY) < 0.04 &&
        !a.expanded;

      if (settled) {
        a.rotX = 0;
        a.rotY = 0;
        a.smoothCoverage = 0;
        a.doubleExposureSmooth = 0;
        if (tiltEl) tiltEl.style.transform = '';
        if (sheenEl) sheenEl.style.opacity = '0';
        a.running = false;
        a.rafId = 0;

        darkroomCanvasRef.current?.renderRestingFrame(fieldResult.imprintAlpha, field);
        inPlateQuoteRef.current?.updateOpticalState({
          progress: 0,
          focusX: 0.5,
          imprintRatio: fieldResult.imprintRatio,
          isExpanded: false,
        });
        editorialQuoteRef.current?.updateOpticalState({
          progress: 0,
          focusX: 0.5,
          imprintRatio: fieldResult.imprintRatio,
          isExpanded: false,
        });

        syncTelemetryAndLabel({
          ...fieldResult,
          liveCoverage: 0,
          doubleExposureAlpha: 0,
          expanded: a.expanded,
          hovered: false,
          rafRunning: false,
        });
        return;
      }

      syncTelemetryAndLabel({
        ...fieldResult,
        doubleExposureAlpha: a.doubleExposureSmooth,
        expanded: a.expanded,
        hovered: a.hovered,
        rafRunning: true,
      });

      a.rafId = window.requestAnimationFrame(step);
    };

    a.rafId = window.requestAnimationFrame(step);
  }, [plate.resonantTension, syncRestingVisuals, syncTelemetryAndLabel]);

  /** 激活或切换重曝叠影模式（durationMs = 0 表示持续驻留直至再次切换） */
  const triggerDoubleExposure = useCallback(
    (durationMs = 4600) => {
      const a = animRef.current;
      a.doubleExposureTarget = 1;
      a.doubleExpireAtMs = durationMs > 0 ? performance.now() + durationMs : 0;
      setIsDoubleExposed(true);
      visitorConstellation.recordPlateDoubleExposure(plate.id);
      ambientAudioEngine.playSubtleWhisper(plate.resonantTension, a.smoothX);
      ensureLoop();
    },
    [ensureLoop, plate.id, plate.resonantTension],
  );

  const handleToggleDoubleExposure = useCallback(() => {
    const a = animRef.current;
    if (a.doubleExposureTarget > 0.5) {
      a.doubleExposureTarget = 0;
      a.doubleExpireAtMs = 0;
      setIsDoubleExposed(false);
      ensureLoop();
    } else {
      triggerDoubleExposure(6500);
    }
  }, [ensureLoop, triggerDoubleExposure]);

  // 同步 expanded 展开态变化
  useEffect(() => {
    animRef.current.expanded = expanded;
    if (isSectionVisible) {
      ensureLoop();
    } else {
      syncRestingVisuals();
    }
  }, [expanded, isSectionVisible, ensureLoop, syncRestingVisuals]);

  // IntersectionObserver 离屏休眠与重新入屏唤醒
  useEffect(() => {
    const a = animRef.current;
    if (!isSectionVisible) {
      if (a.rafId) {
        window.cancelAnimationFrame(a.rafId);
        a.rafId = 0;
      }
      a.running = false;
      afterimageRef.current?.persistNow();
      return;
    }

    if (
      a.hovered ||
      a.expanded ||
      a.doubleExposureSmooth > 0.01 ||
      afterimageRef.current?.hasActiveTrail()
    ) {
      ensureLoop();
    } else {
      syncRestingVisuals();
    }

    // 监听具身呼气气流，仅在卡片可见且静息时唤醒吹散暗房雾气
    const onBreathTick = () => {
      if (atmosphereBridge.breathAirflow <= 0.04 || animRef.current.running) return;
      const el = frameRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.bottom > -80 && rect.top < window.innerHeight + 80) {
        ensureLoop();
      }
    };
    gsap.ticker.add(onBreathTick);
    return () => {
      gsap.ticker.remove(onBreathTick);
    };
  }, [isSectionVisible, ensureLoop, syncRestingVisuals]);

  useEffect(() => {
    const a = animRef.current;
    const field = afterimageRef.current;
    return () => {
      if (a.longPressTimer !== null) {
        window.clearTimeout(a.longPressTimer);
        a.longPressTimer = null;
      }
      if (a.rafId) {
        window.cancelAnimationFrame(a.rafId);
        a.rafId = 0;
      }
      a.running = false;
      field?.persistNow();
    };
  }, []);

  const handleImageStatusChange = useCallback(
    (status: PlateImageStatus) => {
      animRef.current.imageStatus = status;
      syncRestingVisuals();
    },
    [syncRestingVisuals],
  );

  const updatePointerTarget = (
    clientX: number,
    clientY: number,
  ): { nx: number; ny: number } | null => {
    const node = frameRef.current;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    const nx = clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    const ny = clamp((clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
    animRef.current.targetX = nx;
    animRef.current.targetY = ny;
    return { nx, ny };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const coords = updatePointerTarget(event.clientX, event.clientY);
    if (!coords) return;
    const a = animRef.current;
    a.downX = event.clientX;
    a.downY = event.clientY;
    a.suppressClickAfterHold = false;

    if (a.longPressTimer !== null) {
      window.clearTimeout(a.longPressTimer);
    }
    // 设计四：长按切片 >= 460ms 触发双重曝光叠影
    a.longPressTimer = window.setTimeout(() => {
      a.longPressTimer = null;
      a.suppressClickAfterHold = true;
      triggerDoubleExposure(5200);
    }, 460);
  };

  const handlePointerUpOrCancel = () => {
    const a = animRef.current;
    if (a.longPressTimer !== null) {
      window.clearTimeout(a.longPressTimer);
      a.longPressTimer = null;
    }
  };

  const handlePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    const coords = updatePointerTarget(event.clientX, event.clientY);
    if (!coords) return;
    const a = animRef.current;
    const field = afterimageRef.current;
    const now = performance.now();

    if (!a.hovered) {
      a.smoothX = coords.nx;
      a.smoothY = coords.ny;
    }
    a.hovered = true;
    a.lastMoveCheckMs = now;
    a.lastMoveX = coords.nx;
    a.lastMoveY = coords.ny;
    a.slowGlideAccumSec = 0;

    setIsHovered(true);
    onActiveChange(plate.id, true);
    field?.resetPointerOrigin();
    field?.stampPointer(coords.nx, coords.ny, now, true);
    ensureLoop();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const coords = updatePointerTarget(event.clientX, event.clientY);
    if (!coords) return;
    const a = animRef.current;
    const now = performance.now();

    if (
      a.longPressTimer !== null &&
      Math.hypot(event.clientX - a.downX, event.clientY - a.downY) > 18
    ) {
      window.clearTimeout(a.longPressTimer);
      a.longPressTimer = null;
    }

    if (!a.hovered) {
      a.hovered = true;
      setIsHovered(true);
      onActiveChange(plate.id, true);
    }

    // 设计四：以特定慢速凝视节奏（归一化速率 0.04 ~ 0.42/s）连续划过 >= 1.15s 时自动触发重曝叠影
    const dtMove = (now - a.lastMoveCheckMs) / 1000;
    if (dtMove >= 0.035 && dtMove < 0.4) {
      const distNorm = Math.hypot(coords.nx - a.lastMoveX, coords.ny - a.lastMoveY);
      const normSpeed = distNorm / dtMove;
      if (normSpeed >= 0.04 && normSpeed <= 0.42) {
        a.slowGlideAccumSec += dtMove;
        if (a.slowGlideAccumSec >= 1.15 && a.doubleExposureTarget < 0.5) {
          a.slowGlideAccumSec = 0;
          triggerDoubleExposure(4500);
        }
      } else if (normSpeed > 0.9) {
        a.slowGlideAccumSec = Math.max(0, a.slowGlideAccumSec - dtMove * 0.6);
      }
      a.lastMoveCheckMs = now;
      a.lastMoveX = coords.nx;
      a.lastMoveY = coords.ny;
    }

    afterimageRef.current?.stampPointer(coords.nx, coords.ny, now);
    ensureLoop();
  };

  const handlePointerLeave = () => {
    const a = animRef.current;
    if (a.longPressTimer !== null) {
      window.clearTimeout(a.longPressTimer);
      a.longPressTimer = null;
    }
    a.hovered = false;
    a.slowGlideAccumSec = 0;
    setIsHovered(false);
    onActiveChange(plate.id, false);
    afterimageRef.current?.resetPointerOrigin();
    afterimageRef.current?.persistNow();
    ensureLoop();
  };

  const handleFrameClick = () => {
    if (animRef.current.suppressClickAfterHold) {
      animRef.current.suppressClickAfterHold = false;
      return;
    }
    onToggleExpand();
  };

  const isFocused = isHovered || expanded || isDoubleExposed;
  const isDeckleTorn = plate.mountStyle === 'film-strip';
  const isFluidAperture = plate.mountStyle === 'broken-aperture';
  const isWatercolorWash = plate.mountStyle === 'deckle-archival';
  const isArchSlice = plate.mountStyle === 'ccd-viewfinder';

  const organicShapeClass = isFluidAperture
    ? 'plate-organic-aperture'
    : isWatercolorWash
      ? 'plate-watercolor-mask'
      : '';

  const organicClipStyle = isDeckleTorn
    ? { clipPath: 'url(#qiwu-clip-deckle)' }
    : isArchSlice
      ? { clipPath: 'url(#qiwu-clip-arch)' }
      : undefined;

  return (
    <article
      data-plate-id={plate.id}
      data-mount-style={plate.mountStyle}
      data-double-exposed={isDoubleExposed ? 'true' : 'false'}
      data-resonant-partner={isResonantPartnerActive ? 'true' : 'false'}
      className={`group relative flex flex-col ${plate.layoutClass}`}
    >
      {/* 顶部无框档案刻度 */}
      <div
        data-archival-plaque={plate.id}
        className="scrim-editorial mb-3 flex flex-wrap items-center justify-between gap-2 pb-2"
      >
        <div className="flex items-center gap-2.5">
          <span
            className="h-1.5 w-1.5 rounded-full transition-colors duration-500"
            style={{
              backgroundColor: isDoubleExposed
                ? '#FF441A'
                : isFocused || isResonantPartnerActive
                  ? '#F2B872'
                  : 'rgba(155, 160, 171, 0.58)',
              boxShadow:
                isDoubleExposed || isFocused || isResonantPartnerActive
                  ? '0 0 10px rgba(242, 184, 114, 0.78)'
                  : 'none',
            }}
          />
          <span className="font-hud-mono text-[13px] tracking-[0.16em] text-[#EDEBE4]/86">
            {plateCopy.archivalCode}
          </span>
        </div>

        <div className="font-hud-mono flex items-center gap-3 text-[13px] tracking-[0.14em] text-[#F2B872]/88">
          <span>{plateCopy.virtualExposure}</span>
          <span className="hidden text-[#EDEBE4]/36 sm:inline">·</span>
          <span className="hidden font-hand text-[14.5px] tracking-[0.06em] text-[#EDEBE4]/78 sm:inline">
            {plateCopy.developerTemp}
          </span>
        </div>
      </div>

      {/* 3D 视差外框容器（彻底去方正化：四种有机形态） */}
      <div
        ref={setFrameNode}
        role="button"
        tabIndex={0}
        data-no-ignite="true"
        data-memory-plate="true"
        data-cursor="develop"
        aria-expanded={expanded}
        aria-label={t.act2.plateAria(plateCopy.title)}
        onClick={handleFrameClick}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggleExpand();
          } else if (event.key === 'd' || event.key === 'D') {
            event.preventDefault();
            handleToggleDoubleExposure();
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUpOrCancel}
        onPointerCancel={handlePointerUpOrCancel}
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={`relative w-full cursor-pointer select-none ${plate.aspectClass}`}
      >
        <div
          ref={tiltRef}
          className={`relative h-full w-full overflow-visible will-change-transform ${
            isWatercolorWash ? '' : isDeckleTorn ? 'plate-deckle-backing' : 'plate-film-shadow'
          }`}
        >
          {/* 有机裁切画幅本体 */}
          <div
            className={`relative h-full w-full overflow-hidden ${
              isWatercolorWash ? 'bg-transparent' : 'bg-[#070709]/85'
            } ${organicShapeClass}`}
            style={organicClipStyle}
          >
            <DarkroomPlateCanvas
              ref={darkroomCanvasRef}
              variant={plate.variant}
              pairedVariant={pairedVariant}
              imageUrl={plate.imageUrl}
              imageBlend={plate.imageBlend}
              edgeFeather={isWatercolorWash}
              onImageStatusChange={handleImageStatusChange}
              onBuffersReady={syncRestingVisuals}
            />

            <PhotosensitiveQuote
              ref={inPlateQuoteRef}
              mode="in-plate"
              eyebrow={`${plateCopy.code.slice(0, 2)} — IV // ${plateCopy.virtualExposure}`}
              zh={primaryQuote.primary}
              en={primaryQuote.companion}
              className={isFluidAperture || isWatercolorWash ? 'px-10 sm:px-14' : ''}
            />

            {/* 重曝叠影激活时浮现的跨年份记忆交叠潜句 */}
            <div
              aria-live="polite"
              className={`pointer-events-none absolute inset-x-0 top-0 z-15 bg-gradient-to-b from-[#070709]/88 via-[#070709]/48 to-transparent px-7 pt-6 pb-8 transition-all duration-700 ${
                isDoubleExposed
                  ? 'translate-y-0 opacity-100'
                  : '-translate-y-2 opacity-0'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-hud-mono tracking-[0.16em] text-[#FF441A]">
                <span>
                  {t.act2.doubleExpHeader} // {plateCopy.code.slice(0, 2)} × {pairedCode.slice(0, 2)}
                </span>
                <span className="text-[#F2B872]">{t.act2.doubleExpSub}</span>
              </div>
              <p className="font-zh-body mt-1.5 text-[16px] leading-relaxed tracking-[0.06em] text-[#EDEBE4]/95">
                {plateCopy.doubleExposurePrimary}
              </p>
              <p className="font-hand mt-0.5 text-[16.5px] tracking-[0.03em] text-[#F2B872]/88">
                {plateCopy.doubleExposureCompanion}
              </p>
            </div>

            <div
              ref={sheenRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 mix-blend-soft-light"
              style={{ opacity: 0 }}
            />

            {/* 画幅底部无框曝光状态（莫奈水彩态居中柔化，避免触碰消融边缘） */}
            <div
              className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 pt-12 ${
                isWatercolorWash
                  ? 'px-10 pb-8'
                  : isArchSlice
                    ? 'bg-gradient-to-t from-[#070709]/88 via-[#070709]/38 to-transparent pl-6 pr-20 pb-4'
                    : 'bg-gradient-to-t from-[#070709]/88 via-[#070709]/38 to-transparent px-6 pb-4'
              }`}
            >
              <span className="font-hud-mono truncate text-[13px] tracking-[0.14em] text-[#EDEBE4]/86">
                {plateCopy.exposureMeta}
              </span>
              <span
                ref={statusLabelRef}
                className="font-hud-mono shrink-0 text-[13px] tracking-[0.14em] text-[#F2B872]/95"
              >
                {isDoubleExposed
                  ? t.act2.plateStatuses.doubleExp
                  : isResonantPartnerActive
                    ? t.act2.plateStatuses.resonating
                    : hasImprint
                      ? t.act2.plateStatuses.etched
                      : t.act2.plateStatuses.latent}
              </span>
            </div>
          </div>

          <PlateMountFrame
            mountStyle={plate.mountStyle}
            frameMark={plateCopy.frameMark}
            isFocused={isFocused}
            hasImprint={hasImprint}
            isResonantPulse={isResonantPartnerActive}
            isDoubleExposed={isDoubleExposed}
          />
        </div>
      </div>

      {/* 展签与光敏引文（杂志级字阶，自由压跨光影下方） */}
      <div className="scrim-editorial mt-7 flex flex-col gap-4 px-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3">
          <div>
            <p className="font-hud-mono text-[13px] tracking-[0.18em] text-[#F2B872]/92">
              {plateCopy.code}
            </p>
            <h3 className="type-subtitle font-zh-display mt-1 font-light tracking-[0.06em] text-[var(--ink-primary)]">
              {plateCopy.subtitle}
            </h3>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="font-hand text-[15.5px] tracking-[0.08em] text-[#EDEBE4]/82">
              {plateCopy.lineage}
            </span>
            <span className="font-hud-mono text-[13px] tracking-[0.14em] text-[#EDEBE4]/70">
              {t.act2.resonanceLabel} ↔ {pairedCode}
            </span>
          </div>
        </div>

        <PhotosensitiveQuote
          ref={editorialQuoteRef}
          mode="editorial"
          zh={primaryQuote.primary}
          en={primaryQuote.companion}
        />

        {expanded && (
          <div className="mt-2 space-y-3.5 border-l border-[#F2B872]/55 pl-5">
            <p className="font-zh-body text-[18px] leading-[1.82] text-[#EDEBE4]/88">
              {plateCopy.curatorialNote}
            </p>
            <div className="space-y-1.5 pt-1">
              <p className="type-body font-zh-display text-[#EDEBE4]">
                {t.common.quoteOpen}
                {echoQuote.primary}
                {t.common.quoteClose}
              </p>
              <p className="type-companion-latin font-hand text-[#EDEBE4]/80">
                {echoQuote.companion}
              </p>
            </div>
          </div>
        )}

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              data-no-ignite="true"
              onClick={onToggleExpand}
              className="font-hud-mono cursor-pointer text-[13px] tracking-[0.16em] text-[#EDEBE4]/82 underline decoration-[#EDEBE4]/28 underline-offset-4 transition-colors hover:text-[#F2B872] hover:decoration-[#F2B872]"
            >
              {expanded ? t.act2.collapseBtn : t.act2.expandBtn}
            </button>

            <button
              type="button"
              data-no-ignite="true"
              aria-pressed={isDoubleExposed}
              onClick={handleToggleDoubleExposure}
              title={t.act2.doubleExpTitle}
              className={`font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.14em] transition-colors ${
                isDoubleExposed
                  ? 'text-[#FF441A]'
                  : 'text-[#EDEBE4]/78 hover:text-[#F2B872]'
              }`}
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{isDoubleExposed ? t.act2.doubleExpActiveBtn : t.act2.doubleExpBtn}</span>
            </button>
          </div>

          <button
            type="button"
            data-no-ignite="true"
            onClick={() => onResonate(plate.resonantTension)}
            className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.16em] text-[#F2B872] transition-colors hover:text-[#FF441A]"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>
              {t.common.resonate} · {plate.resonantTension.toFixed(2)}
            </span>
          </button>
        </div>
      </div>
    </article>
  );
}

interface PlateAnchor {
  id: string;
  cx: number;
  cy: number;
}

/**
 * 第二幕 · 被铭记的模糊（Latent Plates）
 * - 1440px 宽屏展陈 + 双翼暗房档案导览
 * - 设计三：4 块切片之间的 0.5px~1px 贝塞尔隐形星图连线与跨切片光影共振脉冲 + 暗房底片档案牌
 * - 设计四：长按 / 慢速划过 / 档案键触发「重曝叠影模式（Double Exposure Mode）」
 */
export function MemoryPlates() {
  const { t } = useI18n();
  const sectionRef = useRef<HTMLElement | null>(null);
  const galleryGridRef = useRef<HTMLDivElement | null>(null);
  const frameNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const isSectionVisible = useInViewSleep(sectionRef, '180px 0px');
  const setTension = useMindscapeStore((state) => state.setTension);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activePlateId, setActivePlateId] = useState<string | null>(null);
  const [constellationGeom, setConstellationGeom] = useState<{
    width: number;
    height: number;
    anchors: Record<string, PlateAnchor>;
  }>({ width: 1200, height: 1400, anchors: {} });

  const plateMap = useMemo(() => {
    const map = new Map<string, MemoryPlateItem>();
    MEMORY_PLATES.forEach((p) => map.set(p.id, p));
    return map;
  }, []);

  const recomputeConstellation = useCallback(() => {
    const gridEl = galleryGridRef.current;
    if (!gridEl) return;
    const gridRect = gridEl.getBoundingClientRect();
    const width = Math.max(Math.round(gridRect.width), 320);
    const height = Math.max(Math.round(gridRect.height), 480);

    const anchors: Record<string, PlateAnchor> = {};
    frameNodesRef.current.forEach((node, id) => {
      const r = node.getBoundingClientRect();
      anchors[id] = {
        id,
        cx: r.left - gridRect.left + r.width * 0.5,
        cy: r.top - gridRect.top + r.height * 0.5,
      };
    });

    setConstellationGeom({ width, height, anchors });
  }, []);

  const handleRegisterFrameNode = useCallback(
    (plateId: string, node: HTMLDivElement | null) => {
      if (node) {
        frameNodesRef.current.set(plateId, node);
      } else {
        frameNodesRef.current.delete(plateId);
      }
    },
    [],
  );

  useEffect(() => {
    const gridEl = galleryGridRef.current;
    if (!gridEl) return;
    let rafId = 0;
    const scheduleRecompute = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        recomputeConstellation();
      });
    };
    scheduleRecompute();
    const ro = new ResizeObserver(scheduleRecompute);
    ro.observe(gridEl);
    window.addEventListener('resize', scheduleRecompute, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', scheduleRecompute);
    };
  }, [recomputeConstellation, expandedId]);

  const handleActiveChange = useCallback((plateId: string, active: boolean) => {
    setActivePlateId((prev) => (active ? plateId : prev === plateId ? null : prev));
  }, []);

  const activePlate = activePlateId ? plateMap.get(activePlateId) : null;
  const resonantPartnerId = activePlate?.pairedPlateId ?? null;

  // 定义 4 块切片之间的隐形星图贝塞尔连线拓扑
  const constellationThreads = useMemo(() => {
    const a = constellationGeom.anchors;
    const pairs: Array<{
      id: string;
      from: string;
      to: string;
      isPrimaryResonance: boolean;
      curveOffset: number;
      label: string;
    }> = [
      {
        id: 'thread-01-04',
        from: 'plate-01',
        to: 'plate-04',
        isPrimaryResonance: true,
        curveOffset: -64,
        label: t.act2.threadLabels.t0104,
      },
      {
        id: 'thread-02-03',
        from: 'plate-02',
        to: 'plate-03',
        isPrimaryResonance: true,
        curveOffset: 58,
        label: t.act2.threadLabels.t0203,
      },
      {
        id: 'thread-01-02',
        from: 'plate-01',
        to: 'plate-02',
        isPrimaryResonance: false,
        curveOffset: -36,
        label: '01 · 02',
      },
      {
        id: 'thread-03-04',
        from: 'plate-03',
        to: 'plate-04',
        isPrimaryResonance: false,
        curveOffset: 42,
        label: '03 · 04',
      },
      {
        id: 'thread-01-03',
        from: 'plate-01',
        to: 'plate-03',
        isPrimaryResonance: false,
        curveOffset: -28,
        label: '01 · 03',
      },
    ];

    return pairs
      .map((item) => {
        const p1 = a[item.from];
        const p2 = a[item.to];
        if (!p1 || !p2) return null;
        const mx = (p1.cx + p2.cx) * 0.5;
        const my = (p1.cy + p2.cy) * 0.5;
        const dx = p2.cx - p1.cx;
        const dy = p2.cy - p1.cy;
        const len = Math.max(Math.hypot(dx, dy), 1);
        const nx = -dy / len;
        const ny = dx / len;
        const ctrlX = mx + nx * item.curveOffset;
        const ctrlY = my + ny * item.curveOffset;
        const pathD = `M ${p1.cx.toFixed(1)} ${p1.cy.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${p2.cx.toFixed(1)} ${p2.cy.toFixed(1)}`;
        const isHighlighted =
          activePlateId === item.from || activePlateId === item.to;

        return {
          ...item,
          pathD,
          midX: (p1.cx + 2 * ctrlX + p2.cx) * 0.25,
          midY: (p1.cy + 2 * ctrlY + p2.cy) * 0.25,
          isHighlighted,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activePlateId, constellationGeom.anchors, t.act2.threadLabels.t0104, t.act2.threadLabels.t0203]);

  return (
    <section
      ref={sectionRef}
      id="act-memory-plates"
      data-act-index={1}
      aria-label={t.act2.ariaLabel}
      className="relative z-10 w-full max-w-none overflow-x-clip px-[var(--stage-gutter)] py-16 md:py-24"
    >
      {/* 全局共享有机裁切 SVG ClipPath 定义（01 手工撕纸毛边 & 04 美术馆雕塑拱门） */}
      <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
        <defs>
          <clipPath id="qiwu-clip-deckle" clipPathUnits="objectBoundingBox">
            <path d={DECKLE_CLIP_PATH_UNIT} />
          </clipPath>
          <clipPath id="qiwu-clip-arch" clipPathUnits="objectBoundingBox">
            <path d={ARCH_CLIP_PATH_UNIT} />
          </clipPath>
        </defs>
      </svg>

      {/* 非对称幕首策展导语（杂志级流体大标题 + 手工落款印记） */}
      <header className="scrim-editorial mb-16 grid grid-cols-1 gap-8 md:mb-22 md:grid-cols-12">
        <div className="md:col-span-6">
          <div className="flex flex-wrap items-center gap-4">
            <CalligraphicChapterSeal mark="02" caption={t.act2.chapterSealWord} />
            <p className="font-hud-mono text-[13px] tracking-[0.2em] text-[#F2B872]/90">
              {t.act2.eyebrow}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-start gap-5">
            <h2 className="type-heading font-zh-display font-light tracking-[0.14em] text-[var(--ink-primary)]">
              {t.act2.heading}
            </h2>
            <InterlinearGloss gloss={INTERLINEAR_GLOSSES['plates-clarity']} />
          </div>
          <p className="type-subtitle font-hand mt-3 tracking-[0.04em] text-[#EDEBE4]/82">
            {t.act2.subtitle}
          </p>
          <NoumenalArchitectNote fig="FIG.03" className="mt-5" />
        </div>

        <div className="flex flex-col justify-end gap-5 md:col-span-6">
          <QuantumGazeFragment
            id="plates-gaze-paradox"
            coordinateCode={t.act2.gazeParadox.coord}
            zh={t.act2.gazeParadox.primary}
            en={t.act2.gazeParadox.companion}
            stillnessPoemZh={t.act2.gazeParadox.stillnessPrimary}
            stillnessPoemEn={t.act2.gazeParadox.stillnessCompanion}
          />
          <div className="font-hud-mono flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--hairline-color)] pt-3 text-[13px] tracking-[0.16em] text-[#EDEBE4]/76">
            <span>{t.act2.constellationHint}</span>
            <span className="text-[#F2B872]/90">{t.act2.doubleExpHint}</span>
          </div>
          <NoumenalArchitectNote fig="FIG.04" align="right" className="self-end" />
        </div>
      </header>

      {/* 打破网格的 4 块 38vw~56vw 有机雕塑全出血错落画卷 */}
      <div
        ref={galleryGridRef}
        className="relative grid grid-cols-1 gap-y-20 md:grid-cols-12 md:gap-x-10 md:gap-y-20 lg:gap-x-14"
      >
        <svg
          aria-hidden="true"
          data-memory-constellation="true"
          viewBox={`0 0 ${constellationGeom.width} ${constellationGeom.height}`}
          className="pointer-events-none absolute inset-0 -z-10 hidden h-full w-full overflow-visible md:block"
        >
          {constellationThreads.map((thread) => {
            const strokeColor = thread.isHighlighted
              ? thread.isPrimaryResonance
                ? 'rgba(242, 184, 114, 0.64)'
                : 'rgba(237, 235, 228, 0.36)'
              : thread.isPrimaryResonance
                ? 'rgba(242, 184, 114, 0.24)'
                : 'rgba(155, 160, 171, 0.16)';

            return (
              <g key={thread.id}>
                <path
                  d={thread.pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={thread.isHighlighted && thread.isPrimaryResonance ? 1.15 : 0.75}
                  strokeDasharray={thread.isPrimaryResonance ? '5 7' : '2.5 8'}
                  className="transition-all duration-700"
                />
                <circle
                  cx={thread.midX}
                  cy={thread.midY}
                  r={thread.isHighlighted ? 3.2 : 1.8}
                  fill={thread.isHighlighted ? '#F2B872' : 'rgba(237, 235, 228, 0.38)'}
                  className="transition-all duration-500"
                />
                {thread.isPrimaryResonance && (
                  <text
                    x={thread.midX + 10}
                    y={thread.midY - 8}
                    fill={
                      thread.isHighlighted
                        ? 'rgba(242, 184, 114, 0.92)'
                        : 'rgba(237, 235, 228, 0.56)'
                    }
                    fontSize="13"
                    fontFamily="var(--font-sans)"
                    letterSpacing="0.14em"
                  >
                    {thread.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* 宽屏右上侧留白区策展暗房手札 */}
        <aside
          aria-hidden="true"
          className="scrim-editorial pointer-events-none hidden flex-col justify-between border-l border-[var(--hairline-color)] pl-6 md:col-span-5 md:col-start-8 md:row-start-1 md:mb-6 lg:flex"
          style={{ alignSelf: 'start' }}
        >
          <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#F2B872]/88">
            {t.act2.ledgerTitle}
          </span>
          <div className="mt-2.5 flex items-start gap-4">
            <p className="font-zh-body text-[16.5px] leading-[1.82] tracking-[0.05em] text-[#EDEBE4]/86">
              {t.act2.ledgerBody}
            </p>
            <InterlinearGloss gloss={INTERLINEAR_GLOSSES['plates-ledger']} className="shrink-0" />
          </div>
          <span className="font-hand mt-2.5 text-[16px] tracking-[0.04em] text-[#EDEBE4]/74">
            {t.act2.ledgerSub}
          </span>
        </aside>

        {MEMORY_PLATES.map((plate) => {
          const paired = plateMap.get(plate.pairedPlateId) ?? MEMORY_PLATES[0];
          const pairedLocalized =
            t.act2.plates[paired.id as 'plate-01' | 'plate-02' | 'plate-03' | 'plate-04'];
          return (
            <PlateCard
              key={plate.id}
              plate={plate}
              pairedVariant={paired.variant}
              pairedCode={pairedLocalized.code}
              isSectionVisible={isSectionVisible}
              expanded={expandedId === plate.id}
              isResonantPartnerActive={resonantPartnerId === plate.id}
              onActiveChange={handleActiveChange}
              onRegisterFrameNode={handleRegisterFrameNode}
              onToggleExpand={() =>
                setExpandedId((prev) => (prev === plate.id ? null : plate.id))
              }
              onResonate={(value) => setTension(value)}
            />
          );
        })}
      </div>

      {/* 第二幕尾声：德里达“涂抹之下的书写” #2 */}
      <div className="scrim-editorial mt-16 grid grid-cols-1 md:grid-cols-12">
        <div className="md:col-span-8 md:col-start-2">
          <SousRatureText pair={SOUS_RATURE_PAIRS['rature-blur']} />
        </div>
      </div>

      <MarginaliaRail note={MARGINALIA_NOTES[1]} />
    </section>
  );
}
