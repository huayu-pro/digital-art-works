import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import type { ReconciliationFolio } from '@/data/exhibition';
import { useI18n } from '@/i18n';
import { accessibilityAndPerf } from '@/lib/accessibilityAndPerf';
import { ambientAudioEngine } from '@/lib/ambientAudioEngine';
import {
  applyWipeToKintsugi,
  buildKintsugiNetwork,
  exciteProximityTremor,
  renderKintsugiOverlay,
  renderKintsugiUnderlay,
  resetKintsugiNetwork,
  stepKintsugiNetwork,
  type KintsugiFinishMode,
  type KintsugiNetwork,
} from '@/lib/kintsugiFracture';
import { clamp, lerp } from '@/lib/math';
import { visitorConstellation } from '@/lib/visitorConstellation';

interface SensitivityWipeCardProps {
  folio: ReconciliationFolio;
  isSectionVisible: boolean;
  onResonate: (tension: number) => void;
}

const GRID_COLS = 10;
const GRID_ROWS = 6;
const RECONCILE_COVERAGE_THRESHOLD = 0.46;
const PROXIMITY_PAD_PX = 42;

type ShardPoint = readonly [number, number]; // [x%, y%]

interface ShardMorphProfile {
  sharp: readonly ShardPoint[];
  soft: readonly ShardPoint[];
  layoutClass: string;
}

/**
 * 三片互不雷同的不规则金缮残片（Organic Kintsugi Shards）：
 * - sharp：初见时带锋芒与防御切面的不对称陶瓷/黑曜石残片
 * - soft：随着光标抚拭、裂隙渗出金缮微光，尖锐折角舒展柔化为温润器皿轮廓（“形态即和解”）
 */
const SHARD_PROFILES: Record<'folio-01' | 'folio-02' | 'folio-03', ShardMorphProfile> = {
  'folio-01': {
    sharp: [
      [2.6, 4.2],
      [64.5, 0.8],
      [97.2, 7.6],
      [99.4, 62.0],
      [93.2, 95.8],
      [34.0, 99.0],
      [1.4, 91.5],
      [0.4, 34.0],
    ],
    soft: [
      [1.2, 2.2],
      [56.0, 0.6],
      [98.4, 3.4],
      [99.4, 54.0],
      [97.4, 97.2],
      [44.0, 99.2],
      [1.8, 96.4],
      [0.6, 44.0],
    ],
    layoutClass: 'w-full md:w-[76%] lg:w-[68%] md:ml-0 lg:-ml-[2.5vw]',
  },
  'folio-02': {
    sharp: [
      [5.4, 1.4],
      [78.0, 3.2],
      [99.2, 16.5],
      [96.6, 78.0],
      [88.4, 98.4],
      [21.0, 96.8],
      [0.8, 82.0],
      [2.2, 24.5],
    ],
    soft: [
      [2.6, 1.0],
      [68.0, 1.2],
      [98.8, 7.2],
      [98.6, 70.0],
      [95.4, 98.4],
      [28.0, 98.6],
      [1.2, 91.0],
      [1.0, 32.0],
    ],
    layoutClass: 'w-full md:w-[78%] lg:w-[70%] md:ml-auto lg:-mr-[2.5vw] md:-mt-4',
  },
  'folio-03': {
    sharp: [
      [1.8, 7.8],
      [48.5, 1.0],
      [96.8, 4.8],
      [99.2, 48.0],
      [94.4, 93.2],
      [54.0, 99.2],
      [4.2, 95.4],
      [0.6, 54.0],
    ],
    soft: [
      [1.2, 3.6],
      [50.0, 0.8],
      [98.2, 2.6],
      [99.2, 50.0],
      [97.2, 96.8],
      [52.0, 99.2],
      [2.2, 97.4],
      [0.8, 50.0],
    ],
    layoutClass: 'w-full md:w-[76%] lg:w-[68%] md:ml-[10%] md:-mt-2',
  },
};

/**
 * 「敏感与和解」不规则金缮残片（Organic Kintsugi Shards — 形态即和解 + 五语重构）
 */
export function SensitivityWipeCard({
  folio,
  isSectionVisible,
  onResonate,
}: SensitivityWipeCardProps) {
  const { t } = useI18n();
  const folioKey = folio.id as 'folio-01' | 'folio-02' | 'folio-03';
  const folioCopy = t.act4.folios[folioKey];
  const profile = SHARD_PROFILES[folioKey] ?? SHARD_PROFILES['folio-01'];

  const cardRef = useRef<HTMLElement | null>(null);
  const underlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [coverage, setCoverage] = useState(0);
  const [reconciled, setReconciled] = useState(false);
  const [finishMode, setFinishMode] = useState<KintsugiFinishMode>('kintsugi');

  const isVisibleRef = useRef(isSectionVisible);
  isVisibleRef.current = isSectionVisible;

  const finishModeRef = useRef<KintsugiFinishMode>(finishMode);
  finishModeRef.current = finishMode;

  const stateRef = useRef<{
    net: KintsugiNetwork;
    lastStampX: number;
    lastStampY: number;
    grid: Uint8Array;
    coveredCount: number;
    healRatio: number;
    reconciled: boolean;
    rafId: number;
    running: boolean;
    lastMs: number;
    elapsed: number;
    width: number;
    height: number;
    dpr: number;
    reducedMotion: boolean;
    allowMicroTremor: boolean;
    touchStartX: number;
    touchStartY: number;
    touchWipedDist: number;
    suppressNextClick: boolean;
    sweepTimerIds: number[];
  }>({
    net: buildKintsugiNetwork(folio.crackSeed),
    lastStampX: -999,
    lastStampY: -999,
    grid: new Uint8Array(GRID_COLS * GRID_ROWS),
    coveredCount: 0,
    healRatio: 0,
    reconciled: false,
    rafId: 0,
    running: false,
    lastMs: 0,
    elapsed: 0,
    width: 600,
    height: 360,
    dpr: 1,
    reducedMotion: accessibilityAndPerf.getProfile().reducedMotion,
    allowMicroTremor: accessibilityAndPerf.getProfile().allowMicroTremor,
    touchStartX: 0,
    touchStartY: 0,
    touchWipedDist: 0,
    suppressNextClick: false,
    sweepTimerIds: [],
  });

  const paintBothLayers = useCallback(() => {
    const st = stateRef.current;
    const calmMode = st.reducedMotion || !st.allowMicroTremor;
    const underCtx = underlayCanvasRef.current?.getContext('2d');
    const overCtx = overlayCanvasRef.current?.getContext('2d');
    if (underCtx) {
      renderKintsugiUnderlay(
        underCtx,
        st.net,
        st.width,
        st.height,
        st.dpr,
        st.elapsed,
        calmMode,
      );
    }
    if (overCtx) {
      renderKintsugiOverlay(
        overCtx,
        st.net,
        st.width,
        st.height,
        st.dpr,
        st.elapsed,
        st.healRatio,
        calmMode,
      );
    }
  }, []);

  const ensureRenderLoop = useCallback(() => {
    const st = stateRef.current;
    if (st.running || !isVisibleRef.current) return;
    st.running = true;
    st.lastMs = performance.now();

    const step = (now: number) => {
      if (!isVisibleRef.current || document.hidden) {
        st.running = false;
        st.rafId = 0;
        return;
      }

      const dtSec = clamp((now - st.lastMs) / 1000, 0.004, 0.05);
      st.lastMs = now;
      st.elapsed += dtSec;

      const needsMore = stepKintsugiNetwork(
        st.net,
        dtSec,
        finishModeRef.current,
        st.reconciled,
        st.reducedMotion,
      );
      paintBothLayers();

      if (needsMore) {
        st.rafId = window.requestAnimationFrame(step);
      } else {
        st.running = false;
        st.rafId = 0;
      }
    };

    st.rafId = window.requestAnimationFrame(step);
  }, [paintBothLayers]);

  useEffect(() => {
    const st = stateRef.current;
    if (!isSectionVisible) {
      if (st.rafId) {
        window.cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
      st.running = false;
      return;
    }
    paintBothLayers();
    if (st.reconciled && finishModeRef.current === 'kintsugi' && !st.reducedMotion) {
      ensureRenderLoop();
    }
  }, [ensureRenderLoop, isSectionVisible, paintBothLayers]);

  useEffect(() => {
    const card = cardRef.current;
    const under = underlayCanvasRef.current;
    const over = overlayCanvasRef.current;
    if (!card || !under || !over) return;

    const st = stateRef.current;
    const unsubscribePerf = accessibilityAndPerf.subscribe((profile) => {
      st.reducedMotion = profile.reducedMotion;
      st.allowMicroTremor = profile.allowMicroTremor;
      paintBothLayers();
    });

    const resize = () => {
      const rect = card.getBoundingClientRect();
      const w = Math.max(Math.round(rect.width), 240);
      const h = Math.max(Math.round(rect.height), 240);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      st.width = w;
      st.height = h;
      st.dpr = dpr;

      const pxW = Math.round(w * dpr);
      const pxH = Math.round(h * dpr);
      if (under.width !== pxW || under.height !== pxH) {
        under.width = pxW;
        under.height = pxH;
      }
      if (over.width !== pxW || over.height !== pxH) {
        over.width = pxW;
        over.height = pxH;
      }

      paintBothLayers();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(card);
    return () => {
      unsubscribePerf();
      ro.disconnect();
      if (st.rafId) {
        window.cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
      st.sweepTimerIds.forEach((id) => window.clearTimeout(id));
      st.sweepTimerIds = [];
      st.running = false;
    };
  }, [paintBothLayers]);

  useEffect(() => {
    if (!isSectionVisible || reconciled) return;
    const st = stateRef.current;

    let lastProbeMs = 0;
    const onWindowPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !st.allowMicroTremor || st.reducedMotion) return;
      const now = performance.now();
      if (now - lastProbeMs < 24) return;
      lastProbeMs = now;

      const card = cardRef.current;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      const insideProximity =
        event.clientX >= rect.left - PROXIMITY_PAD_PX &&
        event.clientX <= rect.right + PROXIMITY_PAD_PX &&
        event.clientY >= rect.top - PROXIMITY_PAD_PX &&
        event.clientY <= rect.bottom + PROXIMITY_PAD_PX;
      if (!insideProximity) return;

      const nx = (event.clientX - rect.left) / Math.max(rect.width, 1);
      const ny = (event.clientY - rect.top) / Math.max(rect.height, 1);
      const excited = exciteProximityTremor(st.net, nx, ny, st.width, st.height, 0.92);
      if (excited) {
        ensureRenderLoop();
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
    };
  }, [ensureRenderLoop, isSectionVisible, reconciled]);

  const stampWipeAt = useCallback(
    (normX: number, normY: number, brushScale = 1.0) => {
      const st = stateRef.current;
      const nx = clamp(normX, 0, 1);
      const ny = clamp(normY, 0, 1);

      const px = nx * st.width;
      const py = ny * st.height;
      const dist = Math.hypot(px - st.lastStampX, py - st.lastStampY);
      if (dist < 16 && brushScale <= 1.05) return;
      st.lastStampX = px;
      st.lastStampY = py;

      applyWipeToKintsugi(
        st.net,
        nx,
        ny,
        st.width,
        st.height,
        folio.watercolorStops,
        brushScale,
      );

      const col = Math.min(GRID_COLS - 1, Math.floor(nx * GRID_COLS));
      const row = Math.min(GRID_ROWS - 1, Math.floor(ny * GRID_ROWS));
      let newlyCovered = 0;
      for (let dc = -1; dc <= 1; dc++) {
        for (let dr = -1; dr <= 1; dr++) {
          const cc = col + dc;
          const rr = row + dr;
          if (cc >= 0 && cc < GRID_COLS && rr >= 0 && rr < GRID_ROWS) {
            const idx = rr * GRID_COLS + cc;
            if (st.grid[idx] === 0) {
              st.grid[idx] = 1;
              st.coveredCount += 1;
              newlyCovered += 1;
            }
          }
        }
      }

      if (newlyCovered > 0) {
        const nextCov = st.coveredCount / (GRID_COLS * GRID_ROWS);
        const nextHealRatio = clamp(nextCov / RECONCILE_COVERAGE_THRESHOLD, 0, 1);
        st.healRatio = st.reconciled ? 1 : nextHealRatio;
        setCoverage(nextCov);
        ambientAudioEngine.playSubtleWhisper(0.35 + nextCov * 0.55);

        if (!st.reconciled && nextCov >= RECONCILE_COVERAGE_THRESHOLD) {
          st.reconciled = true;
          st.healRatio = 1;
          setReconciled(true);
          visitorConstellation.recordFolioReconciled(folio.id);
        }
      }

      ensureRenderLoop();
    },
    [ensureRenderLoop, folio.id, folio.watercolorStops],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!isSectionVisible) return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest('button')) return;

    const card = cardRef.current;
    if (!card) return;
    const st = stateRef.current;
    st.touchStartX = event.clientX;
    st.touchStartY = event.clientY;
    st.touchWipedDist = 0;
    st.suppressNextClick = false;

    if (event.pointerType === 'touch') {
      const rect = card.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / Math.max(rect.width, 1);
      const ny = (event.clientY - rect.top) / Math.max(rect.height, 1);
      stampWipeAt(nx, ny, 1.18);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!isSectionVisible) return;
    const card = cardRef.current;
    if (!card) return;
    const st = stateRef.current;

    if (event.pointerType === 'touch') {
      const moved = Math.hypot(event.clientX - st.touchStartX, event.clientY - st.touchStartY);
      st.touchWipedDist = Math.max(st.touchWipedDist, moved);
      if (st.touchWipedDist > 18) {
        st.suppressNextClick = true;
      }
    }

    const rect = card.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / Math.max(rect.width, 1);
    const ny = (event.clientY - rect.top) / Math.max(rect.height, 1);
    stampWipeAt(nx, ny, event.pointerType === 'touch' ? 1.18 : 1.0);
  };

  const handleGentleSweep = () => {
    const st = stateRef.current;
    if (st.suppressNextClick) {
      st.suppressNextClick = false;
      return;
    }
    if (st.reconciled) return;
    const waypoints: Array<[number, number]> = [
      [0.14, 0.28],
      [0.32, 0.4],
      [0.52, 0.38],
      [0.7, 0.54],
      [0.86, 0.46],
      [0.42, 0.7],
      [0.64, 0.74],
    ];
    waypoints.forEach(([x, y], idx) => {
      const tid = window.setTimeout(() => {
        stampWipeAt(x, y, 1.38);
      }, idx * 78);
      stateRef.current.sweepTimerIds.push(tid);
    });
  };

  const handleToggleFinishMode = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const next: KintsugiFinishMode = finishMode === 'kintsugi' ? 'dissolved' : 'kintsugi';
    setFinishMode(next);
    finishModeRef.current = next;
    ambientAudioEngine.playSubtleWhisper(next === 'kintsugi' ? 0.74 : 0.44);
    ensureRenderLoop();
  };

  const handleResetCracks = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const st = stateRef.current;
    st.sweepTimerIds.forEach((id) => window.clearTimeout(id));
    st.sweepTimerIds = [];
    st.lastStampX = -999;
    st.lastStampY = -999;
    st.grid.fill(0);
    st.coveredCount = 0;
    st.healRatio = 0;
    st.reconciled = false;

    resetKintsugiNetwork(st.net);
    setCoverage(0);
    setReconciled(false);
    paintBothLayers();
  };

  const healRatio = reconciled ? 1 : clamp(coverage / RECONCILE_COVERAGE_THRESHOLD, 0, 1);
  const morphEase = 1 - Math.pow(1 - healRatio, 2.2);
  const textBlurPx = (1 - healRatio) * 1.9;
  const isKintsugiMode = finishMode === 'kintsugi';

  // 实时插值残片外轮廓几何（锐利防御切面 -> 柔和温润器皿轮廓）
  const { clipPolygonCss, svgPolygonPoints } = useMemo(() => {
    const pts = profile.sharp.map((sp, i) => {
      const ep = profile.soft[i] ?? sp;
      const x = lerp(sp[0], ep[0], morphEase);
      const y = lerp(sp[1], ep[1], morphEase);
      return [x, y] as const;
    });
    return {
      clipPolygonCss: `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(', ')})`,
      svgPolygonPoints: pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '),
    };
  }, [morphEase, profile.sharp, profile.soft]);

  const companionIsLatin = !/[\u3040-\u30ff\u3400-\u9fff]/.test(folioCopy.quoteCompanion);
  const shardStrokeColor = reconciled
    ? isKintsugiMode
      ? 'rgba(242, 184, 114, 0.86)'
      : 'rgba(237, 235, 228, 0.56)'
    : healRatio > 0.05
      ? `rgba(242, 184, 114, ${(0.34 + healRatio * 0.44).toFixed(2)})`
      : 'rgba(155, 160, 171, 0.34)';

  return (
    <div
      className={`relative transition-[filter] duration-700 ${profile.layoutClass}`}
      style={{
        filter: reconciled
          ? isKintsugiMode
            ? 'drop-shadow(0 0 28px rgba(242, 184, 114, 0.22)) drop-shadow(0 24px 44px rgba(7,7,9,0.58))'
            : 'drop-shadow(0 0 22px rgba(237, 235, 228, 0.14)) drop-shadow(0 24px 44px rgba(7,7,9,0.54))'
          : 'drop-shadow(0 22px 42px rgba(7, 7, 9, 0.58))',
      }}
    >
      <article
        ref={cardRef}
        data-no-ignite="true"
        data-cursor="soothe"
        data-kintsugi-shard={folio.id}
        data-kintsugi-mode={finishMode}
        data-reconciled={reconciled ? 'true' : 'false'}
        tabIndex={0}
        role="region"
        aria-label={t.act4.shardUi.ariaTemplate(folioCopy.heading)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onClick={handleGentleSweep}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleGentleSweep();
          }
        }}
        style={{
          clipPath: clipPolygonCss,
          transition: 'clip-path 680ms cubic-bezier(0.22, 1, 0.36, 1)',
          background:
            'radial-gradient(ellipse at 36% 28%, rgba(20, 25, 36, 0.82) 0%, rgba(9, 11, 16, 0.88) 72%, rgba(7, 7, 9, 0.94) 100%)',
        }}
        className={`group relative touch-pan-y select-none overflow-hidden backdrop-blur-md focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F2B872] ${
          reconciled ? '' : 'cursor-pointer'
        }`}
      >
        {/* Layer 1: Yangyang 水彩光斑 + 琥珀背晕 */}
        <canvas
          ref={underlayCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 h-full w-full opacity-95"
        />

        {/* Layer 2: 宽松透气的残片五语哲思内容（为不规则斜面留足呼吸边距，确保 20–24px 法文绝不裁边） */}
        <div className="relative z-10 flex flex-col gap-5 px-9 py-11 sm:px-14 sm:py-13 md:px-16 md:py-14">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-hud-mono text-[13px] tracking-[0.18em] text-[#F2B872]/94">
              {folioCopy.tag}
            </span>

            <div className="flex items-center gap-4">
              <button
                type="button"
                data-cursor="interactive"
                aria-pressed={isKintsugiMode}
                onClick={handleToggleFinishMode}
                title={isKintsugiMode ? t.act4.shardUi.seamTitle : t.act4.shardUi.vesselTitle}
                className={`font-hud-mono inline-flex cursor-pointer items-center gap-1.5 border-b pb-0.5 text-[13px] tracking-[0.16em] transition-all duration-300 ${
                  isKintsugiMode
                    ? 'border-[#F2B872]/75 text-[#F2B872]'
                    : 'border-[#EDEBE4]/38 text-[#EDEBE4]/86 hover:border-[#F2B872]/65'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full transition-colors duration-300"
                  style={{
                    backgroundColor: isKintsugiMode ? '#F2B872' : '#EDEBE4',
                    boxShadow: isKintsugiMode ? '0 0 8px rgba(242,184,114,0.8)' : 'none',
                  }}
                />
                <span>{isKintsugiMode ? t.act4.shardUi.seamBtn : t.act4.shardUi.vesselBtn}</span>
              </button>

              <span className="font-hand text-[20px] text-[#EDEBE4]/78">
                {folio.numeral} / III
              </span>
            </div>
          </div>

          <div>
            <h4
              className="font-zh-display font-light tracking-[0.12em] text-[var(--ink-primary)]"
              style={{
                fontSize: 'calc(clamp(1.75rem, 2.8vw, 2.65rem) * var(--scale-shard-lang))',
                lineHeight: 1.24,
              }}
            >
              {folioCopy.heading}
            </h4>
            <p className="font-hand mt-1.5 text-[18px] tracking-[0.04em] text-[#F2B872]/86 sm:text-[20px]">
              {folioCopy.subtitle}
            </p>
          </div>

          {/* 随抚拭逐渐清晰温润显现的杂志级哲思（20px ~ 24px） */}
          <div
            className="space-y-4 transition-[filter,opacity] duration-500"
            style={{
              filter: textBlurPx > 0.08 ? `blur(${textBlurPx.toFixed(2)}px)` : 'none',
              opacity: 0.54 + healRatio * 0.46,
              textShadow: '0 1px 12px rgba(7, 7, 9, 0.78)',
            }}
          >
            <blockquote className="border-l border-[#F2B872]/60 pl-5">
              <p
                className="font-zh-display text-[#EDEBE4]"
                style={{
                  fontSize: 'calc(clamp(1.25rem, 1.55vw, 1.55rem) * var(--scale-shard-lang))',
                  lineHeight: 'var(--body-leading)',
                }}
              >
                {t.common.quoteOpen}
                {folioCopy.quotePrimary}
                {t.common.quoteClose}
              </p>
              <p
                className={`mt-2 leading-snug text-[#EDEBE4]/84 ${
                  companionIsLatin
                    ? 'font-zh-body text-[clamp(1.38rem,1.8vw,1.9rem)] italic'
                    : 'font-hand text-[clamp(1.06rem,1.25vw,1.26rem)]'
                }`}
              >
                {folioCopy.quoteCompanion}
              </p>
            </blockquote>

            <div className="space-y-3 pt-1 font-zh-body text-[clamp(1.06rem,1.25vw,1.24rem)] leading-[1.82] tracking-[0.04em] text-[#EDEBE4]/82">
              <p>{folioCopy.thesis}</p>
              <p className="text-[#EDEBE4]/96">{folioCopy.counterpoint}</p>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline-color)] pt-4">
            <span className="font-hand text-[15px] tracking-[0.1em] text-[#EDEBE4]/82">
              {reconciled
                ? `${folioCopy.vesselSeal} · ${
                    isKintsugiMode
                      ? t.act4.shardUi.statusReconciledSeam
                      : t.act4.shardUi.statusReconciledVessel
                  }`
                : healRatio > 0.04
                  ? t.act4.shardUi.statusDeveloping
                  : t.act4.shardUi.statusLatent}
            </span>

            <div className="flex items-center gap-5">
              {reconciled && (
                <button
                  type="button"
                  data-cursor="interactive"
                  onClick={handleResetCracks}
                  className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.16em] text-[#EDEBE4]/78 transition-colors hover:text-[#EDEBE4]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>{t.act4.shardUi.resetBtn}</span>
                </button>
              )}
              <button
                type="button"
                data-cursor="interactive"
                onClick={(event) => {
                  event.stopPropagation();
                  onResonate(folio.resonantTension);
                }}
                className="font-hud-mono inline-flex cursor-pointer items-center gap-1.5 text-[13px] tracking-[0.16em] text-[#F2B872] transition-colors hover:text-[#FF441A]"
              >
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>
                  {t.common.resonate} · {folio.resonantTension.toFixed(2)}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Layer 3: 可变形玻璃微裂纹 + 金缮流光 Canvas */}
        <canvas
          ref={overlayCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        />
      </article>

      {/* 跟随不规则残片外轮廓同步生长与柔化的微光 SVG 描边（彻底告别呆板 90° 方框） */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
      >
        <polygon
          points={svgPolygonPoints}
          fill="none"
          stroke={shardStrokeColor}
          strokeWidth={reconciled ? '1.45' : '1.0'}
          vectorEffect="non-scaling-stroke"
          style={{
            transition: 'stroke 600ms ease, stroke-width 500ms ease',
          }}
        />
      </svg>
    </div>
  );
}
